'use client';

import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type {
  Annotation,
  BoxShapeType,
  DocumentSnapshot,
  LineAnnotation,
  PageModel,
  PathAnnotation,
  RedactAnnotation,
  ShapeAnnotation,
  TextAnnotation,
  TextFontFamily,
} from '@/store/types';
import { useEditorStore } from '@/store/editorStore';
import { generateId, getVisualPageSize } from '@/lib/coordinates';
import {
  getPolygonVertices,
  isBoxShapeType,
  isShapeToolType,
} from '@/lib/shapes';

type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface AnnotationOverlayProps {
  page: PageModel;
  pageIndex: number;
  zoom: number;
  annotations: Annotation[];
  hasFormFields: boolean;
}

interface DraftPath {
  type: 'pen' | 'highlighter';
  points: Array<{ x: number; y: number }>;
  color: string;
  strokeWidth: number;
  opacity: number;
}

interface DraftBox {
  type: BoxShapeType | 'redact';
  startX: number;
  startY: number;
  currX: number;
  currY: number;
}

interface DraftLine {
  type: 'line' | 'arrow';
  startX: number;
  startY: number;
  currX: number;
  currY: number;
}

interface DragState {
  mode: 'move' | 'resize' | 'rotate';
  annotationId: string;
  handle?: ResizeHandle;
  startClientX: number;
  startClientY: number;
  orig: Annotation;
  centerClientX?: number;
  centerClientY?: number;
  startAngle?: number;
  snapshot: DocumentSnapshot;
  moved: boolean;
}

const FONT_CSS_MAP: Record<TextFontFamily, string> = {
  Helvetica: 'Helvetica, Arial, sans-serif',
  Times: '"Times New Roman", Times, serif',
  Courier: '"Courier New", Courier, monospace',
};

