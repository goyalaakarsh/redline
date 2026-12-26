'use client';

import { useEffect, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowUpRight,
  Bold,
  Check,
  Circle,
  Copy,
  Crop,
  Diamond,
  Download,
  Eye,
  FlipHorizontal2,
  FlipVertical2,
  FolderOpen,
  Highlighter,
  Italic,
  Link2,
  Link2Off,
  Maximize2,
  Minus,
  MousePointer2,
  PenLine,
  PenTool,
  Plus,
  QrCode,
  RectangleHorizontal,
  Redo2,
  RotateCcw,
  RotateCw,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  Star,
  Trash2,
  Triangle,
  Type,
  Undo2,
  EyeOff,
} from 'lucide-react';
import { useImageStore, type ImageStudioTool } from '@/store/imageStore';
import { useEditorStore } from '@/store/editorStore';
import {
  IMAGE_PRESETS,
  getRotatedBaseDimensions,
  type PrivacyMode,
} from '@/lib/imageEngine';
import { Tooltip } from '@/components/ui/Tooltip';
import { ColorPicker } from '@/components/ui/ColorPicker';
import { ImageCanvas } from '@/components/image-studio/ImageCanvas';
import { ImageExportDialog } from '@/components/image-studio/ImageExportDialog';
import { isBoxShapeType, isShapeAnnotation, isShapeToolType } from '@/lib/shapes';
import { recolorSignatureDataUrl } from '@/lib/signatures';
import type {
  ShapeToolType,
  StrokeStyle,
  TextAlign,
  TextFontFamily,
} from '@/store/types';

interface ImageStudioProps {
  onOpenNewFile: () => void;
  onOpenQrStudio: () => void;
  onOpenWorkspace: (mode: 'batch' | 'compare' | 'stitch' | 'qr') => void;
  onCloseToHome: () => void;
}

const CROP_RATIOS: Array<{ label: string; value: number | null }> = [
  { label: 'Free', value: null },
  { label: '1:1', value: 1 },
  { label: '4:3', value: 4 / 3 },
  { label: '16:9', value: 16 / 9 },
  { label: '3:2', value: 3 / 2 },
  { label: '9:16', value: 9 / 16 },
  { label: 'ID 35×45', value: 35 / 45 },
];

const SHAPE_OPTIONS: Array<{
  type: ShapeToolType;
  label: string;
  icon: typeof Square;
}> = [
  { type: 'rect', label: 'Rectangle', icon: Square },
  { type: 'rounded-rect', label: 'Rounded rect', icon: RectangleHorizontal },
  { type: 'ellipse', label: 'Ellipse', icon: Circle },
  { type: 'triangle', label: 'Triangle', icon: Triangle },
  { type: 'diamond', label: 'Diamond', icon: Diamond },
  { type: 'star', label: 'Star', icon: Star },
  { type: 'line', label: 'Line', icon: Minus },
  { type: 'arrow', label: 'Arrow', icon: ArrowUpRight },
];

const SIGNATURE_INK_PRESETS = [
  { hex: '#141416', name: 'Black ink' },
  { hex: '#1D4ED8', name: 'Blue ink' },
  { hex: '#1E3A5F', name: 'Navy ink' },
  { hex: '#991B1B', name: 'Crimson ink' },
  { hex: '#166534', name: 'Forest ink' },
  { hex: '#6B21A8', name: 'Plum ink' },
];

