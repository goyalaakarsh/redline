'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useImageStore } from '@/store/imageStore';
import {
  applyPrivacyRegionOnCanvas,
  getRotatedBaseDimensions,
  loadImageElement,
  renderBaseImageToCanvas,
  type ImageCropRect,
  type ImagePrivacyBox,
  type ImageStudioObject,
} from '@/lib/imageEngine';
import { generateId } from '@/lib/coordinates';
import type {
  BoxShapeType,
  LineAnnotation,
  PathAnnotation,
  ShapeAnnotation,
  StrokeStyle,
  TextAnnotation,
  TextFontFamily,
} from '@/store/types';
import {
  getPolygonVertices,
  isBoxShapeType,
  isShapeToolType,
} from '@/lib/shapes';

type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

const FONT_CSS_MAP: Record<TextFontFamily, string> = {
  Helvetica: 'Helvetica, Arial, sans-serif',
  Times: '"Times New Roman", Times, serif',
  Courier: '"Courier New", Courier, monospace',
};

export function ImageCanvas() {
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const sourceImgRef = useRef<HTMLImageElement | null>(null);
  const cleanupListenersRef = useRef<(() => void) | null>(null);
  const blurGuardRef = useRef<{ id: string; guarded: boolean } | null>(null);
  const blurTimerRef = useRef<number | null>(null);
  const [imgVersion, setImgVersion] = useState(0);

  const sourceDataUrl = useImageStore((s) => s.sourceDataUrl);
  const naturalWidth = useImageStore((s) => s.naturalWidth);
  const naturalHeight = useImageStore((s) => s.naturalHeight);
  const adjustments = useImageStore((s) => s.adjustments);
  const transform = useImageStore((s) => s.transform);
  const objects = useImageStore((s) => s.objects);
  const activeTool = useImageStore((s) => s.activeTool);
  const selectedObjectId = useImageStore((s) => s.selectedObjectId);
  const editingTextId = useImageStore((s) => s.editingTextId);
  const pendingStamp = useImageStore((s) => s.pendingStamp);
  const draftCrop = useImageStore((s) => s.draftCrop);
  const cropAspect = useImageStore((s) => s.cropAspect);
  const zoom = useImageStore((s) => s.zoom);
  const zoomMode = useImageStore((s) => s.zoomMode);
  const compareOriginal = useImageStore((s) => s.compareOriginal);
  const toolDefaults = useImageStore((s) => s.toolDefaults);

  const setZoom = useImageStore((s) => s.setZoom);
  const selectObject = useImageStore((s) => s.selectObject);
  const setEditingTextId = useImageStore((s) => s.setEditingTextId);
  const setActiveTool = useImageStore((s) => s.setActiveTool);
  const setPendingStamp = useImageStore((s) => s.setPendingStamp);
  const setDraftCrop = useImageStore((s) => s.setDraftCrop);
  const addObject = useImageStore((s) => s.addObject);
  const updateObject = useImageStore((s) => s.updateObject);
  const deleteObject = useImageStore((s) => s.deleteObject);
  const captureSnapshot = useImageStore((s) => s.captureSnapshot);
  const pushSnapshot = useImageStore((s) => s.pushSnapshot);

  const [draftPath, setDraftPath] = useState<{
    type: 'pen' | 'highlighter';
    points: Array<{ x: number; y: number }>;
    color: string;
    strokeWidth: number;
    opacity: number;
  } | null>(null);

  const [draftBox, setDraftBox] = useState<{
    type: BoxShapeType | 'privacy';
    startX: number;
    startY: number;
    currX: number;
    currY: number;
  } | null>(null);

  const [draftLine, setDraftLine] = useState<{
    type: 'line' | 'arrow';
    startX: number;
    startY: number;
    currX: number;
    currY: number;
  } | null>(null);

  const isCropMode = activeTool === 'crop';
  const baseDims = getRotatedBaseDimensions(
    naturalWidth || 1,
    naturalHeight || 1,
    transform.rotation
  );
  const logicalW = isCropMode ? baseDims.width : transform.targetWidth;
  const logicalH = isCropMode ? baseDims.height : transform.targetHeight;

  const displayW = Math.max(1, Math.round(logicalW * zoom));
  const displayH = Math.max(1, Math.round(logicalH * zoom));

  useEffect(() => {
    return () => {
      cleanupListenersRef.current?.();
      if (blurTimerRef.current !== null) {
        window.clearTimeout(blurTimerRef.current);
      }
    };
  }, []);

  // Load HTMLImageElement when sourceDataUrl changes
  useEffect(() => {
    if (!sourceDataUrl) return;
    let active = true;
    loadImageElement(sourceDataUrl)
      .then((img) => {
        if (!active) return;
        sourceImgRef.current = img;
        setImgVersion((v) => v + 1);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [sourceDataUrl]);

  // Fit-to-viewport zoom on load or zoomMode === 'fit'
  const recomputeFit = useCallback(() => {
    if (!scrollEl) return;
    const state = useImageStore.getState();
    if (state.zoomMode !== 'fit') return;
    const availW = Math.max(200, scrollEl.clientWidth - 72);
    const availH = Math.max(200, scrollEl.clientHeight - 72);
    const fit = Math.min(availW / Math.max(1, logicalW), availH / Math.max(1, logicalH), 1.5);
    const clamped = Math.max(0.1, Math.min(5, Number(fit.toFixed(3))));
    if (Math.abs(clamped - state.zoom) > 0.015) {
      setZoom(clamped, 'fit');
    }
  }, [scrollEl, logicalW, logicalH, setZoom]);

  useEffect(() => {
    recomputeFit();
  }, [recomputeFit, zoomMode, sourceDataUrl]);

  useEffect(() => {
    if (!scrollEl) return;
    const onResize = () => recomputeFit();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [scrollEl, recomputeFit]);

  // Ctrl/Cmd + Wheel zoom
  useEffect(() => {
    if (!scrollEl) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const curr = useImageStore.getState().zoom;
        setZoom(curr * (e.deltaY < 0 ? 1.1 : 0.9), 'custom');
      }
    };
    scrollEl.addEventListener('wheel', onWheel, { passive: false });
    return () => scrollEl.removeEventListener('wheel', onWheel);
  }, [scrollEl, setZoom]);

  // Render live canvas (base + filters + live pixelate/blur privacy regions!)
  useEffect(() => {
    const img = sourceImgRef.current;
    const canvas = canvasRef.current;
    if (!img || !canvas) return;

    const { width: outW, height: outH } = renderBaseImageToCanvas(
      img,
      canvas,
      transform,
      adjustments,
      {
        ignoreCrop: isCropMode,
        maxDisplayDimension: 2200,
        skipFilters: compareOriginal,
      }
    );

    // Bake live privacy boxes (pixelate/blur/solid) directly into displayed canvas pixels
    if (!isCropMode && !compareOriginal) {
      const privacyBoxes = objects.filter(
        (o): o is ImagePrivacyBox => o.type === 'privacy'
      );
      if (privacyBoxes.length > 0) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const snapshot = document.createElement('canvas');
          snapshot.width = outW;
          snapshot.height = outH;
          snapshot.getContext('2d')?.drawImage(canvas, 0, 0);
          const sx = outW / Math.max(1, transform.targetWidth);
          const sy = outH / Math.max(1, transform.targetHeight);
          for (const box of privacyBoxes) {
            applyPrivacyRegionOnCanvas(ctx, snapshot, box, sx, sy);
          }
        }
      }
    }
  }, [imgVersion, transform, adjustments, objects, isCropMode, compareOriginal]);

  const getLocalPoint = (clientX: number, clientY: number) => {
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
    const sx = rect.width / Math.max(1, logicalW);
    const sy = rect.height / Math.max(1, logicalH);
    return {
      x: Math.max(0, Math.min(logicalW, (clientX - rect.left) / sx)),
      y: Math.max(0, Math.min(logicalH, (clientY - rect.top) / sy)),
    };
  };

  const isDrawingTool =
    activeTool === 'pen' ||
    activeTool === 'highlighter' ||
    isShapeToolType(activeTool) ||
    activeTool === 'privacy';

  const handleCanvasPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || isCropMode) return;

    if (
      activeTool === 'select' ||
      activeTool === 'adjust' ||
      activeTool === 'transform'
    ) {
      selectObject(null);
      setEditingTextId(null);
      return;
    }

    e.preventDefault();
    const pt = getLocalPoint(e.clientX, e.clientY);

    // Stamp pending signature or QR code
    if ((activeTool === 'signature' || activeTool === 'qr') && pendingStamp) {
      const targetW = Math.min(
        activeTool === 'qr' ? 180 : 240,
        logicalW * 0.35
      );
      const ratio =
        pendingStamp.naturalWidth / Math.max(1, pendingStamp.naturalHeight);
      const w = Math.max(48, targetW);
      const h = Math.max(32, w / ratio);
      const id = generateId();
      const obj: ImageStudioObject =
        pendingStamp.kind === 'signature'
          ? {
              id,
              type: 'signature',
              x: Math.max(8, Math.min(logicalW - w - 8, pt.x - w / 2)),
              y: Math.max(8, Math.min(logicalH - h - 8, pt.y - h / 2)),
              width: w,
              height: h,
              rotation: 0,
              opacity: 1,
              dataUrl: pendingStamp.dataUrl,
              label: pendingStamp.label,
              naturalWidth: pendingStamp.naturalWidth,
              naturalHeight: pendingStamp.naturalHeight,
              inkColor: pendingStamp.inkColor,
            }
          : {
              id,
              type: 'image',
              x: Math.max(8, Math.min(logicalW - w - 8, pt.x - w / 2)),
              y: Math.max(8, Math.min(logicalH - h - 8, pt.y - h / 2)),
              width: w,
              height: h,
              rotation: 0,
              opacity: 1,
              dataUrl: pendingStamp.dataUrl,
              mimeType: 'image/png',
              naturalWidth: pendingStamp.naturalWidth,
              naturalHeight: pendingStamp.naturalHeight,
            };
      addObject(obj, true);
      setPendingStamp(null);
      setActiveTool('select');
      selectObject(id);
      return;
    }

    // Text tool
    if (activeTool === 'text') {
      const def = toolDefaults.text;
      const defaultW = Math.min(280, Math.max(120, logicalW * 0.35));
      const defaultH = Math.max(36, def.fontSize * 1.6);
      const newText: Omit<TextAnnotation, 'pageId'> = {
        id: generateId(),
        type: 'text',
        x: Math.max(8, Math.min(logicalW - defaultW - 8, pt.x)),
        y: Math.max(8, Math.min(logicalH - defaultH - 8, pt.y - def.fontSize * 0.5)),
        width: defaultW,
        height: defaultH,
        rotation: 0,
        opacity: def.opacity,
        text: '',
        fontFamily: def.fontFamily,
        fontSize: def.fontSize,
        color: def.color,
        bold: def.bold,
        italic: def.italic,
        align: def.align,
      };
      blurGuardRef.current = { id: newText.id, guarded: true };
      if (blurTimerRef.current !== null) window.clearTimeout(blurTimerRef.current);
      blurTimerRef.current = window.setTimeout(() => {
        if (blurGuardRef.current?.id === newText.id) {
          blurGuardRef.current.guarded = false;
        }
      }, 120);
      addObject(newText, true);
      setActiveTool('select');
      setEditingTextId(newText.id);
      return;
    }

    // Freehand Pen / Highlighter
    if (activeTool === 'pen' || activeTool === 'highlighter') {
      const cfg = activeTool === 'pen' ? toolDefaults.pen : toolDefaults.highlighter;
      let curr = {
        type: activeTool,
        points: [pt],
        color: cfg.color,
        strokeWidth: cfg.strokeWidth,
        opacity: cfg.opacity,
      };
      setDraftPath(curr);

      const onMove = (ev: PointerEvent) => {
        const nextPt = getLocalPoint(ev.clientX, ev.clientY);
        const last = curr.points[curr.points.length - 1];
        if (Math.hypot(nextPt.x - last.x, nextPt.y - last.y) < 1.5) return;
        curr = { ...curr, points: [...curr.points, nextPt] };
        setDraftPath(curr);
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
      };

      const onEnd = () => {
        cleanup();
        const pts =
          curr.points.length === 1
            ? [curr.points[0], { x: curr.points[0].x + 0.5, y: curr.points[0].y + 0.5 }]
            : curr.points;
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const p of pts) {
          minX = Math.min(minX, p.x);
          minY = Math.min(minY, p.y);
          maxX = Math.max(maxX, p.x);
          maxY = Math.max(maxY, p.y);
        }
        const pad = Math.max(3, curr.strokeWidth / 2);
        const bx = Math.max(0, minX - pad);
        const by = Math.max(0, minY - pad);
        const bw = Math.max(8, maxX - minX + pad * 2);
        const bh = Math.max(8, maxY - minY + pad * 2);
        const ann: Omit<PathAnnotation, 'pageId'> = {
          id: generateId(),
          type: curr.type,
          x: bx,
          y: by,
          width: bw,
          height: bh,
          rotation: 0,
          opacity: curr.opacity,
          points: pts.map((p) => ({ x: (p.x - bx) / bw, y: (p.y - by) / bh })),
          color: curr.color,
          strokeWidth: curr.strokeWidth,
        };
        addObject(ann, true);
        setDraftPath(null);
      };

      cleanupListenersRef.current?.();
      cleanupListenersRef.current = cleanup;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
      return;
    }

    // Box shapes (rect, rounded-rect, ellipse, triangle, diamond, star) & Privacy box
    if (isBoxShapeType(activeTool) || activeTool === 'privacy') {
      let box: {
        type: BoxShapeType | 'privacy';
        startX: number;
        startY: number;
        currX: number;
        currY: number;
      } = {
        type: activeTool,
        startX: pt.x,
        startY: pt.y,
        currX: pt.x,
        currY: pt.y,
      };
      setDraftBox(box);

      const onMove = (ev: PointerEvent) => {
        const nextPt = getLocalPoint(ev.clientX, ev.clientY);
        let currX = nextPt.x;
        let currY = nextPt.y;
        if (ev.shiftKey) {
          const dx = currX - box.startX;
          const dy = currY - box.startY;
          const side = Math.max(Math.abs(dx), Math.abs(dy));
          currX = box.startX + Math.sign(dx || 1) * side;
          currY = box.startY + Math.sign(dy || 1) * side;
        }
        box = { ...box, currX, currY };
        setDraftBox(box);
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
      };

      const onEnd = () => {
        cleanup();
        const x = Math.min(box.startX, box.currX);
        const y = Math.min(box.startY, box.currY);
        const w = Math.abs(box.currX - box.startX);
        const h = Math.abs(box.currY - box.startY);
        if (w >= 8 && h >= 8) {
          const defs = useImageStore.getState().toolDefaults;
          if (box.type === 'privacy') {
            const pBox: ImagePrivacyBox = {
              id: generateId(),
              type: 'privacy',
              x,
              y,
              width: w,
              height: h,
              rotation: 0,
              opacity: 1,
              mode: defs.privacy.mode,
              intensity: defs.privacy.intensity,
              fillColor: defs.privacy.fillColor,
            };
            addObject(pBox, true);
          } else {
            const shape: Omit<ShapeAnnotation, 'pageId'> = {
              id: generateId(),
              type: box.type,
              x,
              y,
              width: w,
              height: h,
              rotation: 0,
              opacity: defs.shape.opacity,
              strokeColor: defs.shape.strokeColor,
              strokeWidth: defs.shape.strokeWidth,
              strokeStyle: defs.shape.strokeStyle,
              fillColor: defs.shape.fillColor,
            };
            addObject(shape, true);
            selectObject(shape.id);
            setActiveTool('select');
          }
        }
        setDraftBox(null);
      };

      cleanupListenersRef.current?.();
      cleanupListenersRef.current = cleanup;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
      return;
    }

    // Line / Arrow
    if (activeTool === 'line' || activeTool === 'arrow') {
      let line = {
        type: activeTool,
        startX: pt.x,
        startY: pt.y,
        currX: pt.x,
        currY: pt.y,
      };
      setDraftLine(line);

      const onMove = (ev: PointerEvent) => {
        const nextPt = getLocalPoint(ev.clientX, ev.clientY);
        line = { ...line, currX: nextPt.x, currY: nextPt.y };
        setDraftLine(line);
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
      };

      const onEnd = () => {
        cleanup();
        if (Math.hypot(line.currX - line.startX, line.currY - line.startY) >= 10) {
          const def = useImageStore.getState().toolDefaults.shape;
          const pad = Math.max(10, def.strokeWidth * 3);
          const minX = Math.min(line.startX, line.currX) - pad;
          const minY = Math.min(line.startY, line.currY) - pad;
          const bw = Math.max(20, Math.max(line.startX, line.currX) + pad - minX);
          const bh = Math.max(20, Math.max(line.startY, line.currY) + pad - minY);
          const ann: Omit<LineAnnotation, 'pageId'> = {
            id: generateId(),
            type: line.type,
            x: minX,
            y: minY,
            width: bw,
            height: bh,
            rotation: 0,
            opacity: def.opacity,
            start: { x: (line.startX - minX) / bw, y: (line.startY - minY) / bh },
            end: { x: (line.currX - minX) / bw, y: (line.currY - minY) / bh },
            strokeColor: def.strokeColor,
            strokeWidth: def.strokeWidth,
            strokeStyle: def.strokeStyle,
          };
          addObject(ann, true);
          selectObject(ann.id);
          setActiveTool('select');
        }
        setDraftLine(null);
      };

      cleanupListenersRef.current?.();
      cleanupListenersRef.current = cleanup;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    }
  };

  // Object move/resize/rotate
  const startObjectDrag = (
    e: ReactPointerEvent,
    obj: ImageStudioObject,
    mode: 'move' | 'resize' | 'rotate',
    handle?: HandleId
  ) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    e.preventDefault();

    selectObject(obj.id);
    if (mode !== 'move' || editingTextId !== obj.id) {
      setEditingTextId(null);
    }

    const snap = captureSnapshot();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const orig = structuredClone(obj);
    let moved = false;

    let centerClientX = 0;
    let centerClientY = 0;
    let startAngle = 0;
    if (mode === 'rotate' && overlayRef.current) {
      const rect = overlayRef.current.getBoundingClientRect();
      centerClientX = rect.left + (orig.x + orig.width / 2) * (rect.width / logicalW);
      centerClientY = rect.top + (orig.y + orig.height / 2) * (rect.height / logicalH);
      startAngle = Math.atan2(e.clientY - centerClientY, e.clientX - centerClientX);
    }

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startClientX) / zoom;
      const dy = (ev.clientY - startClientY) / zoom;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) moved = true;

      if (mode === 'move') {
        updateObject(orig.id, { x: orig.x + dx, y: orig.y + dy });
        return;
      }

      if (mode === 'rotate') {
        const angle = Math.atan2(ev.clientY - centerClientY, ev.clientX - centerClientX);
        const deltaDeg = ((angle - startAngle) * 180) / Math.PI;
        let rot = ((orig.rotation + deltaDeg) % 360 + 360) % 360;
        if (ev.shiftKey) rot = Math.round(rot / 15) * 15;
        updateObject(orig.id, { rotation: Math.round(rot) });
        return;
      }

      if (mode === 'resize' && handle) {
        const minSize = 18;
        let nx = orig.x;
        let ny = orig.y;
        let nw = orig.width;
        let nh = orig.height;
        if (handle.includes('e')) nw = Math.max(minSize, orig.width + dx);
        if (handle.includes('w')) {
          const pw = Math.max(minSize, orig.width - dx);
          nx = orig.x + (orig.width - pw);
          nw = pw;
        }
        if (handle.includes('s')) nh = Math.max(minSize, orig.height + dy);
        if (handle.includes('n')) {
          const ph = Math.max(minSize, orig.height - dy);
          ny = orig.y + (orig.height - ph);
          nh = ph;
        }
        if (
          handle.length === 2 &&
          (orig.type === 'image' || orig.type === 'signature') &&
          !ev.shiftKey
        ) {
          const ratio = orig.width / Math.max(1, orig.height);
          nh = Math.max(minSize, nw / ratio);
        }
        updateObject(orig.id, { x: nx, y: ny, width: nw, height: nh });
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };

    const onEnd = () => {
      cleanup();
      if (moved) pushSnapshot(snap);
    };

    cleanupListenersRef.current?.();
    cleanupListenersRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  };

  // Interactive crop drag handler
  const startCropDrag = (
    e: ReactPointerEvent,
    mode: 'move' | 'nw' | 'ne' | 'sw' | 'se'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    if (!draftCrop || !overlayRef.current) return;

    const rect = overlayRef.current.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig: ImageCropRect = { ...draftCrop };

    const onMove = (ev: PointerEvent) => {
      const dxNorm = (ev.clientX - startX) / Math.max(1, rect.width);
      const dyNorm = (ev.clientY - startY) / Math.max(1, rect.height);
      const minW = 0.06;
      const minH = 0.06;
      let { x, y, width, height } = orig;

      if (mode === 'move') {
        x = Math.max(0, Math.min(1 - width, orig.x + dxNorm));
        y = Math.max(0, Math.min(1 - height, orig.y + dyNorm));
      } else {
        if (mode.includes('e')) {
          width = Math.max(minW, Math.min(1 - orig.x, orig.width + dxNorm));
        }
        if (mode.includes('w')) {
          const maxLeft = orig.x + orig.width - minW;
          x = Math.max(0, Math.min(maxLeft, orig.x + dxNorm));
          width = orig.x + orig.width - x;
        }
        if (mode.includes('s')) {
          height = Math.max(minH, Math.min(1 - orig.y, orig.height + dyNorm));
        }
        if (mode.includes('n')) {
          const maxTop = orig.y + orig.height - minH;
          y = Math.max(0, Math.min(maxTop, orig.y + dyNorm));
          height = orig.y + orig.height - y;
        }

        // Enforce locked aspect ratio in pixel coordinates if set
        if (cropAspect) {
          const imgRatio = baseDims.width / Math.max(1, baseDims.height);
          const targetNormH = (width * imgRatio) / cropAspect;
          if (y + targetNormH <= 1) {
            height = Math.max(minH, targetNormH);
          } else {
            height = Math.max(minH, 1 - y);
            width = Math.max(minW, (height * cropAspect) / imgRatio);
          }
        }
      }

      setDraftCrop({ x, y, width, height });
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
    };

    cleanupListenersRef.current?.();
    cleanupListenersRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  const canSelect = activeTool === 'select';
  const cursorClass = isCropMode
    ? 'cursor-default'
    : isDrawingTool
      ? 'cursor-crosshair touch-none'
      : activeTool === 'text'
        ? 'cursor-text'
        : pendingStamp
          ? 'cursor-copy'
          : 'cursor-default';

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden bg-[var(--bg)]">
      {pendingStamp && (
        <div className="z-20 flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-4 py-1.5 text-[12px] text-[var(--text)]">
          <span>
            Click anywhere on the image to place your{' '}
            {pendingStamp.kind === 'signature' ? 'signature' : 'QR code'}
          </span>
          <button
            type="button"
            onClick={() => {
              setPendingStamp(null);
              setActiveTool('select');
            }}
            className="rounded-[6px] px-2 py-1 text-[12px] font-medium text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
          >
            Cancel
          </button>
        </div>
      )}

      {compareOriginal && (
        <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)]">
          Showing original image
        </div>
      )}

      <div
        ref={setScrollEl}
        style={{ overflowAnchor: 'none' }}
        className="flex flex-1 items-center justify-center overflow-auto p-8"
      >
        <div
          style={{
            width: displayW,
            height: displayH,
            boxShadow: 'var(--canvas-page-shadow)',
            isolation: 'isolate',
            backgroundImage:
              'linear-gradient(45deg, rgba(128,128,128,0.12) 25%, transparent 25%), linear-gradient(-45deg, rgba(128,128,128,0.12) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(128,128,128,0.12) 75%), linear-gradient(-45deg, transparent 75%, rgba(128,128,128,0.12) 75%)',
            backgroundSize: '16px 16px',
            backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
          }}
          className="relative shrink-0 bg-white"
        >
          <canvas
            ref={canvasRef}
            aria-label="Image editing canvas"
            className="block h-full w-full"
          />

          {/* Interactive object & drawing overlay */}
          <div
            ref={overlayRef}
            onPointerDown={handleCanvasPointerDown}
            className={`absolute inset-0 z-10 select-none ${cursorClass}`}
          >
            {/* Interactive crop overlay */}
            {isCropMode && draftCrop && (
              <div className="absolute inset-0">
                {/* Darkened masks outside crop */}
                <div
                  className="pointer-events-none absolute left-0 right-0 top-0 bg-black/55"
                  style={{ height: `${draftCrop.y * 100}%` }}
                />
                <div
                  className="pointer-events-none absolute bottom-0 left-0 right-0 bg-black/55"
                  style={{
                    top: `${(draftCrop.y + draftCrop.height) * 100}%`,
                  }}
                />
                <div
                  className="pointer-events-none absolute left-0 bg-black/55"
                  style={{
                    top: `${draftCrop.y * 100}%`,
                    height: `${draftCrop.height * 100}%`,
                    width: `${draftCrop.x * 100}%`,
                  }}
                />
                <div
                  className="pointer-events-none absolute right-0 bg-black/55"
                  style={{
                    top: `${draftCrop.y * 100}%`,
                    height: `${draftCrop.height * 100}%`,
                    left: `${(draftCrop.x + draftCrop.width) * 100}%`,
                  }}
                />

                {/* Active crop box */}
                <div
                  onPointerDown={(e) => startCropDrag(e, 'move')}
                  style={{
                    left: `${draftCrop.x * 100}%`,
                    top: `${draftCrop.y * 100}%`,
                    width: `${draftCrop.width * 100}%`,
                    height: `${draftCrop.height * 100}%`,
                  }}
                  className="absolute cursor-move touch-none border border-[var(--accent)]"
                >
                  {/* Rule of thirds grid */}
                  <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                    <div className="border-b border-r border-white/35" />
                    <div className="border-b border-r border-white/35" />
                    <div className="border-b border-white/35" />
                    <div className="border-b border-r border-white/35" />
                    <div className="border-b border-r border-white/35" />
                    <div className="border-b border-white/35" />
                    <div className="border-r border-white/35" />
                    <div className="border-r border-white/35" />
                    <div />
                  </div>

                  {/* 4 corner crop handles */}
                  {(
                    [
                      { id: 'nw', cls: '-left-1.5 -top-1.5 cursor-nwse-resize' },
                      { id: 'ne', cls: '-right-1.5 -top-1.5 cursor-nesw-resize' },
                      { id: 'sw', cls: '-left-1.5 -bottom-1.5 cursor-nesw-resize' },
                      { id: 'se', cls: '-right-1.5 -bottom-1.5 cursor-nwse-resize' },
                    ] as const
                  ).map((h) => (
                    <div
                      key={h.id}
                      onPointerDown={(e) => startCropDrag(e, h.id)}
                      className={`absolute h-3 w-3 rounded-[2px] border-[1.5px] border-[var(--accent)] bg-white ${h.cls}`}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Non-destructive objects (hidden when in crop mode or holding Compare Original) */}
            {!isCropMode &&
              !compareOriginal &&
              objects.map((obj) => {
                const isSelected = selectedObjectId === obj.id;
                const isEditing = editingTextId === obj.id && obj.type === 'text';
                const left = obj.x * zoom;
                const top = obj.y * zoom;
                const width = obj.width * zoom;
                const height = obj.height * zoom;

                return (
                  <div
                    key={obj.id}
                    style={{
                      left,
                      top,
                      width,
                      height,
                      transform: obj.rotation ? `rotate(${obj.rotation}deg)` : undefined,
                      transformOrigin: 'center center',
                      mixBlendMode: obj.type === 'highlighter' ? 'multiply' : undefined,
                      pointerEvents: canSelect ? 'auto' : 'none',
                    }}
                    onPointerDown={(e) => {
                      if (!canSelect) return;
                      if (isEditing) {
                        e.stopPropagation();
                        return;
                      }
                      startObjectDrag(e, obj, 'move');
                    }}
                    onDoubleClick={(e) => {
                      if (obj.type === 'text') {
                        e.stopPropagation();
                        setActiveTool('select');
                        setEditingTextId(obj.id);
                      }
                    }}
                    className={`absolute ${
                      canSelect && !isEditing ? 'cursor-move touch-none' : ''
                    }`}
                  >
                    <ImageObjectVisual
                      obj={obj}
                      zoom={zoom}
                      isEditing={isEditing}
                      onChangeText={(txt) => updateObject(obj.id, { text: txt })}
                      onBlurText={() => {
                        if (
                          blurGuardRef.current?.id === obj.id &&
                          blurGuardRef.current.guarded
                        ) {
                          return;
                        }
                        if (obj.type === 'text' && !obj.text.trim()) {
                          deleteObject(obj.id);
                        } else {
                          setEditingTextId(null);
                        }
                      }}
                    />

                    {isSelected && (
                      <div
                        className="pointer-events-none absolute -inset-[1px] border border-[var(--accent)]"
                        style={{ mixBlendMode: 'normal' }}
                      >
                        <div className="pointer-events-auto absolute -top-7 left-1/2 flex -translate-x-1/2 flex-col items-center">
                          <button
                            type="button"
                            aria-label="Rotate object"
                            onPointerDown={(e) => startObjectDrag(e, obj, 'rotate')}
                            className="h-3.5 w-3.5 cursor-grab rounded-full border-[1.5px] border-[var(--accent)] bg-white"
                          />
                          <div className="h-3.5 w-[1px] bg-[var(--accent)]" />
                        </div>
                        {(
                          [
                            { id: 'nw', cls: '-left-1 -top-1 cursor-nwse-resize' },
                            { id: 'ne', cls: '-right-1 -top-1 cursor-nesw-resize' },
                            { id: 'se', cls: '-right-1 -bottom-1 cursor-nwse-resize' },
                            { id: 'sw', cls: '-left-1 -bottom-1 cursor-nesw-resize' },
                          ] as Array<{ id: HandleId; cls: string }>
                        ).map((h) => (
                          <div
                            key={h.id}
                            onPointerDown={(e) =>
                              startObjectDrag(e, obj, 'resize', h.id)
                            }
                            className={`pointer-events-auto absolute h-2.5 w-2.5 rounded-[2px] border-[1.5px] border-[var(--accent)] bg-white ${h.cls}`}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

            {/* Live drafts */}
            {draftPath && draftPath.points.length > 1 && (
              <svg
                className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
                style={{
                  mixBlendMode:
                    draftPath.type === 'highlighter' ? 'multiply' : undefined,
                }}
              >
                <polyline
                  fill="none"
                  stroke={draftPath.color}
                  strokeWidth={draftPath.strokeWidth * zoom}
                  strokeOpacity={draftPath.opacity}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={draftPath.points
                    .map((p) => `${p.x * zoom},${p.y * zoom}`)
                    .join(' ')}
                />
              </svg>
            )}

            {draftBox && (
              <div
                className="pointer-events-none absolute"
                style={{
                  left: Math.min(draftBox.startX, draftBox.currX) * zoom,
                  top: Math.min(draftBox.startY, draftBox.currY) * zoom,
                  width: Math.abs(draftBox.currX - draftBox.startX) * zoom,
                  height: Math.abs(draftBox.currY - draftBox.startY) * zoom,
                }}
              >
                {draftBox.type === 'privacy' ? (
                  <div className="h-full w-full border border-dashed border-[var(--accent)] bg-black/30" />
                ) : (
                  <ImageBoxShapeSvg
                    shapeType={draftBox.type}
                    width={Math.abs(draftBox.currX - draftBox.startX) * zoom}
                    height={Math.abs(draftBox.currY - draftBox.startY) * zoom}
                    strokeColor={toolDefaults.shape.strokeColor}
                    fillColor={toolDefaults.shape.fillColor}
                    strokeWidth={toolDefaults.shape.strokeWidth * zoom}
                    strokeStyle={toolDefaults.shape.strokeStyle}
                    opacity={toolDefaults.shape.opacity}
                  />
                )}
              </div>
            )}

            {draftLine && (
              <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
                <ImageLineSvg
                  x1={draftLine.startX * zoom}
                  y1={draftLine.startY * zoom}
                  x2={draftLine.currX * zoom}
                  y2={draftLine.currY * zoom}
                  color={toolDefaults.shape.strokeColor}
                  strokeWidth={toolDefaults.shape.strokeWidth * zoom}
                  strokeStyle={toolDefaults.shape.strokeStyle}
                  opacity={toolDefaults.shape.opacity}
                  isArrow={draftLine.type === 'arrow'}
                />
              </svg>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ImageTextEditor({
  value,
  style,
  onChangeText,
  onBlurText,
}: {
  value: string;
  style: React.CSSProperties;
  onChangeText: (v: string) => void;
  onBlurText: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const raf = requestAnimationFrame(() => {
      el.focus({ preventScroll: true });
      const len = el.value.length;
      el.setSelectionRange(len, len);
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <textarea
      ref={ref}
      value={value}
      placeholder="Type text..."
      onPointerDown={(e) => e.stopPropagation()}
      onChange={(e) => onChangeText(e.target.value)}
      onBlur={onBlurText}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') onBlurText();
      }}
      style={style}
      className="h-full w-full resize-none overflow-hidden bg-white/85 outline-none"
    />
  );
}

function ImageObjectVisual({
  obj,
  zoom,
  isEditing,
  onChangeText,
  onBlurText,
}: {
  obj: ImageStudioObject;
  zoom: number;
  isEditing: boolean;
  onChangeText: (v: string) => void;
  onBlurText: () => void;
}) {
  switch (obj.type) {
    case 'privacy':
      // Actual pixelate/blur/solid pixels are rendered directly on the canvas underneath!
      return (
        <div
          className="h-full w-full border border-transparent hover:border-[var(--accent)]/60"
          title={`Privacy (${obj.mode})`}
        />
      );
    case 'text': {
      const style: React.CSSProperties = {
        fontFamily: FONT_CSS_MAP[obj.fontFamily],
        fontSize: `${obj.fontSize * zoom}px`,
        lineHeight: 1.3,
        color: obj.color,
        fontWeight: obj.bold ? 700 : 400,
        fontStyle: obj.italic ? 'italic' : 'normal',
        textAlign: obj.align,
        opacity: obj.opacity,
        padding: `${2 * zoom}px ${4 * zoom}px`,
      };
      if (isEditing) {
        return (
          <ImageTextEditor
            value={obj.text}
            style={style}
            onChangeText={onChangeText}
            onBlurText={onBlurText}
          />
        );
      }
      return (
        <div style={style} className="h-full w-full whitespace-pre-wrap break-words">
          {obj.text || <span className="opacity-40">Double-click to edit</span>}
        </div>
      );
    }
    case 'pen':
    case 'highlighter': {
      const w = obj.width * zoom;
      const h = obj.height * zoom;
      return (
        <svg width={w} height={h} className="h-full w-full overflow-visible">
          <polyline
            fill="none"
            stroke={obj.color}
            strokeWidth={obj.strokeWidth * zoom}
            strokeOpacity={obj.opacity}
            strokeLinecap="round"
            strokeLinejoin="round"
            points={obj.points.map((p) => `${p.x * w},${p.y * h}`).join(' ')}
          />
        </svg>
      );
    }
    case 'rect':
    case 'rounded-rect':
    case 'ellipse':
    case 'triangle':
    case 'diamond':
    case 'star':
      return (
        <ImageBoxShapeSvg
          shapeType={obj.type}
          width={obj.width * zoom}
          height={obj.height * zoom}
          strokeColor={obj.strokeColor}
          fillColor={obj.fillColor}
          strokeWidth={obj.strokeWidth * zoom}
          strokeStyle={obj.strokeStyle}
          opacity={obj.opacity}
        />
      );
    case 'line':
    case 'arrow': {
      const w = obj.width * zoom;
      const h = obj.height * zoom;
      return (
        <svg width={w} height={h} className="h-full w-full overflow-visible">
          <ImageLineSvg
            x1={obj.start.x * w}
            y1={obj.start.y * h}
            x2={obj.end.x * w}
            y2={obj.end.y * h}
            color={obj.strokeColor}
            strokeWidth={obj.strokeWidth * zoom}
            strokeStyle={obj.strokeStyle}
            opacity={obj.opacity}
            isArrow={obj.type === 'arrow'}
          />
        </svg>
      );
    }
    case 'image':
    case 'signature':
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={obj.dataUrl}
          alt={obj.type === 'signature' ? obj.label || 'Signature' : 'Stamp'}
          draggable={false}
          className="h-full w-full object-fill"
          style={{ opacity: obj.opacity }}
        />
      );
    case 'redact':
      return (
        <div
          className="h-full w-full"
          style={{ backgroundColor: obj.fillColor || '#000000' }}
        />
      );
  }
}

function ImageBoxShapeSvg({
  shapeType,
  width,
  height,
  strokeColor,
  fillColor,
  strokeWidth,
  strokeStyle,
  opacity,
}: {
  shapeType: BoxShapeType;
  width: number;
  height: number;
  strokeColor: string;
  fillColor: string;
  strokeWidth: number;
  strokeStyle?: StrokeStyle;
  opacity: number;
}) {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const hasStroke = strokeWidth > 0 && strokeColor !== 'transparent';
  const fill = fillColor && fillColor !== 'transparent' ? fillColor : 'none';
  const stroke = hasStroke ? strokeColor : 'none';
  const dashArray =
    strokeStyle === 'dashed'
      ? `${Math.max(4, strokeWidth * 3)} ${Math.max(3, strokeWidth * 2)}`
      : undefined;

  return (
    <svg
      width={safeW}
      height={safeH}
      viewBox={`0 0 ${safeW} ${safeH}`}
      className="h-full w-full overflow-visible"
      style={{ opacity }}
    >
      {shapeType === 'rect' && (
        <rect
          x={0}
          y={0}
          width={safeW}
          height={safeH}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeDasharray={dashArray}
        />
      )}
      {shapeType === 'rounded-rect' && (
        <rect
          x={0}
          y={0}
          width={safeW}
          height={safeH}
          rx={Math.min(safeW, safeH) * 0.16}
          ry={Math.min(safeW, safeH) * 0.16}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeDasharray={dashArray}
        />
      )}
      {shapeType === 'ellipse' && (
        <ellipse
          cx={safeW / 2}
          cy={safeH / 2}
          rx={safeW / 2}
          ry={safeH / 2}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeDasharray={dashArray}
        />
      )}
      {(shapeType === 'triangle' ||
        shapeType === 'diamond' ||
        shapeType === 'star') && (
        <polygon
          points={getPolygonVertices(shapeType)
            .map((p) => `${p.x * safeW},${p.y * safeH}`)
            .join(' ')}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
          strokeDasharray={dashArray}
        />
      )}
    </svg>
  );
}

function ImageLineSvg({
  x1,
  y1,
  x2,
  y2,
  color,
  strokeWidth,
  strokeStyle,
  opacity,
  isArrow,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  strokeWidth: number;
  strokeStyle?: StrokeStyle;
  opacity: number;
  isArrow: boolean;
}) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = Math.max(10, strokeWidth * 4);
  const p1x = x2 - headLen * Math.cos(angle - Math.PI / 6);
  const p1y = y2 - headLen * Math.sin(angle - Math.PI / 6);
  const p2x = x2 - headLen * Math.cos(angle + Math.PI / 6);
  const p2y = y2 - headLen * Math.sin(angle + Math.PI / 6);
  const dashArray =
    strokeStyle === 'dashed'
      ? `${Math.max(4, strokeWidth * 3)} ${Math.max(3, strokeWidth * 2)}`
      : undefined;
  return (
    <g opacity={opacity}>
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={dashArray}
      />
      {isArrow && (
        <polygon
          points={`${x2},${y2} ${p1x},${p1y} ${p2x},${p2y}`}
          fill={color}
        />
      )}
    </g>
  );
}