export function AnnotationOverlay({
  page,
  pageIndex,
  zoom,
  annotations,
  hasFormFields,
}: AnnotationOverlayProps) {
  const overlayRef = useRef<HTMLDivElement>(null);

  const activeTool = useEditorStore((s) => s.activeTool);
  const selectedAnnotationId = useEditorStore((s) => s.selectedAnnotationId);
  const editingTextId = useEditorStore((s) => s.editingTextId);
  const toolDefaults = useEditorStore((s) => s.toolDefaults);
  const pendingImage = useEditorStore((s) => s.pendingImage);
  const pendingSignature = useEditorStore((s) => s.pendingSignature);

  const selectAnnotation = useEditorStore((s) => s.selectAnnotation);
  const setEditingTextId = useEditorStore((s) => s.setEditingTextId);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const setCurrentPageIndex = useEditorStore((s) => s.setCurrentPageIndex);
  const addAnnotation = useEditorStore((s) => s.addAnnotation);
  const updateAnnotation = useEditorStore((s) => s.updateAnnotation);
  const deleteAnnotation = useEditorStore((s) => s.deleteAnnotation);
  const captureSnapshot = useEditorStore((s) => s.captureSnapshot);
  const pushSnapshot = useEditorStore((s) => s.pushSnapshot);
  const setPendingImage = useEditorStore((s) => s.setPendingImage);
  const setPendingSignature = useEditorStore((s) => s.setPendingSignature);

  const [draftPath, setDraftPath] = useState<DraftPath | null>(null);
  const [draftBox, setDraftBox] = useState<DraftBox | null>(null);
  const [draftLine, setDraftLine] = useState<DraftLine | null>(null);

  const dragRef = useRef<DragState | null>(null);
  const cleanupActiveListenersRef = useRef<(() => void) | null>(null);
  const blurGuardTimerRef = useRef<number | null>(null);
  const textEditMetaRef = useRef<{
    id: string;
    initialText: string;
    snapshot: DocumentSnapshot | null;
    blurGuarded: boolean;
  } | null>(null);

  useEffect(() => {
    return () => {
      cleanupActiveListenersRef.current?.();
      cleanupActiveListenersRef.current = null;
      if (blurGuardTimerRef.current !== null) {
        window.clearTimeout(blurGuardTimerRef.current);
      }
    };
  }, []);

  const { width: pageW, height: pageH } = getVisualPageSize(page);

  const isTypeAnywhereForm = activeTool === 'form' && !hasFormFields;
  const isDrawingTool =
    activeTool === 'pen' ||
    activeTool === 'highlighter' ||
    isShapeToolType(activeTool) ||
    activeTool === 'redact';

  const isPlacingAsset =
    (activeTool === 'image' && Boolean(pendingImage)) ||
    (activeTool === 'signature' && Boolean(pendingSignature));

  const cursorClass = isDrawingTool
    ? 'cursor-crosshair touch-none'
    : activeTool === 'text' || isTypeAnywhereForm
      ? 'cursor-text'
      : isPlacingAsset
        ? 'cursor-copy'
        : 'cursor-default';

  const getLocalPoint = (clientX: number, clientY: number) => {
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
    const scaleX = rect.width / Math.max(1, pageW);
    const scaleY = rect.height / Math.max(1, pageH);
    return {
      x: Math.max(0, Math.min(pageW, (clientX - rect.left) / scaleX)),
      y: Math.max(0, Math.min(pageH, (clientY - rect.top) / scaleY)),
    };
  };

  const handleCanvasPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;

    // Keep current page synced with whichever page the user is actively interacting with
    setCurrentPageIndex(pageIndex);

    // If clicking empty canvas while in select mode, clear selection
    if (activeTool === 'select') {
      selectAnnotation(null);
      setEditingTextId(null);
      return;
    }

    // If form mode on a page with AcroForm widgets, let clicks reach FormOverlay
    if (activeTool === 'form' && hasFormFields) {
      return;
    }

    // Prevent browser default mousedown blur / text selection / touch scroll hijack
    e.preventDefault();

    const pt = getLocalPoint(e.clientX, e.clientY);

    // Place pending image
    if (activeTool === 'image' && pendingImage) {
      const maxW = Math.min(240, pageW * 0.45);
      const ratio =
        pendingImage.naturalWidth / Math.max(1, pendingImage.naturalHeight);
      const w = Math.min(maxW, pendingImage.naturalWidth);
      const h = Math.max(24, w / ratio);
      const newAnn: Annotation = {
        id: generateId(),
        pageId: page.id,
        type: 'image',
        x: Math.max(8, Math.min(pageW - w - 8, pt.x - w / 2)),
        y: Math.max(8, Math.min(pageH - h - 8, pt.y - h / 2)),
        width: w,
        height: h,
        rotation: 0,
        opacity: 1,
        dataUrl: pendingImage.dataUrl,
        mimeType: pendingImage.mimeType,
        naturalWidth: pendingImage.naturalWidth,
        naturalHeight: pendingImage.naturalHeight,
      };
      addAnnotation(newAnn, true);
      setPendingImage(null);
      setActiveTool('select');
      selectAnnotation(newAnn.id);
      return;
    }

    // Place pending signature
    if (activeTool === 'signature' && pendingSignature) {
      const targetW = Math.min(180, pageW * 0.35);
      const ratio =
        pendingSignature.naturalWidth /
        Math.max(1, pendingSignature.naturalHeight);
      const w = targetW;
      const h = Math.max(24, w / ratio);
      const newAnn: Annotation = {
        id: generateId(),
        pageId: page.id,
        type: 'signature',
        x: Math.max(8, Math.min(pageW - w - 8, pt.x - w / 2)),
        y: Math.max(8, Math.min(pageH - h - 8, pt.y - h / 2)),
        width: w,
        height: h,
        rotation: 0,
        opacity: 1,
        dataUrl: pendingSignature.dataUrl,
        label: pendingSignature.label,
        inkColor: pendingSignature.inkColor,
        naturalWidth: pendingSignature.naturalWidth,
        naturalHeight: pendingSignature.naturalHeight,
      };
      addAnnotation(newAnn, true);
      setPendingSignature(null);
      setActiveTool('select');
      selectAnnotation(newAnn.id);
      return;
    }

    // Text or Type-Anywhere Form mode
    if (activeTool === 'text' || isTypeAnywhereForm) {
      const def = toolDefaults.text;
      const defaultW = Math.min(220, pageW - 24);
      const defaultH = Math.max(28, def.fontSize * 1.6);
      const newText: TextAnnotation = {
        id: generateId(),
        pageId: page.id,
        type: 'text',
        x: Math.max(8, Math.min(pageW - defaultW - 8, pt.x)),
        y: Math.max(
          8,
          Math.min(pageH - defaultH - 8, pt.y - def.fontSize * 0.5)
        ),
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
      textEditMetaRef.current = {
        id: newText.id,
        initialText: '',
        snapshot: null, // creation already pushed history
        blurGuarded: true,
      };
      if (blurGuardTimerRef.current !== null) {
        window.clearTimeout(blurGuardTimerRef.current);
      }
      blurGuardTimerRef.current = window.setTimeout(() => {
        if (textEditMetaRef.current?.id === newText.id) {
          textEditMetaRef.current.blurGuarded = false;
        }
      }, 120);
      addAnnotation(newText, true);
      setActiveTool('select');
      setEditingTextId(newText.id);
      return;
    }

    // --- Window-tracked drawing tools (bulletproof across all pages & pointer types) ---
    if (activeTool === 'pen' || activeTool === 'highlighter') {
      const cfg =
        activeTool === 'pen' ? toolDefaults.pen : toolDefaults.highlighter;
      let currentPath: DraftPath = {
        type: activeTool,
        points: [pt],
        color: cfg.color,
        strokeWidth: cfg.strokeWidth,
        opacity: cfg.opacity,
      };
      setDraftPath(currentPath);

      const onMove = (moveEvt: PointerEvent) => {
        const nextPt = getLocalPoint(moveEvt.clientX, moveEvt.clientY);
        const last = currentPath.points[currentPath.points.length - 1];
        if (Math.hypot(nextPt.x - last.x, nextPt.y - last.y) < 1.2) return;
        currentPath = {
          ...currentPath,
          points: [...currentPath.points, nextPt],
        };
        setDraftPath(currentPath);
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
        if (cleanupActiveListenersRef.current === cleanup) {
          cleanupActiveListenersRef.current = null;
        }
      };

      const onEnd = () => {
        cleanup();

        const pts =
          currentPath.points.length === 1
            ? [
                currentPath.points[0],
                {
                  x: currentPath.points[0].x + 0.5,
                  y: currentPath.points[0].y + 0.5,
                },
              ]
            : currentPath.points;

        if (pts.length >= 2) {
          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          for (const p of pts) {
            if (p.x < minX) minX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.x > maxX) maxX = p.x;
            if (p.y > maxY) maxY = p.y;
          }
          const pad = Math.max(2, currentPath.strokeWidth / 2);
          const bx = Math.max(0, minX - pad);
          const by = Math.max(0, minY - pad);
          const bw = Math.max(6, maxX - minX + pad * 2);
          const bh = Math.max(6, maxY - minY + pad * 2);

          const normalized = pts.map((p) => ({
            x: (p.x - bx) / bw,
            y: (p.y - by) / bh,
          }));

          const ann: PathAnnotation = {
            id: generateId(),
            pageId: page.id,
            type: currentPath.type,
            x: bx,
            y: by,
            width: bw,
            height: bh,
            rotation: 0,
            opacity: currentPath.opacity,
            points: normalized,
            color: currentPath.color,
            strokeWidth: currentPath.strokeWidth,
          };
          addAnnotation(ann, true);
        }
        setDraftPath(null);
      };

      cleanupActiveListenersRef.current?.();
      cleanupActiveListenersRef.current = cleanup;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
      return;
    }

    if (isBoxShapeType(activeTool) || activeTool === 'redact') {
      let currentBox: DraftBox = {
        type: activeTool,
        startX: pt.x,
        startY: pt.y,
        currX: pt.x,
        currY: pt.y,
      };
      setDraftBox(currentBox);

      const onMove = (moveEvt: PointerEvent) => {
        const nextPt = getLocalPoint(moveEvt.clientX, moveEvt.clientY);
        let currX = nextPt.x;
        let currY = nextPt.y;
        if (moveEvt.shiftKey) {
          const dx = currX - currentBox.startX;
          const dy = currY - currentBox.startY;
          const side = Math.max(Math.abs(dx), Math.abs(dy));
          currX = currentBox.startX + Math.sign(dx || 1) * side;
          currY = currentBox.startY + Math.sign(dy || 1) * side;
        }
        currentBox = { ...currentBox, currX, currY };
        setDraftBox(currentBox);
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
        if (cleanupActiveListenersRef.current === cleanup) {
          cleanupActiveListenersRef.current = null;
        }
      };

      const onEnd = () => {
        cleanup();

        const x = Math.min(currentBox.startX, currentBox.currX);
        const y = Math.min(currentBox.startY, currentBox.currY);
        const w = Math.abs(currentBox.currX - currentBox.startX);
        const h = Math.abs(currentBox.currY - currentBox.startY);

        if (w >= 6 && h >= 6) {
          const defaults = useEditorStore.getState().toolDefaults;
          if (currentBox.type === 'redact') {
            const ann: RedactAnnotation = {
              id: generateId(),
              pageId: page.id,
              type: 'redact',
              x,
              y,
              width: w,
              height: h,
              rotation: 0,
              opacity: 1,
              fillColor: defaults.redact.fillColor,
            };
            addAnnotation(ann, true);
          } else {
            const def = defaults.shape;
            const ann: ShapeAnnotation = {
              id: generateId(),
              pageId: page.id,
              type: currentBox.type,
              x,
              y,
              width: w,
              height: h,
              rotation: 0,
              opacity: def.opacity,
              strokeColor: def.strokeColor,
              strokeWidth: def.strokeWidth,
              strokeStyle: def.strokeStyle,
              fillColor: def.fillColor,
            };
            addAnnotation(ann, true);
            selectAnnotation(ann.id);
            setActiveTool('select');
          }
        }
        setDraftBox(null);
      };

      cleanupActiveListenersRef.current?.();
      cleanupActiveListenersRef.current = cleanup;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
      return;
    }

    if (activeTool === 'line' || activeTool === 'arrow') {
      let currentLine: DraftLine = {
        type: activeTool,
        startX: pt.x,
        startY: pt.y,
        currX: pt.x,
        currY: pt.y,
      };
      setDraftLine(currentLine);

      const onMove = (moveEvt: PointerEvent) => {
        const nextPt = getLocalPoint(moveEvt.clientX, moveEvt.clientY);
        let currX = nextPt.x;
        let currY = nextPt.y;
        if (moveEvt.shiftKey) {
          const dx = currX - currentLine.startX;
          const dy = currY - currentLine.startY;
          const len = Math.hypot(dx, dy);
          const angle =
            Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12);
          currX = currentLine.startX + Math.cos(angle) * len;
          currY = currentLine.startY + Math.sin(angle) * len;
        }
        currentLine = { ...currentLine, currX, currY };
        setDraftLine(currentLine);
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
        if (cleanupActiveListenersRef.current === cleanup) {
          cleanupActiveListenersRef.current = null;
        }
      };

      const onEnd = () => {
        cleanup();

        const dist = Math.hypot(
          currentLine.currX - currentLine.startX,
          currentLine.currY - currentLine.startY
        );
        if (dist >= 8) {
          const def = useEditorStore.getState().toolDefaults.shape;
          const pad = Math.max(8, def.strokeWidth * 3);
          const minX = Math.min(currentLine.startX, currentLine.currX) - pad;
          const minY = Math.min(currentLine.startY, currentLine.currY) - pad;
          const maxX = Math.max(currentLine.startX, currentLine.currX) + pad;
          const maxY = Math.max(currentLine.startY, currentLine.currY) + pad;
          const bw = Math.max(16, maxX - minX);
          const bh = Math.max(16, maxY - minY);

          const ann: LineAnnotation = {
            id: generateId(),
            pageId: page.id,
            type: currentLine.type,
            x: minX,
            y: minY,
            width: bw,
            height: bh,
            rotation: 0,
            opacity: def.opacity,
            start: {
              x: (currentLine.startX - minX) / bw,
              y: (currentLine.startY - minY) / bh,
            },
            end: {
              x: (currentLine.currX - minX) / bw,
              y: (currentLine.currY - minY) / bh,
            },
            strokeColor: def.strokeColor,
            strokeWidth: def.strokeWidth,
            strokeStyle: def.strokeStyle,
          };
          addAnnotation(ann, true);
          selectAnnotation(ann.id);
          setActiveTool('select');
        }
        setDraftLine(null);
      };

      cleanupActiveListenersRef.current?.();
      cleanupActiveListenersRef.current = cleanup;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    }
  };

  // --- Object Move / Resize / Rotate Handlers ---
  const startObjectDrag = (
    e: ReactPointerEvent,
    ann: Annotation,
    mode: 'move' | 'resize' | 'rotate',
    handle?: ResizeHandle
  ) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    e.preventDefault();

    setCurrentPageIndex(pageIndex);
    selectAnnotation(ann.id);
    if (mode !== 'move' || editingTextId !== ann.id) {
      setEditingTextId(null);
    }

    const snapshot = captureSnapshot();
    let centerClientX = 0;
    let centerClientY = 0;
    let startAngle = 0;

    if (mode === 'rotate' && overlayRef.current) {
      const rect = overlayRef.current.getBoundingClientRect();
      const scaleX = rect.width / Math.max(1, pageW);
      const scaleY = rect.height / Math.max(1, pageH);
      centerClientX = rect.left + (ann.x + ann.width / 2) * scaleX;
      centerClientY = rect.top + (ann.y + ann.height / 2) * scaleY;
      startAngle = Math.atan2(
        e.clientY - centerClientY,
        e.clientX - centerClientX
      );
    }

    dragRef.current = {
      mode,
      annotationId: ann.id,
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      orig: structuredClone(ann),
      centerClientX,
      centerClientY,
      startAngle,
      snapshot,
      moved: false,
    };

    const onWindowPointerMove = (moveEvt: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;

      const dxPdf = (moveEvt.clientX - drag.startClientX) / zoom;
      const dyPdf = (moveEvt.clientY - drag.startClientY) / zoom;

      if (Math.abs(dxPdf) > 0.5 || Math.abs(dyPdf) > 0.5) {
        drag.moved = true;
      }

      if (drag.mode === 'move') {
        updateAnnotation(drag.annotationId, {
          x: drag.orig.x + dxPdf,
          y: drag.orig.y + dyPdf,
        });
        return;
      }

      if (drag.mode === 'rotate') {
        const angle = Math.atan2(
          moveEvt.clientY - (drag.centerClientY ?? 0),
          moveEvt.clientX - (drag.centerClientX ?? 0)
        );
        const deltaDeg = ((angle - (drag.startAngle ?? 0)) * 180) / Math.PI;
        let nextRot = ((drag.orig.rotation + deltaDeg) % 360 + 360) % 360;
        if (moveEvt.shiftKey) {
          nextRot = Math.round(nextRot / 15) * 15;
        }
        updateAnnotation(drag.annotationId, {
          rotation: Math.round(nextRot),
        });
        return;
      }

      if (drag.mode === 'resize' && drag.handle) {
        const minSize = 14;
        const h = drag.handle;
        let nx = drag.orig.x;
        let ny = drag.orig.y;
        let nw = drag.orig.width;
        let nh = drag.orig.height;

        // Rotate screen delta into object local axes if object is rotated
        const rad = (-drag.orig.rotation * Math.PI) / 180;
        const localDx = dxPdf * Math.cos(rad) - dyPdf * Math.sin(rad);
        const localDy = dxPdf * Math.sin(rad) + dyPdf * Math.cos(rad);

        if (h.includes('e')) {
          nw = Math.max(minSize, drag.orig.width + localDx);
        }
        if (h.includes('w')) {
          const proposedW = Math.max(minSize, drag.orig.width - localDx);
          nx = drag.orig.x + (drag.orig.width - proposedW);
          nw = proposedW;
        }
        if (h.includes('s')) {
          nh = Math.max(minSize, drag.orig.height + localDy);
        }
        if (h.includes('n')) {
          const proposedH = Math.max(minSize, drag.orig.height - localDy);
          ny = drag.orig.y + (drag.orig.height - proposedH);
          nh = proposedH;
        }

        const isCorner = h.length === 2;
        const isAspectLocked =
          isCorner &&
          (drag.orig.type === 'image' || drag.orig.type === 'signature') &&
          !moveEvt.shiftKey;

        if (isAspectLocked) {
          const ratio = drag.orig.width / Math.max(1, drag.orig.height);
          const adjustedH = nw / ratio;
          if (h.includes('n')) {
            ny = drag.orig.y + (drag.orig.height - adjustedH);
          }
          nh = Math.max(minSize, adjustedH);
        }

        updateAnnotation(drag.annotationId, {
          x: nx,
          y: ny,
          width: nw,
          height: nh,
        });
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
      if (cleanupActiveListenersRef.current === cleanup) {
        cleanupActiveListenersRef.current = null;
      }
    };

    const onWindowPointerUp = () => {
      const drag = dragRef.current;
      if (drag && drag.moved) {
        pushSnapshot(drag.snapshot);
      }
      dragRef.current = null;
      cleanup();
    };

    cleanupActiveListenersRef.current?.();
    cleanupActiveListenersRef.current = cleanup;
    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerUp);
  };

  // In Form mode on pages with detected AcroForm fields, allow clicks to reach FormOverlay underneath
  const overlayPointerEvents =
    activeTool === 'form' && hasFormFields ? 'none' : 'auto';

  return (
    <div
      ref={overlayRef}
      onPointerDown={handleCanvasPointerDown}
      style={{ pointerEvents: overlayPointerEvents }}
      className={`absolute inset-0 z-10 select-none ${cursorClass}`}
    >
      {/* Existing annotations */}
      {annotations.map((ann) => {
        const isSelected = selectedAnnotationId === ann.id;
        const isEditing = editingTextId === ann.id && ann.type === 'text';
        const left = ann.x * zoom;
        const top = ann.y * zoom;
        const width = ann.width * zoom;
        const height = ann.height * zoom;
        const canSelect = activeTool === 'select';

        return (
          <div
            key={ann.id}
            style={{
              left,
              top,
              width,
              height,
              transform: ann.rotation ? `rotate(${ann.rotation}deg)` : undefined,
              transformOrigin: 'center center',
              mixBlendMode: ann.type === 'highlighter' ? 'multiply' : undefined,
              pointerEvents: canSelect ? 'auto' : 'none',
            }}
            onPointerDown={(e) => {
              if (!canSelect) return;
              if (isEditing) {
                e.stopPropagation();
                return;
              }
              startObjectDrag(e, ann, 'move');
            }}
            onDoubleClick={(e) => {
              if (ann.type === 'text') {
                e.stopPropagation();
                textEditMetaRef.current = {
                  id: ann.id,
                  initialText: ann.text,
                  snapshot: captureSnapshot(),
                  blurGuarded: false,
                };
                setActiveTool('select');
                setEditingTextId(ann.id);
              }
            }}
            className={`absolute ${
              canSelect && !isEditing ? 'cursor-move touch-none' : ''
            }`}
          >
            {/* Visual representation */}
            <AnnotationContent
              ann={ann}
              zoom={zoom}
              isEditing={isEditing}
              onChangeText={(nextText) => {
                updateAnnotation(ann.id, { text: nextText });
              }}
              onBlurText={() => {
                const meta = textEditMetaRef.current;
                // Guard against accidental immediate blur within 120ms of creation
                if (meta && meta.id === ann.id && meta.blurGuarded) {
                  return;
                }
                if (ann.type === 'text' && !ann.text.trim()) {
                  textEditMetaRef.current = null;
                  deleteAnnotation(ann.id);
                } else {
                  if (
                    meta &&
                    meta.id === ann.id &&
                    meta.snapshot &&
                    ann.type === 'text' &&
                    meta.initialText !== ann.text
                  ) {
                    pushSnapshot(meta.snapshot);
                  }
                  textEditMetaRef.current = null;
                  setEditingTextId(null);
                }
              }}
              onAutoResizeHeight={(nextHeightPdf) => {
                if (nextHeightPdf > ann.height + 2) {
                  updateAnnotation(ann.id, { height: nextHeightPdf });
                }
              }}
            />

            {/* Selection outline & handles */}
            {isSelected && (
              <div
                className="pointer-events-none absolute -inset-[1px] border border-[var(--accent)]"
                style={{ mixBlendMode: 'normal' }}
              >
                {/* Rotation stem + knob */}
                <div className="pointer-events-auto absolute -top-7 left-1/2 flex -translate-x-1/2 flex-col items-center">
                  <button
                    type="button"
                    aria-label="Rotate object"
                    onPointerDown={(e) => startObjectDrag(e, ann, 'rotate')}
                    className="h-3.5 w-3.5 cursor-grab rounded-full border-[1.5px] border-[var(--accent)] bg-white active:cursor-grabbing"
                  />
                  <div className="h-3.5 w-[1px] bg-[var(--accent)]" />
                </div>

                {/* 8 resize handles */}
                {(
                  [
                    { id: 'nw', cls: '-left-1 -top-1 cursor-nwse-resize' },
                    {
                      id: 'n',
                      cls: 'left-1/2 -top-1 -translate-x-1/2 cursor-ns-resize',
                    },
                    { id: 'ne', cls: '-right-1 -top-1 cursor-nesw-resize' },
                    {
                      id: 'e',
                      cls: '-right-1 top-1/2 -translate-y-1/2 cursor-ew-resize',
                    },
                    { id: 'se', cls: '-right-1 -bottom-1 cursor-nwse-resize' },
                    {
                      id: 's',
                      cls: 'left-1/2 -bottom-1 -translate-x-1/2 cursor-ns-resize',
                    },
                    { id: 'sw', cls: '-left-1 -bottom-1 cursor-nesw-resize' },
                    {
                      id: 'w',
                      cls: '-left-1 top-1/2 -translate-y-1/2 cursor-ew-resize',
                    },
                  ] as Array<{ id: ResizeHandle; cls: string }>
                ).map((h) => (
                  <div
                    key={h.id}
                    onPointerDown={(e) => startObjectDrag(e, ann, 'resize', h.id)}
                    className={`pointer-events-auto absolute h-2 w-2 rounded-[2px] border-[1.5px] border-[var(--accent)] bg-white ${h.cls}`}
                  />
                ))}
              </div>
            )}
          </div>
        );
      })}

      {/* Live draft freehand path */}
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

      {/* Live draft box (all box shapes + redact) */}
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
          {draftBox.type === 'redact' ? (
            <div
              className="h-full w-full border border-[var(--accent)]"
              style={{
                backgroundColor: toolDefaults.redact.fillColor,
                opacity: 0.85,
              }}
            />
          ) : (
            <BoxShapeSvg
              type={draftBox.type}
              width={Math.abs(draftBox.currX - draftBox.startX) * zoom}
              height={Math.abs(draftBox.currY - draftBox.startY) * zoom}
              fillColor={toolDefaults.shape.fillColor}
              strokeColor={toolDefaults.shape.strokeColor}
              strokeWidth={toolDefaults.shape.strokeWidth * zoom}
              strokeStyle={toolDefaults.shape.strokeStyle}
              opacity={toolDefaults.shape.opacity}
            />
          )}
        </div>
      )}

      {/* Live draft line / arrow */}
      {draftLine && (
        <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
          <LineSvgPrimitive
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
  );
}