export function ImageStudio({
  onOpenNewFile,
  onOpenQrStudio,
  onOpenWorkspace,
  onCloseToHome,
}: ImageStudioProps) {
  const fileName = useImageStore((s) => s.fileName);
  const naturalWidth = useImageStore((s) => s.naturalWidth);
  const naturalHeight = useImageStore((s) => s.naturalHeight);
  const exif = useImageStore((s) => s.exif);
  const adjustments = useImageStore((s) => s.adjustments);
  const transform = useImageStore((s) => s.transform);
  const objects = useImageStore((s) => s.objects);
  const activeTool = useImageStore((s) => s.activeTool);
  const lastShapeTool = useImageStore((s) => s.lastShapeTool);
  const selectedObjectId = useImageStore((s) => s.selectedObjectId);
  const cropAspect = useImageStore((s) => s.cropAspect);
  const zoom = useImageStore((s) => s.zoom);
  const compareOriginal = useImageStore((s) => s.compareOriginal);
  const toolDefaults = useImageStore((s) => s.toolDefaults);
  const canUndo = useImageStore((s) => s.past.length > 0);
  const canRedo = useImageStore((s) => s.future.length > 0);

  const setFileName = useImageStore((s) => s.setFileName);
  const setActiveTool = useImageStore((s) => s.setActiveTool);
  const setZoom = useImageStore((s) => s.setZoom);
  const setZoomMode = useImageStore((s) => s.setZoomMode);
  const setCompareOriginal = useImageStore((s) => s.setCompareOriginal);
  const setExportOpen = useImageStore((s) => s.setExportOpen);
  const updateAdjustments = useImageStore((s) => s.updateAdjustments);
  const applyPreset = useImageStore((s) => s.applyPreset);
  const resetAdjustments = useImageStore((s) => s.resetAdjustments);
  const rotate90 = useImageStore((s) => s.rotate90);
  const flip = useImageStore((s) => s.flip);
  const setStraighten = useImageStore((s) => s.setStraighten);
  const resizeTarget = useImageStore((s) => s.resizeTarget);
  const setCropAspect = useImageStore((s) => s.setCropAspect);
  const setDraftCrop = useImageStore((s) => s.setDraftCrop);
  const commitCrop = useImageStore((s) => s.commitCrop);
  const resetCrop = useImageStore((s) => s.resetCrop);
  const updateToolDefaults = useImageStore((s) => s.updateToolDefaults);
  const updateObject = useImageStore((s) => s.updateObject);
  const deleteObject = useImageStore((s) => s.deleteObject);
  const duplicateSelected = useImageStore((s) => s.duplicateSelected);
  const setPendingStamp = useImageStore((s) => s.setPendingStamp);
  const undo = useImageStore((s) => s.undo);
  const redo = useImageStore((s) => s.redo);

  const savedSignatures = useEditorStore((s) => s.savedSignatures);
  const setSettingsOpen = useEditorStore((s) => s.setSettingsOpen);
  const setSignatureModalOpen = useEditorStore((s) => s.setSignatureModalOpen);

  const [editingName, setEditingName] = useState(false);
  const [lockAspect, setLockAspect] = useState(true);
  const [resizeWInput, setResizeWInput] = useState<string | null>(null);
  const [resizeHInput, setResizeHInput] = useState<string | null>(null);
  const [showExifPopover, setShowExifPopover] = useState(false);

  const widthField = resizeWInput ?? String(transform.targetWidth);
  const heightField = resizeHInput ?? String(transform.targetHeight);

  const selectedObj = selectedObjectId
    ? objects.find((o) => o.id === selectedObjectId) ?? null
    : null;

  // Keyboard shortcuts for Image Studio
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      const mod = e.metaKey || e.ctrlKey;

      if (e.key === 'Escape') {
        const s = useImageStore.getState();
        if (s.exportOpen) {
          s.setExportOpen(false);
        } else if (s.editingTextId) {
          s.setEditingTextId(null);
        } else if (s.selectedObjectId) {
          s.selectObject(null);
        } else if (s.activeTool !== 'select') {
          s.setActiveTool('select');
        }
        return;
      }

      if (typing) return;

      if (mod) {
        const k = e.key.toLowerCase();
        if (k === 'z') {
          e.preventDefault();
          if (e.shiftKey) redo();
          else undo();
        } else if (k === 'd' && selectedObjectId) {
          e.preventDefault();
          duplicateSelected();
        } else if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          setZoom(useImageStore.getState().zoom * 1.15, 'custom');
        } else if (e.key === '-') {
          e.preventDefault();
          setZoom(useImageStore.getState().zoom / 1.15, 'custom');
        } else if (e.key === '0') {
          e.preventDefault();
          setZoomMode('fit');
        }
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedObjectId) {
        e.preventDefault();
        deleteObject(selectedObjectId);
        return;
      }

      // Precision arrow-key nudging for selected image object
      if (
        selectedObjectId &&
        !useImageStore.getState().editingTextId &&
        (e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown')
      ) {
        const obj = useImageStore
          .getState()
          .objects.find((o) => o.id === selectedObjectId);
        if (obj) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          const dx =
            e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy =
            e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          useImageStore
            .getState()
            .updateObject(obj.id, { x: obj.x + dx, y: obj.y + dy }, true);
          return;
        }
      }

      const keyMap: Record<string, ImageStudioTool> = {
        v: 'select',
        c: 'crop',
        e: 'adjust',
        m: 'transform',
        t: 'text',
        p: 'pen',
        h: 'highlighter',
        r: 'rect',
        o: 'ellipse',
        l: 'line',
        a: 'arrow',
        x: 'privacy',
      };
      const mapped = keyMap[e.key.toLowerCase()];
      if (mapped) setActiveTool(mapped);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    undo,
    redo,
    selectedObjectId,
    duplicateSelected,
    deleteObject,
    setZoom,
    setZoomMode,
    setActiveTool,
  ]);

  const handleApplyCropAspect = (ratio: number | null) => {
    setCropAspect(ratio);
    const base = getRotatedBaseDimensions(
      naturalWidth || 1,
      naturalHeight || 1,
      transform.rotation
    );
    if (!ratio) {
      setDraftCrop({ x: 0.05, y: 0.05, width: 0.9, height: 0.9 });
      return;
    }
    const imgRatio = base.width / Math.max(1, base.height);
    let w = 0.85;
    let h = (w * imgRatio) / ratio;
    if (h > 0.9) {
      h = 0.9;
      w = (h * ratio) / imgRatio;
    }
    setDraftCrop({
      x: Math.max(0, (1 - w) / 2),
      y: Math.max(0, (1 - h) / 2),
      width: Math.min(1, w),
      height: Math.min(1, h),
    });
  };

  const applyResizeInputs = () => {
    const w = parseInt(widthField, 10);
    const h = parseInt(heightField, 10);
    if (Number.isFinite(w) && Number.isFinite(h) && w >= 16 && h >= 16) {
      resizeTarget(w, h);
    }
    setResizeWInput(null);
    setResizeHInput(null);
  };

  const isShapeActive = isShapeToolType(activeTool);
  const ActiveShapeIcon =
    SHAPE_OPTIONS.find((s) => s.type === (isShapeActive ? activeTool : lastShapeTool))
      ?.icon ?? Square;

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      {/* Top Bar */}
      <header className="z-30 flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-3">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onCloseToHome}
            title="Back to start"
            className="flex shrink-0 items-center gap-2 rounded-[6px] px-1.5 py-1 text-[14px] font-semibold tracking-tight text-[var(--text)] hover:bg-[var(--surface-hover)]"
          >
            <span
              aria-hidden="true"
              className="flex h-5 w-5 items-center justify-center rounded-[5px] bg-[var(--accent)] text-[11px] font-semibold text-white"
            >
              F
            </span>
            <span>Folio</span>
          </button>

          <span className="h-4 w-[1px] shrink-0 bg-[var(--border)]" />

          {editingName ? (
            <input
              autoFocus
              type="text"
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              onBlur={() => setEditingName(false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') setEditingName(false);
              }}
              className="h-7 w-40 rounded-[6px] border border-[var(--accent)] bg-[var(--surface-subtle)] px-2 text-[13px] font-medium outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditingName(true)}
              className="max-w-[180px] truncate rounded-[6px] px-2 py-1 text-[13px] font-medium hover:bg-[var(--surface-hover)]"
            >
              {fileName || 'Untitled image'}
            </button>
          )}

          <span className="hidden text-[11px] text-[var(--text-subtle)] tabular-nums sm:inline">
            {transform.targetWidth} × {transform.targetHeight}
          </span>

          <Tooltip label="Open PDF or image" side="bottom">
            <button
              type="button"
              onClick={onOpenNewFile}
              aria-label="Open file"
              className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
            >
              <FolderOpen size={15} strokeWidth={1.6} />
            </button>
          </Tooltip>
        </div>

        {/* Center controls */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-0.5">
            <Tooltip label="Undo" shortcut="Ctrl+Z" side="bottom">
              <button
                type="button"
                disabled={!canUndo}
                onClick={undo}
                aria-label="Undo"
                className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)] disabled:pointer-events-none disabled:opacity-35"
              >
                <Undo2 size={15} strokeWidth={1.6} />
              </button>
            </Tooltip>
            <Tooltip label="Redo" shortcut="Ctrl+Shift+Z" side="bottom">
              <button
                type="button"
                disabled={!canRedo}
                onClick={redo}
                aria-label="Redo"
                className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)] disabled:pointer-events-none disabled:opacity-35"
              >
                <Redo2 size={15} strokeWidth={1.6} />
              </button>
            </Tooltip>
          </div>

          <span className="h-4 w-[1px] shrink-0 bg-[var(--border)]" />

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => setZoom(zoom / 1.15, 'custom')}
              aria-label="Zoom out"
              className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
            >
              <Minus size={14} strokeWidth={1.6} />
            </button>
            <button
              type="button"
              onClick={() => setZoomMode('fit')}
              title="Fit to screen"
              className="flex h-7 min-w-[54px] items-center justify-center rounded-[6px] px-1.5 text-[12px] font-medium tabular-nums hover:bg-[var(--surface-hover)]"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom(zoom * 1.15, 'custom')}
              aria-label="Zoom in"
              className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
            >
              <Plus size={14} strokeWidth={1.6} />
            </button>
          </div>

          <span className="hidden h-4 w-[1px] shrink-0 bg-[var(--border)] md:block" />

          {/* Hold to compare original */}
          <button
            type="button"
            onPointerDown={() => setCompareOriginal(true)}
            onPointerUp={() => setCompareOriginal(false)}
            onPointerLeave={() => setCompareOriginal(false)}
            title="Hold to view original"
            className={`hidden h-7 items-center gap-1.5 rounded-[6px] border px-2 text-[12px] font-medium transition-colors md:flex ${
              compareOriginal
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            <Eye size={13} strokeWidth={1.6} />
            <span>Original</span>
          </button>

          {/* EXIF privacy indicator */}
          {exif?.hasMetadata && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowExifPopover((v) => !v)}
                className="flex h-7 items-center gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                <ShieldAlert
                  size={13}
                  strokeWidth={1.7}
                  className={exif.hasGps ? 'text-[var(--danger)]' : 'text-[var(--accent)]'}
                />
                <span>{exif.hasGps ? 'GPS EXIF' : 'EXIF'}</span>
              </button>
              {showExifPopover && (
                <div
                  className="absolute right-0 top-full z-50 mt-1.5 w-64 rounded-[10px] border border-[var(--border)] bg-[var(--surface-elevated)] p-3 text-[12px]"
                  style={{ boxShadow: 'var(--shadow-popover)' }}
                >
                  <p className="font-medium text-[var(--text)]">
                    Embedded metadata detected
                  </p>
                  <div className="mt-2 space-y-1 text-[11px] text-[var(--text-muted)]">
                    {exif.cameraMake && (
                      <div>
                        Camera: {exif.cameraMake} {exif.cameraModel ?? ''}
                      </div>
                    )}
                    {exif.dateTime && <div>Captured: {exif.dateTime}</div>}
                    {exif.hasGps && (
                      <div className="font-medium text-[var(--danger)]">
                        GPS: {exif.gpsLat}, {exif.gpsLng}
                      </div>
                    )}
                    {exif.software && <div>Software: {exif.software}</div>}
                    {exif.extraTags.slice(0, 4).map((t) => (
                      <div key={t.label} className="truncate">
                        {t.label}: {t.value}
                      </div>
                    ))}
                  </div>
                  <p className="mt-2.5 border-t border-[var(--border)] pt-2 text-[11px] text-[var(--text-subtle)]">
                    Exporting from Folio automatically strips all EXIF and GPS metadata.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right actions */}
        <div className="flex shrink-0 items-center gap-1.5">
          <div className="hidden items-center gap-1 lg:flex">
            <button
              type="button"
              onClick={() => onOpenWorkspace('batch')}
              className="h-7 rounded-[6px] px-2 text-[12px] font-medium text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
            >
              Batch
            </button>
            <button
              type="button"
              onClick={() => onOpenWorkspace('compare')}
              className="h-7 rounded-[6px] px-2 text-[12px] font-medium text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
            >
              Compare
            </button>
            <button
              type="button"
              onClick={() => onOpenWorkspace('stitch')}
              className="h-7 rounded-[6px] px-2 text-[12px] font-medium text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
            >
              Stitch
            </button>
          </div>

          <Tooltip label="Settings" side="bottom">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Open settings"
              className="flex h-8 w-8 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
            >
              <Settings size={16} strokeWidth={1.6} />
            </button>
          </Tooltip>

          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-[6px] bg-[var(--accent)] px-3 text-[13px] font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
          >
            <Download size={14} strokeWidth={1.7} />
            <span>Export</span>
          </button>
        </div>
      </header>

      {/* Main workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left tool rail */}
        <aside
          aria-label="Image editing tools"
          className="z-20 flex w-12 shrink-0 flex-col items-center gap-1 border-r border-[var(--border)] bg-[var(--surface)] py-2"
        >
          <ImgRailBtn
            label="Select"
            shortcut="V"
            active={activeTool === 'select'}
            onClick={() => setActiveTool('select')}
          >
            <MousePointer2 size={17} strokeWidth={1.6} />
          </ImgRailBtn>

          <div className="my-1 h-[1px] w-6 bg-[var(--border)]" />

          <ImgRailBtn
            label="Crop"
            shortcut="C"
            active={activeTool === 'crop'}
            onClick={() => setActiveTool('crop')}
          >
            <Crop size={17} strokeWidth={1.6} />
          </ImgRailBtn>

          <ImgRailBtn
            label="Adjust & filters"
            shortcut="E"
            active={activeTool === 'adjust'}
            onClick={() => setActiveTool('adjust')}
          >
            <SlidersHorizontal size={17} strokeWidth={1.6} />
          </ImgRailBtn>

          <ImgRailBtn
            label="Resize & rotate"
            shortcut="M"
            active={activeTool === 'transform'}
            onClick={() => setActiveTool('transform')}
          >
            <Maximize2 size={17} strokeWidth={1.6} />
          </ImgRailBtn>

          <div className="my-1 h-[1px] w-6 bg-[var(--border)]" />

          <ImgRailBtn
            label="Text"
            shortcut="T"
            active={activeTool === 'text'}
            onClick={() => setActiveTool('text')}
          >
            <Type size={17} strokeWidth={1.6} />
          </ImgRailBtn>

          <ImgRailBtn
            label="Pen"
            shortcut="P"
            active={activeTool === 'pen'}
            onClick={() => setActiveTool('pen')}
          >
            <PenTool size={17} strokeWidth={1.6} />
          </ImgRailBtn>

          <ImgRailBtn
            label="Highlighter"
            shortcut="H"
            active={activeTool === 'highlighter'}
            onClick={() => setActiveTool('highlighter')}
          >
            <Highlighter size={17} strokeWidth={1.6} />
          </ImgRailBtn>

          <ImgRailBtn
            label="Shapes"
            shortcut="R / O / L / A"
            active={isShapeActive}
            onClick={() => setActiveTool(lastShapeTool)}
          >
            <ActiveShapeIcon size={17} strokeWidth={1.6} />
          </ImgRailBtn>

          <div className="my-1 h-[1px] w-6 bg-[var(--border)]" />

          <ImgRailBtn
            label="Blur / Pixelate / Redact"
            shortcut="X"
            active={activeTool === 'privacy'}
            onClick={() => setActiveTool('privacy')}
          >
            <EyeOff size={17} strokeWidth={1.6} />
          </ImgRailBtn>

          <ImgRailBtn
            label="Signature"
            active={activeTool === 'signature'}
            onClick={() => {
              setActiveTool('signature');
              if (savedSignatures.length === 0) setSignatureModalOpen(true);
            }}
          >
            <PenLine size={17} strokeWidth={1.6} />
          </ImgRailBtn>

          <ImgRailBtn
            label="Stamp QR code"
            active={activeTool === 'qr'}
            onClick={onOpenQrStudio}
          >
            <QrCode size={17} strokeWidth={1.6} />
          </ImgRailBtn>
        </aside>

        {/* Center canvas */}
        <ImageCanvas />

        {/* Right contextual properties panel */}
        {(selectedObj || activeTool !== 'select') && (
          <aside className="flex w-[264px] shrink-0 flex-col overflow-y-auto border-l border-[var(--border)] bg-[var(--surface)]">
            {selectedObj ? (
              <div className="flex flex-col">
                <div className="flex h-10 items-center justify-between border-b border-[var(--border)] px-3">
                  <span className="text-[12px] font-medium capitalize text-[var(--text)]">
                    {selectedObj.type === 'privacy'
                      ? `Privacy (${selectedObj.mode})`
                      : selectedObj.type}
                  </span>
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={duplicateSelected}
                      aria-label="Duplicate"
                      className="flex h-6 w-6 items-center justify-center rounded-[5px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
                    >
                      <Copy size={13} strokeWidth={1.6} />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteObject(selectedObj.id)}
                      aria-label="Delete"
                      className="flex h-6 w-6 items-center justify-center rounded-[5px] text-[var(--text-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    >
                      <Trash2 size={13} strokeWidth={1.6} />
                    </button>
                  </div>
                </div>

                <div className="space-y-4 p-3">
                  {selectedObj.type === 'privacy' && (
                    <>
                      <div className="grid grid-cols-3 gap-1">
                        {(['pixelate', 'blur', 'solid'] as PrivacyMode[]).map(
                          (m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() =>
                                updateObject(selectedObj.id, { mode: m }, true)
                              }
                              className={`h-7 rounded-[6px] border text-[11px] font-medium capitalize ${
                                selectedObj.mode === m
                                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                  : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                              }`}
                            >
                              {m}
                            </button>
                          )
                        )}
                      </div>
                      {selectedObj.mode !== 'solid' ? (
                        <SliderRow
                          label="Strength"
                          value={selectedObj.intensity}
                          min={4}
                          max={32}
                          step={1}
                          suffix="px"
                          onChange={(v) =>
                            updateObject(selectedObj.id, { intensity: v })
                          }
                        />
                      ) : (
                        <ColorPicker
                          label="Fill color"
                          value={selectedObj.fillColor}
                          onChange={(fillColor) =>
                            updateObject(selectedObj.id, { fillColor }, true)
                          }
                        />
                      )}
                    </>
                  )}

                  {selectedObj.type === 'text' && (
                    <>
                      <div className="grid grid-cols-[1fr_68px] gap-1.5">
                        <select
                          value={selectedObj.fontFamily}
                          onChange={(e) =>
                            updateObject(
                              selectedObj.id,
                              { fontFamily: e.target.value as TextFontFamily },
                              true
                            )
                          }
                          className="h-8 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2 text-[12px]"
                        >
                          <option value="Helvetica">Helvetica</option>
                          <option value="Times">Times</option>
                          <option value="Courier">Courier</option>
                        </select>
                        <input
                          type="number"
                          min={10}
                          max={160}
                          value={Math.round(selectedObj.fontSize)}
                          onChange={(e) =>
                            updateObject(
                              selectedObj.id,
                              { fontSize: Math.max(10, Number(e.target.value) || 24) },
                              true
                            )
                          }
                          className="h-8 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2 text-[12px] tabular-nums"
                        />
                      </div>

                      <div className="flex items-center justify-between">
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              updateObject(
                                selectedObj.id,
                                { bold: !selectedObj.bold },
                                true
                              )
                            }
                            className={`flex h-7 w-7 items-center justify-center rounded-[6px] border ${
                              selectedObj.bold
                                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'border-[var(--border)] text-[var(--text-muted)]'
                            }`}
                          >
                            <Bold size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateObject(
                                selectedObj.id,
                                { italic: !selectedObj.italic },
                                true
                              )
                            }
                            className={`flex h-7 w-7 items-center justify-center rounded-[6px] border ${
                              selectedObj.italic
                                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'border-[var(--border)] text-[var(--text-muted)]'
                            }`}
                          >
                            <Italic size={13} />
                          </button>
                        </div>

                        <div className="flex gap-0.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-0.5">
                          {(
                            [
                              { val: 'left', Icon: AlignLeft },
                              { val: 'center', Icon: AlignCenter },
                              { val: 'right', Icon: AlignRight },
                            ] as Array<{ val: TextAlign; Icon: typeof AlignLeft }>
                          ).map(({ val, Icon }) => (
                            <button
                              key={val}
                              type="button"
                              onClick={() =>
                                updateObject(selectedObj.id, { align: val }, true)
                              }
                              className={`flex h-6 w-6 items-center justify-center rounded-[4px] ${
                                selectedObj.align === val
                                  ? 'bg-[var(--surface)] text-[var(--accent)]'
                                  : 'text-[var(--text-muted)]'
                              }`}
                            >
                              <Icon size={13} />
                            </button>
                          ))}
                        </div>
                      </div>

                      <ColorPicker
                        label="Color"
                        value={selectedObj.color}
                        onChange={(color) =>
                          updateObject(selectedObj.id, { color }, true)
                        }
                      />
                    </>
                  )}

                  {(selectedObj.type === 'pen' ||
                    selectedObj.type === 'highlighter') && (
                    <>
                      <ColorPicker
                        label="Color"
                        value={selectedObj.color}
                        onChange={(color) =>
                          updateObject(selectedObj.id, { color }, true)
                        }
                      />
                      <SliderRow
                        label="Stroke width"
                        value={Math.round(selectedObj.strokeWidth)}
                        min={selectedObj.type === 'pen' ? 1 : 10}
                        max={selectedObj.type === 'pen' ? 24 : 56}
                        step={1}
                        suffix="px"
                        onChange={(strokeWidth) =>
                          updateObject(selectedObj.id, { strokeWidth })
                        }
                      />
                    </>
                  )}

                  {isShapeAnnotation(selectedObj) && (
                    <>
                      <ColorPicker
                        label="Stroke"
                        value={selectedObj.strokeColor}
                        allowTransparent
                        onChange={(strokeColor) =>
                          updateObject(selectedObj.id, { strokeColor }, true)
                        }
                      />
                      <ColorPicker
                        label="Fill"
                        value={selectedObj.fillColor}
                        allowTransparent
                        onChange={(fillColor) =>
                          updateObject(selectedObj.id, { fillColor }, true)
                        }
                      />
                      <SliderRow
                        label="Stroke width"
                        value={Number(selectedObj.strokeWidth.toFixed(1))}
                        min={0}
                        max={16}
                        step={0.5}
                        suffix="px"
                        onChange={(strokeWidth) =>
                          updateObject(selectedObj.id, { strokeWidth })
                        }
                      />
                      <StrokeStyleRow
                        value={selectedObj.strokeStyle ?? 'solid'}
                        onChange={(strokeStyle) =>
                          updateObject(selectedObj.id, { strokeStyle }, true)
                        }
                      />
                    </>
                  )}

                  {(selectedObj.type === 'line' ||
                    selectedObj.type === 'arrow') && (
                    <>
                      <ColorPicker
                        label="Stroke"
                        value={selectedObj.strokeColor}
                        onChange={(strokeColor) =>
                          updateObject(selectedObj.id, { strokeColor }, true)
                        }
                      />
                      <SliderRow
                        label="Stroke width"
                        value={Number(selectedObj.strokeWidth.toFixed(1))}
                        min={1}
                        max={16}
                        step={0.5}
                        suffix="px"
                        onChange={(strokeWidth) =>
                          updateObject(selectedObj.id, { strokeWidth })
                        }
                      />
                      <StrokeStyleRow
                        value={selectedObj.strokeStyle ?? 'solid'}
                        onChange={(strokeStyle) =>
                          updateObject(selectedObj.id, { strokeStyle }, true)
                        }
                      />
                    </>
                  )}

                  {selectedObj.type === 'signature' && (
                    <ColorPicker
                      label="Signature ink"
                      value={selectedObj.inkColor || '#141416'}
                      presets={SIGNATURE_INK_PRESETS}
                      onChange={(inkColor) => {
                        void recolorSignatureDataUrl(
                          selectedObj.dataUrl,
                          inkColor
                        ).then((recolored) => {
                          updateObject(
                            selectedObj.id,
                            { dataUrl: recolored, inkColor },
                            true
                          );
                        });
                      }}
                    />
                  )}

                  {selectedObj.type !== 'privacy' && (
                    <SliderRow
                      label="Opacity"
                      value={Math.round(selectedObj.opacity * 100)}
                      min={10}
                      max={100}
                      step={5}
                      suffix="%"
                      onChange={(pct) =>
                        updateObject(selectedObj.id, { opacity: pct / 100 })
                      }
                    />
                  )}
                </div>
              </div>
            ) : activeTool === 'crop' ? (
              <div className="space-y-4 p-3">
                <div className="flex items-center justify-between border-b border-[var(--border)] pb-2.5">
                  <span className="text-[12px] font-medium">Crop image</span>
                  <button
                    type="button"
                    onClick={resetCrop}
                    className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                  >
                    Reset
                  </button>
                </div>

                <div className="space-y-1.5">
                  <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                    Aspect ratio
                  </span>
                  <div className="grid grid-cols-3 gap-1">
                    {CROP_RATIOS.map((r) => (
                      <button
                        key={r.label}
                        type="button"
                        onClick={() => handleApplyCropAspect(r.value)}
                        className={`h-7 rounded-[6px] border text-[11px] font-medium ${
                          cropAspect === r.value
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex gap-1.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setActiveTool('select')}
                    className="h-8 flex-1 rounded-[6px] border border-[var(--border)] text-[12px] font-medium hover:bg-[var(--surface-hover)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={commitCrop}
                    className="flex h-8 flex-1 items-center justify-center gap-1 rounded-[6px] bg-[var(--accent)] text-[12px] font-medium text-white hover:bg-[var(--accent-hover)]"
                  >
                    <Check size={14} />
                    <span>Apply crop</span>
                  </button>
                </div>
              </div>
            ) : activeTool === 'adjust' ? (
              <div className="space-y-4 p-3">
                <div className="flex items-center justify-between border-b border-[var(--border)] pb-2.5">
                  <span className="text-[12px] font-medium">
                    Adjust & filters
                  </span>
                  <button
                    type="button"
                    onClick={resetAdjustments}
                    className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                  >
                    Reset
                  </button>
                </div>

                {/* Presets */}
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-medium text-[var(--text-subtle)]">
                    Presets
                  </span>
                  <div className="grid grid-cols-2 gap-1">
                    {IMAGE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyPreset(preset.id)}
                        className={`h-7 rounded-[6px] border px-2 text-left text-[11px] font-medium transition-colors ${
                          adjustments.presetId === preset.id
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-3 border-t border-[var(--border)] pt-3">
                  <SliderRow
                    label="Brightness"
                    value={adjustments.brightness}
                    min={-100}
                    max={100}
                    step={1}
                    suffix=""
                    onChange={(brightness) => updateAdjustments({ brightness })}
                  />
                  <SliderRow
                    label="Contrast"
                    value={adjustments.contrast}
                    min={-100}
                    max={100}
                    step={1}
                    suffix=""
                    onChange={(contrast) => updateAdjustments({ contrast })}
                  />
                  <SliderRow
                    label="Exposure"
                    value={adjustments.exposure}
                    min={-100}
                    max={100}
                    step={1}
                    suffix=""
                    onChange={(exposure) => updateAdjustments({ exposure })}
                  />
                  <SliderRow
                    label="Saturation"
                    value={adjustments.saturation}
                    min={-100}
                    max={100}
                    step={1}
                    suffix=""
                    onChange={(saturation) => updateAdjustments({ saturation })}
                  />
                  <SliderRow
                    label="Warmth"
                    value={adjustments.warmth}
                    min={-100}
                    max={100}
                    step={1}
                    suffix=""
                    onChange={(warmth) => updateAdjustments({ warmth })}
                  />
                  <SliderRow
                    label="Grayscale"
                    value={adjustments.grayscale}
                    min={0}
                    max={100}
                    step={1}
                    suffix="%"
                    onChange={(grayscale) => updateAdjustments({ grayscale })}
                  />
                  <SliderRow
                    label="Sepia"
                    value={adjustments.sepia}
                    min={0}
                    max={100}
                    step={1}
                    suffix="%"
                    onChange={(sepia) => updateAdjustments({ sepia })}
                  />
                  <SliderRow
                    label="Blur"
                    value={adjustments.blur}
                    min={0}
                    max={20}
                    step={0.5}
                    suffix="px"
                    onChange={(blur) => updateAdjustments({ blur })}
                  />
                  <SliderRow
                    label="Vignette"
                    value={adjustments.vignette}
                    min={0}
                    max={100}
                    step={1}
                    suffix="%"
                    onChange={(vignette) => updateAdjustments({ vignette })}
                  />
                  <label className="flex cursor-pointer items-center justify-between pt-1 text-[12px] text-[var(--text-muted)]">
                    <span>Invert colors</span>
                    <input
                      type="checkbox"
                      checked={adjustments.invert}
                      onChange={(e) =>
                        updateAdjustments({ invert: e.target.checked }, true)
                      }
                      className="h-3.5 w-3.5 accent-[#2F6BFF]"
                    />
                  </label>
                </div>
              </div>
            ) : activeTool === 'transform' ? (
              <div className="space-y-4 p-3">
                <div className="border-b border-[var(--border)] pb-2.5 text-[12px] font-medium">
                  Resize & transform
                </div>

                {/* Rotate & Flip */}
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-medium text-[var(--text-subtle)]">
                    Rotate & flip
                  </span>
                  <div className="grid grid-cols-4 gap-1">
                    <button
                      type="button"
                      title="Rotate 90° CCW"
                      onClick={() => rotate90('ccw')}
                      className="flex h-8 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)] hover:text-[var(--text)]"
                    >
                      <RotateCcw size={15} strokeWidth={1.6} />
                    </button>
                    <button
                      type="button"
                      title="Rotate 90° CW"
                      onClick={() => rotate90('cw')}
                      className="flex h-8 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)] hover:text-[var(--text)]"
                    >
                      <RotateCw size={15} strokeWidth={1.6} />
                    </button>
                    <button
                      type="button"
                      title="Flip horizontal"
                      onClick={() => flip('h')}
                      className={`flex h-8 items-center justify-center rounded-[6px] border ${
                        transform.flipH
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      <FlipHorizontal2 size={15} strokeWidth={1.6} />
                    </button>
                    <button
                      type="button"
                      title="Flip vertical"
                      onClick={() => flip('v')}
                      className={`flex h-8 items-center justify-center rounded-[6px] border ${
                        transform.flipV
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      <FlipVertical2 size={15} strokeWidth={1.6} />
                    </button>
                  </div>
                </div>

                {/* Straighten */}
                <SliderRow
                  label="Straighten"
                  value={transform.straightenDeg}
                  min={-45}
                  max={45}
                  step={0.5}
                  suffix="°"
                  onChange={(deg) => setStraighten(deg)}
                />

                {/* Resize */}
                <div className="space-y-2 border-t border-[var(--border)] pt-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-medium text-[var(--text-muted)]">
                      Dimensions (px)
                    </span>
                    <button
                      type="button"
                      onClick={() => setLockAspect((v) => !v)}
                      title={
                        lockAspect ? 'Aspect ratio locked' : 'Aspect ratio unlocked'
                      }
                      className={`flex h-6 w-6 items-center justify-center rounded-[5px] ${
                        lockAspect
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'text-[var(--text-muted)] hover:bg-[var(--surface-hover)]'
                      }`}
                    >
                      {lockAspect ? <Link2 size={13} /> : <Link2Off size={13} />}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="space-y-1 text-[11px] text-[var(--text-subtle)]">
                      <span>Width</span>
                      <input
                        type="number"
                        min={16}
                        max={8000}
                        value={widthField}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setResizeWInput(raw);
                          const num = parseInt(raw, 10);
                          if (lockAspect && Number.isFinite(num) && num > 0) {
                            const ratio =
                              transform.targetHeight /
                              Math.max(1, transform.targetWidth);
                            setResizeHInput(String(Math.max(16, Math.round(num * ratio))));
                          }
                        }}
                        className="h-8 w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2 text-[12px] text-[var(--text)] tabular-nums outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                    <label className="space-y-1 text-[11px] text-[var(--text-subtle)]">
                      <span>Height</span>
                      <input
                        type="number"
                        min={16}
                        max={8000}
                        value={heightField}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setResizeHInput(raw);
                          const num = parseInt(raw, 10);
                          if (lockAspect && Number.isFinite(num) && num > 0) {
                            const ratio =
                              transform.targetWidth /
                              Math.max(1, transform.targetHeight);
                            setResizeWInput(String(Math.max(16, Math.round(num * ratio))));
                          }
                        }}
                        className="h-8 w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2 text-[12px] text-[var(--text)] tabular-nums outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-3 gap-1">
                    {[0.25, 0.5, 0.75].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() =>
                          resizeTarget(
                            Math.round(transform.targetWidth * pct),
                            Math.round(transform.targetHeight * pct)
                          )
                        }
                        className="h-7 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                      >
                        {Math.round(pct * 100)}%
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={applyResizeInputs}
                    className="h-8 w-full rounded-[6px] bg-[var(--accent)] text-[12px] font-medium text-white hover:bg-[var(--accent-hover)]"
                  >
                    Apply resize
                  </button>
                </div>
              </div>
            ) : activeTool === 'privacy' ? (
              <div className="space-y-4 p-3">
                <div className="border-b border-[var(--border)] pb-2.5 text-[12px] font-medium">
                  Blur / Pixelate / Redact
                </div>
                <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                  Drag over sensitive details (faces, keys, emails, IDs). Permanently baked into exported pixels.
                </p>
                <div className="grid grid-cols-3 gap-1">
                  {(['pixelate', 'blur', 'solid'] as PrivacyMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => updateToolDefaults('privacy', { mode: m })}
                      className={`h-7 rounded-[6px] border text-[11px] font-medium capitalize ${
                        toolDefaults.privacy.mode === m
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                {toolDefaults.privacy.mode !== 'solid' ? (
                  <SliderRow
                    label="Strength"
                    value={toolDefaults.privacy.intensity}
                    min={4}
                    max={32}
                    step={1}
                    suffix="px"
                    onChange={(intensity) =>
                      updateToolDefaults('privacy', { intensity })
                    }
                  />
                ) : (
                  <ColorPicker
                    label="Fill color"
                    value={toolDefaults.privacy.fillColor}
                    onChange={(fillColor) =>
                      updateToolDefaults('privacy', { fillColor })
                    }
                  />
                )}
              </div>
            ) : activeTool === 'signature' ? (
              <div className="space-y-3 p-3">
                <div className="border-b border-[var(--border)] pb-2.5 text-[12px] font-medium">
                  Signatures
                </div>
                <button
                  type="button"
                  onClick={() => setSignatureModalOpen(true)}
                  className="flex h-8 w-full items-center justify-center gap-1.5 rounded-[6px] bg-[var(--accent)] text-[12px] font-medium text-white hover:bg-[var(--accent-hover)]"
                >
                  <Plus size={14} />
                  <span>Create signature</span>
                </button>
                {savedSignatures.map((sig) => (
                  <button
                    key={sig.id}
                    type="button"
                    onClick={() =>
                      setPendingStamp({
                        dataUrl: sig.dataUrl,
                        label: sig.name,
                        naturalWidth: sig.width,
                        naturalHeight: sig.height,
                        kind: 'signature',
                        inkColor: sig.inkColor,
                      })
                    }
                    className="flex w-full items-center justify-center rounded-[6px] border border-[var(--border)] bg-white p-2.5 hover:border-[var(--accent)]"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={sig.dataUrl}
                      alt={sig.name}
                      className="max-h-12 max-w-full object-contain"
                    />
                  </button>
                ))}
              </div>
            ) : (
              <div className="space-y-4 p-3">
                <div className="border-b border-[var(--border)] pb-2.5 text-[12px] font-medium capitalize">
                  {isShapeActive ? 'Shapes' : `${activeTool} tool`}
                </div>
                {isShapeActive && (
                  <div className="grid grid-cols-4 gap-1">
                    {SHAPE_OPTIONS.map(({ type, label, icon: Icon }) => (
                      <button
                        key={type}
                        type="button"
                        title={label}
                        onClick={() => setActiveTool(type)}
                        className={`flex h-8 items-center justify-center rounded-[6px] border ${
                          activeTool === type
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                        }`}
                      >
                        <Icon size={15} strokeWidth={1.6} />
                      </button>
                    ))}
                  </div>
                )}

                {activeTool === 'text' && (
                  <>
                    <ColorPicker
                      label="Text color"
                      value={toolDefaults.text.color}
                      onChange={(color) => updateToolDefaults('text', { color })}
                    />
                    <SliderRow
                      label="Font size"
                      value={toolDefaults.text.fontSize}
                      min={12}
                      max={96}
                      step={2}
                      suffix="px"
                      onChange={(fontSize) =>
                        updateToolDefaults('text', { fontSize })
                      }
                    />
                  </>
                )}

                {(activeTool === 'pen' || activeTool === 'highlighter') && (
                  <>
                    <ColorPicker
                      label="Color"
                      value={
                        activeTool === 'pen'
                          ? toolDefaults.pen.color
                          : toolDefaults.highlighter.color
                      }
                      onChange={(color) =>
                        updateToolDefaults(activeTool, { color })
                      }
                    />
                    <SliderRow
                      label="Stroke width"
                      value={
                        activeTool === 'pen'
                          ? toolDefaults.pen.strokeWidth
                          : toolDefaults.highlighter.strokeWidth
                      }
                      min={activeTool === 'pen' ? 1 : 10}
                      max={activeTool === 'pen' ? 24 : 56}
                      step={1}
                      suffix="px"
                      onChange={(strokeWidth) =>
                        updateToolDefaults(activeTool, { strokeWidth })
                      }
                    />
                  </>
                )}

                {isShapeActive && (
                  <>
                    <ColorPicker
                      label="Stroke"
                      value={toolDefaults.shape.strokeColor}
                      onChange={(strokeColor) =>
                        updateToolDefaults('shape', { strokeColor })
                      }
                    />
                    {isBoxShapeType(activeTool) && (
                      <ColorPicker
                        label="Fill"
                        value={toolDefaults.shape.fillColor}
                        allowTransparent
                        onChange={(fillColor) =>
                          updateToolDefaults('shape', { fillColor })
                        }
                      />
                    )}
                    <SliderRow
                      label="Stroke width"
                      value={toolDefaults.shape.strokeWidth}
                      min={1}
                      max={16}
                      step={0.5}
                      suffix="px"
                      onChange={(strokeWidth) =>
                        updateToolDefaults('shape', { strokeWidth })
                      }
                    />
                    <StrokeStyleRow
                      value={toolDefaults.shape.strokeStyle}
                      onChange={(strokeStyle) =>
                        updateToolDefaults('shape', { strokeStyle })
                      }
                    />
                  </>
                )}
              </div>
            )}
          </aside>
        )}
      </div>

      <ImageExportDialog />
    </div>
  );
}

function ImgRailBtn({
  label,
  shortcut,
  active,
  onClick,
  children,
}: {
  label: string;
  shortcut?: string;
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip label={label} shortcut={shortcut} side="right">
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        onClick={onClick}
        className={`flex h-8 w-8 items-center justify-center rounded-[6px] transition-colors ${
          active
            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
            : 'text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]'
        }`}
      >
        {children}
      </button>
    </Tooltip>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  suffix,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix: string;
  onChange: (val: number) => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[12px]">
        <span className="font-medium text-[var(--text-muted)]">{label}</span>
        <span className="font-mono text-[11px] text-[var(--text-subtle)] tabular-nums">
          {value}
          {suffix}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[var(--border)] accent-[#2F6BFF]"
      />
    </div>
  );
}

function StrokeStyleRow({
  value,
  onChange,
}: {
  value: StrokeStyle;
  onChange: (style: StrokeStyle) => void;
}) {
  return (
    <div className="space-y-1.5">
      <span className="block text-[12px] font-medium text-[var(--text-muted)]">
        Stroke style
      </span>
      <div className="grid grid-cols-2 gap-1">
        {(
          [
            { id: 'solid', label: 'Solid' },
            { id: 'dashed', label: 'Dashed' },
          ] as Array<{ id: StrokeStyle; label: string }>
        ).map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`h-7 rounded-[6px] border text-[11px] font-medium transition-colors ${
              value === opt.id
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}