function TextEditorBox({
  value,
  style,
  zoom,
  onChangeText,
  onBlurText,
  onAutoResizeHeight,
}: {
  value: string;
  style: React.CSSProperties;
  zoom: number;
  onChangeText: (val: string) => void;
  onBlurText: () => void;
  onAutoResizeHeight: (hPdf: number) => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    // Focus without causing any scroll container to jump!
    const raf = requestAnimationFrame(() => {
      el.focus({ preventScroll: true });
      const len = el.value.length;
      el.setSelectionRange(len, len);
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <textarea
      ref={textareaRef}
      value={value}
      placeholder="Type text..."
      aria-label="Edit text annotation"
      onPointerDown={(e) => e.stopPropagation()}
      onChange={(e) => {
        onChangeText(e.target.value);
        const nextHeightPdf = e.currentTarget.scrollHeight / zoom;
        onAutoResizeHeight(nextHeightPdf);
      }}
      onBlur={onBlurText}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          onBlurText();
        }
      }}
      style={style}
      className="h-full w-full resize-none overflow-hidden bg-white/90 outline-none"
    />
  );
}

function AnnotationContent({
  ann,
  zoom,
  isEditing,
  onChangeText,
  onBlurText,
  onAutoResizeHeight,
}: {
  ann: Annotation;
  zoom: number;
  isEditing: boolean;
  onChangeText: (val: string) => void;
  onBlurText: () => void;
  onAutoResizeHeight: (hPdf: number) => void;
}) {
  switch (ann.type) {
    case 'text': {
      const style = {
        fontFamily: FONT_CSS_MAP[ann.fontFamily],
        fontSize: `${ann.fontSize * zoom}px`,
        lineHeight: 1.3,
        color: ann.color,
        fontWeight: ann.bold ? 700 : 400,
        fontStyle: ann.italic ? 'italic' : 'normal',
        textAlign: ann.align,
        opacity: ann.opacity,
        padding: `${2 * zoom}px ${4 * zoom}px`,
      } as const;

      if (isEditing) {
        return (
          <TextEditorBox
            value={ann.text}
            style={style}
            zoom={zoom}
            onChangeText={onChangeText}
            onBlurText={onBlurText}
            onAutoResizeHeight={onAutoResizeHeight}
          />
        );
      }

      return (
        <div
          style={style}
          className="h-full w-full whitespace-pre-wrap break-words"
        >
          {ann.text || (
            <span className="opacity-40">Double-click to edit</span>
          )}
        </div>
      );
    }

    case 'pen':
    case 'highlighter': {
      const w = ann.width * zoom;
      const h = ann.height * zoom;
      return (
        <svg
          width={w}
          height={h}
          className="h-full w-full overflow-visible"
        >
          <polyline
            fill="none"
            stroke={ann.color}
            strokeWidth={ann.strokeWidth * zoom}
            strokeOpacity={ann.opacity}
            strokeLinecap="round"
            strokeLinejoin="round"
            points={ann.points
              .map((p) => `${p.x * w},${p.y * h}`)
              .join(' ')}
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
        <BoxShapeSvg
          type={ann.type}
          width={ann.width * zoom}
          height={ann.height * zoom}
          fillColor={ann.fillColor}
          strokeColor={ann.strokeColor}
          strokeWidth={ann.strokeWidth * zoom}
          strokeStyle={ann.strokeStyle}
          opacity={ann.opacity}
        />
      );

    case 'line':
    case 'arrow': {
      const w = ann.width * zoom;
      const h = ann.height * zoom;
      return (
        <svg width={w} height={h} className="h-full w-full overflow-visible">
          <LineSvgPrimitive
            x1={ann.start.x * w}
            y1={ann.start.y * h}
            x2={ann.end.x * w}
            y2={ann.end.y * h}
            color={ann.strokeColor}
            strokeWidth={ann.strokeWidth * zoom}
            strokeStyle={ann.strokeStyle}
            opacity={ann.opacity}
            isArrow={ann.type === 'arrow'}
          />
        </svg>
      );
    }

    case 'image':
    case 'signature':
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={ann.dataUrl}
          alt={
            ann.type === 'signature'
              ? ann.label || 'Signature'
              : 'Inserted image'
          }
          draggable={false}
          className="h-full w-full object-fill"
          style={{ opacity: ann.opacity }}
        />
      );

    case 'redact':
      return (
        <div
          className="h-full w-full"
          style={{ backgroundColor: ann.fillColor || '#000000' }}
        />
      );
  }
}

function BoxShapeSvg({
  type,
  width,
  height,
  fillColor,
  strokeColor,
  strokeWidth,
  strokeStyle = 'solid',
  opacity,
}: {
  type: BoxShapeType;
  width: number;
  height: number;
  fillColor: string;
  strokeColor: string;
  strokeWidth: number;
  strokeStyle?: 'solid' | 'dashed';
  opacity: number;
}) {
  const fill = fillColor === 'transparent' ? 'none' : fillColor;
  const stroke =
    strokeWidth > 0 && strokeColor !== 'transparent' ? strokeColor : 'none';
  const dash =
    strokeStyle === 'dashed'
      ? `${Math.max(4, strokeWidth * 3)} ${Math.max(3, strokeWidth * 2)}`
      : undefined;

  if (type === 'rect' || type === 'rounded-rect') {
    const r = type === 'rounded-rect' ? Math.min(width, height) * 0.16 : 0;
    return (
      <svg width={width} height={height} className="h-full w-full overflow-visible">
        <rect
          x={0}
          y={0}
          width={Math.max(1, width)}
          height={Math.max(1, height)}
          rx={r}
          ry={r}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeDasharray={dash}
          strokeLinejoin="round"
          opacity={opacity}
        />
      </svg>
    );
  }

  if (type === 'ellipse') {
    return (
      <svg width={width} height={height} className="h-full w-full overflow-visible">
        <ellipse
          cx={width / 2}
          cy={height / 2}
          rx={Math.max(0.5, width / 2)}
          ry={Math.max(0.5, height / 2)}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeDasharray={dash}
          opacity={opacity}
        />
      </svg>
    );
  }

  const pts = getPolygonVertices(type)
    .map((p) => `${p.x * width},${p.y * height}`)
    .join(' ');

  return (
    <svg width={width} height={height} className="h-full w-full overflow-visible">
      <polygon
        points={pts}
        fill={fill}
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeDasharray={dash}
        strokeLinejoin="round"
        opacity={opacity}
      />
    </svg>
  );
}

function LineSvgPrimitive({
  x1,
  y1,
  x2,
  y2,
  color,
  strokeWidth,
  strokeStyle = 'solid',
  opacity,
  isArrow,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  strokeWidth: number;
  strokeStyle?: 'solid' | 'dashed';
  opacity: number;
  isArrow: boolean;
}) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = Math.max(10, strokeWidth * 4);
  const p1x = x2 - headLen * Math.cos(angle - Math.PI / 6);
  const p1y = y2 - headLen * Math.sin(angle - Math.PI / 6);
  const p2x = x2 - headLen * Math.cos(angle + Math.PI / 6);
  const p2y = y2 - headLen * Math.sin(angle + Math.PI / 6);
  const dash =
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
        strokeDasharray={dash}
        strokeLinecap="round"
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
