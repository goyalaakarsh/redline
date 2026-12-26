'use client';

import type { DragEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Bold,
  Circle,
  Copy,
  Diamond,
  ImagePlus,
  Italic,
  Minus,
  Plus,
  RectangleHorizontal,
  Square,
  Star,
  Trash2,
  Triangle,
} from 'lucide-react';
import type {
  Annotation,
  SavedSignature,
  ShapeToolType,
  StrokeStyle,
  TextAlign,
  TextFontFamily,
} from '@/store/types';
import { useEditorStore } from '@/store/editorStore';
import { isBoxShapeType, isShapeAnnotation, isShapeToolType } from '@/lib/shapes';
import { recolorSignatureDataUrl } from '@/lib/signatures';
import { ColorPicker } from '@/components/ui/ColorPicker';

const REDACT_COLORS = [
  { hex: '#000000', name: 'Black' },
  { hex: '#18181B', name: 'Charcoal' },
  { hex: '#FFFFFF', name: 'White' },
];

const HIGHLIGHTER_COLORS = [
  { hex: '#FACC15', name: 'Yellow' },
  { hex: '#4ADE80', name: 'Green' },
  { hex: '#60A5FA', name: 'Blue' },
  { hex: '#F472B6', name: 'Pink' },
  { hex: '#FB923C', name: 'Orange' },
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

interface PropertiesPanelProps {
  onTriggerImageUpload: () => void;
}

export function PropertiesPanel({
  onTriggerImageUpload,
}: PropertiesPanelProps) {
  const activeTool = useEditorStore((s) => s.activeTool);
  const selectedAnnotationId = useEditorStore((s) => s.selectedAnnotationId);
  const annotations = useEditorStore((s) => s.annotations);
  const formFields = useEditorStore((s) => s.formFields);
  const toolDefaults = useEditorStore((s) => s.toolDefaults);
  const savedSignatures = useEditorStore((s) => s.savedSignatures);
  const pendingImage = useEditorStore((s) => s.pendingImage);
  const pendingSignature = useEditorStore((s) => s.pendingSignature);

  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const updateToolDefaults = useEditorStore((s) => s.updateToolDefaults);
  const updateAnnotation = useEditorStore((s) => s.updateAnnotation);
  const deleteAnnotation = useEditorStore((s) => s.deleteAnnotation);
  const duplicateSelected = useEditorStore((s) => s.duplicateSelected);
  const bringForward = useEditorStore((s) => s.bringForward);
  const sendBackward = useEditorStore((s) => s.sendBackward);
  const setSignatureModalOpen = useEditorStore((s) => s.setSignatureModalOpen);
  const setPendingSignature = useEditorStore((s) => s.setPendingSignature);
  const removeSavedSignature = useEditorStore((s) => s.removeSavedSignature);

  const selectedAnn = selectedAnnotationId
    ? annotations.find((a) => a.id === selectedAnnotationId) ?? null
    : null;

  const isToolContextual =
    activeTool === 'text' ||
    activeTool === 'pen' ||
    activeTool === 'highlighter' ||
    isShapeToolType(activeTool) ||
    activeTool === 'image' ||
    activeTool === 'signature' ||
    activeTool === 'redact' ||
    activeTool === 'form';

  const shouldShow = Boolean(selectedAnn) || isToolContextual;

  const handleStartDragSignature = (
    e: DragEvent<HTMLDivElement>,
    sig: SavedSignature
  ) => {
    e.dataTransfer.setData(
      'application/x-folio-signature',
      JSON.stringify(sig)
    );
    e.dataTransfer.effectAllowed = 'copy';
  };

  return (
    <AnimatePresence initial={false}>
      {shouldShow && (
        <motion.aside
          key="properties-panel"
          initial={{ opacity: 0, x: 12 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 12 }}
          transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
          aria-label="Properties"
          className="flex w-[256px] shrink-0 flex-col border-l border-[var(--border)] bg-[var(--surface)]"
        >
          {selectedAnn ? (
            <SelectedAnnotationInspector
              ann={selectedAnn}
              onChange={(patch) => updateAnnotation(selectedAnn.id, patch, true)}
              onDuplicate={duplicateSelected}
              onDelete={() => deleteAnnotation(selectedAnn.id)}
              onBringForward={() => bringForward(selectedAnn.id)}
              onSendBackward={() => sendBackward(selectedAnn.id)}
            />
          ) : (
            <ToolDefaultsInspector
              activeTool={activeTool}
              toolDefaults={toolDefaults}
              formFieldCount={formFields.length}
              savedSignatures={savedSignatures}
              pendingImage={pendingImage}
              pendingSignatureUrl={pendingSignature?.dataUrl ?? null}
              onSelectShapeTool={(t) => setActiveTool(t)}
              onUpdateDefaults={updateToolDefaults}
              onTriggerImageUpload={onTriggerImageUpload}
              onOpenSignatureModal={() => setSignatureModalOpen(true)}
              onPickSignature={(sig) => {
                setPendingSignature({
                  dataUrl: sig.dataUrl,
                  label: sig.name,
                  inkColor: sig.inkColor,
                  naturalWidth: sig.width,
                  naturalHeight: sig.height,
                });
              }}
              onDragSignature={handleStartDragSignature}
              onRemoveSignature={removeSavedSignature}
            />
          )}
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

function SelectedAnnotationInspector({
  ann,
  onChange,
  onDuplicate,
  onDelete,
  onBringForward,
  onSendBackward,
}: {
  ann: Annotation;
  onChange: (patch: Partial<Annotation>) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onBringForward: () => void;
  onSendBackward: () => void;
}) {
  const titleMap: Record<Annotation['type'], string> = {
    text: 'Text',
    pen: 'Freehand ink',
    highlighter: 'Highlighter',
    rect: 'Rectangle',
    'rounded-rect': 'Rounded rectangle',
    ellipse: 'Ellipse',
    triangle: 'Triangle',
    diamond: 'Diamond',
    star: 'Star',
    line: 'Line',
    arrow: 'Arrow',
    image: 'Image',
    signature: 'Signature',
    redact: 'Redaction',
  };

  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      {/* Header */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-[var(--border)] px-3">
        <span className="text-[12px] font-medium text-[var(--text)]">
          {titleMap[ann.type]}
        </span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            title="Duplicate (Ctrl+D)"
            aria-label="Duplicate object"
            onClick={onDuplicate}
            className="flex h-6 w-6 items-center justify-center rounded-[5px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
          >
            <Copy size={13} strokeWidth={1.6} />
          </button>
          <button
            type="button"
            title="Delete (Del)"
            aria-label="Delete object"
            onClick={onDelete}
            className="flex h-6 w-6 items-center justify-center rounded-[5px] text-[var(--text-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
          >
            <Trash2 size={13} strokeWidth={1.6} />
          </button>
        </div>
      </div>

      {/* Type-specific styling */}
      <div className="space-y-4 border-b border-[var(--border)] p-3">
        {ann.type === 'text' && (
          <>
            <div className="space-y-1.5">
              <label className="block text-[12px] font-medium text-[var(--text-muted)]">
                Font
              </label>
              <div className="grid grid-cols-[1fr_68px] gap-1.5">
                <select
                  aria-label="Font family"
                  value={ann.fontFamily}
                  onChange={(e) =>
                    onChange({ fontFamily: e.target.value as TextFontFamily })
                  }
                  className="h-8 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                >
                  <option value="Helvetica">Helvetica</option>
                  <option value="Times">Times</option>
                  <option value="Courier">Courier</option>
                </select>

                <input
                  type="number"
                  min={8}
                  max={96}
                  aria-label="Font size"
                  value={ann.fontSize}
                  onChange={(e) =>
                    onChange({
                      fontSize: Math.max(8, Math.min(96, Number(e.target.value) || 12)),
                    })
                  }
                  className="h-8 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2 text-[12px] text-[var(--text)] tabular-nums outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <ToggleChip
                  label="Bold"
                  active={ann.bold}
                  onClick={() => onChange({ bold: !ann.bold })}
                >
                  <Bold size={13} strokeWidth={1.8} />
                </ToggleChip>
                <ToggleChip
                  label="Italic"
                  active={ann.italic}
                  onClick={() => onChange({ italic: !ann.italic })}
                >
                  <Italic size={13} strokeWidth={1.8} />
                </ToggleChip>
              </div>

              <div className="flex items-center gap-0.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-0.5">
                {(
                  [
                    { val: 'left', icon: AlignLeft, label: 'Align left' },
                    { val: 'center', icon: AlignCenter, label: 'Align center' },
                    { val: 'right', icon: AlignRight, label: 'Align right' },
                  ] as Array<{ val: TextAlign; icon: typeof AlignLeft; label: string }>
                ).map(({ val, icon: Icon, label }) => (
                  <button
                    key={val}
                    type="button"
                    aria-label={label}
                    aria-pressed={ann.align === val}
                    onClick={() => onChange({ align: val })}
                    className={`flex h-6 w-6 items-center justify-center rounded-[4px] transition-colors ${
                      ann.align === val
                        ? 'bg-[var(--surface)] text-[var(--accent)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Icon size={13} strokeWidth={1.7} />
                  </button>
                ))}
              </div>
            </div>

            <ColorPicker
              label="Text color"
              value={ann.color}
              onChange={(color) => onChange({ color })}
            />
          </>
        )}

        {(ann.type === 'pen' || ann.type === 'highlighter') && (
          <>
            <ColorPicker
              label="Stroke color"
              value={ann.color}
              presets={ann.type === 'highlighter' ? HIGHLIGHTER_COLORS : undefined}
              onChange={(color) => onChange({ color })}
            />
            <RangeControl
              label="Stroke width"
              value={ann.strokeWidth}
              min={ann.type === 'highlighter' ? 8 : 1}
              max={ann.type === 'highlighter' ? 36 : 16}
              step={0.5}
              suffix="pt"
              onChange={(strokeWidth) => onChange({ strokeWidth })}
            />
          </>
        )}

        {isShapeAnnotation(ann) && (
          <>
            <ColorPicker
              label="Stroke"
              value={ann.strokeColor}
              allowTransparent
              onChange={(strokeColor) => onChange({ strokeColor })}
            />
            <ColorPicker
              label="Fill"
              value={ann.fillColor}
              allowTransparent
              onChange={(fillColor) => onChange({ fillColor })}
            />
            <RangeControl
              label="Stroke width"
              value={ann.strokeWidth}
              min={0}
              max={12}
              step={0.5}
              suffix="pt"
              onChange={(strokeWidth) => onChange({ strokeWidth })}
            />
            <StrokeStyleControl
              value={ann.strokeStyle ?? 'solid'}
              onChange={(strokeStyle) => onChange({ strokeStyle })}
            />
          </>
        )}

        {(ann.type === 'line' || ann.type === 'arrow') && (
          <>
            <ColorPicker
              label="Stroke"
              value={ann.strokeColor}
              onChange={(strokeColor) => onChange({ strokeColor })}
            />
            <RangeControl
              label="Stroke width"
              value={ann.strokeWidth}
              min={1}
              max={12}
              step={0.5}
              suffix="pt"
              onChange={(strokeWidth) => onChange({ strokeWidth })}
            />
            <StrokeStyleControl
              value={ann.strokeStyle ?? 'solid'}
              onChange={(strokeStyle) => onChange({ strokeStyle })}
            />
          </>
        )}

        {ann.type === 'signature' && (
          <ColorPicker
            label="Signature ink color"
            value={ann.inkColor || '#141416'}
            onChange={(inkColor) => {
              void recolorSignatureDataUrl(ann.dataUrl, inkColor).then(
                (recoloredUrl) => {
                  onChange({ dataUrl: recoloredUrl, inkColor });
                }
              );
            }}
          />
        )}

        {ann.type === 'redact' && (
          <>
            <ColorPicker
              label="Redaction fill"
              value={ann.fillColor}
              presets={REDACT_COLORS}
              onChange={(fillColor) => onChange({ fillColor })}
            />
            <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
              On export, this page is rasterized so the underlying text and vector content cannot be recovered.
            </p>
          </>
        )}

        {ann.type !== 'redact' && (
          <RangeControl
            label="Opacity"
            value={Math.round(ann.opacity * 100)}
            min={10}
            max={100}
            step={5}
            suffix="%"
            onChange={(pct) => onChange({ opacity: pct / 100 })}
          />
        )}
      </div>

      {/* Geometry & Layer Order */}
      <div className="space-y-3 p-3">
        <span className="block text-[12px] font-medium text-[var(--text-muted)]">
          Position & size
        </span>
        <div className="grid grid-cols-2 gap-2">
          <NumberField
            label="X"
            value={Math.round(ann.x)}
            onChange={(x) => onChange({ x })}
          />
          <NumberField
            label="Y"
            value={Math.round(ann.y)}
            onChange={(y) => onChange({ y })}
          />
          <NumberField
            label="W"
            value={Math.round(ann.width)}
            min={10}
            onChange={(width) => onChange({ width: Math.max(10, width) })}
          />
          <NumberField
            label="H"
            value={Math.round(ann.height)}
            min={10}
            onChange={(height) => onChange({ height: Math.max(10, height) })}
          />
        </div>
        <NumberField
          label="Rotation"
          suffix="°"
          value={Math.round(ann.rotation)}
          onChange={(rotation) =>
            onChange({ rotation: ((rotation % 360) + 360) % 360 })
          }
        />

        <div className="flex items-center gap-1.5 pt-1">
          <button
            type="button"
            onClick={onBringForward}
            className="flex h-7 flex-1 items-center justify-center gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] text-[11px] font-medium text-[var(--text)] hover:bg-[var(--surface-hover)]"
          >
            <ArrowUp size={12} strokeWidth={1.6} />
            <span>Forward</span>
          </button>
          <button
            type="button"
            onClick={onSendBackward}
            className="flex h-7 flex-1 items-center justify-center gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] text-[11px] font-medium text-[var(--text)] hover:bg-[var(--surface-hover)]"
          >
            <ArrowDown size={12} strokeWidth={1.6} />
            <span>Backward</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function ToolDefaultsInspector({
  activeTool,
  toolDefaults,
  formFieldCount,
  savedSignatures,
  pendingImage,
  pendingSignatureUrl,
  onSelectShapeTool,
  onUpdateDefaults,
  onTriggerImageUpload,
  onOpenSignatureModal,
  onPickSignature,
  onDragSignature,
  onRemoveSignature,
}: {
  activeTool: string;
  toolDefaults: ReturnType<typeof useEditorStore.getState>['toolDefaults'];
  formFieldCount: number;
  savedSignatures: SavedSignature[];
  pendingImage: ReturnType<typeof useEditorStore.getState>['pendingImage'];
  pendingSignatureUrl: string | null;
  onSelectShapeTool: (t: ShapeToolType) => void;
  onUpdateDefaults: ReturnType<typeof useEditorStore.getState>['updateToolDefaults'];
  onTriggerImageUpload: () => void;
  onOpenSignatureModal: () => void;
  onPickSignature: (sig: SavedSignature) => void;
  onDragSignature: (e: DragEvent<HTMLDivElement>, sig: SavedSignature) => void;
  onRemoveSignature: (id: string) => void;
}) {
  const isShape = isShapeToolType(activeTool);

  const toolTitle =
    activeTool === 'text'
      ? 'Text tool'
      : activeTool === 'pen'
        ? 'Pen tool'
        : activeTool === 'highlighter'
          ? 'Highlighter'
          : isShape
            ? 'Shapes'
            : activeTool === 'image'
              ? 'Insert image'
              : activeTool === 'signature'
                ? 'Signatures'
                : activeTool === 'redact'
                  ? 'Redact tool'
                  : activeTool === 'form'
                    ? 'Form fill'
                    : 'Tool';

  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-[var(--border)] px-3">
        <span className="text-[12px] font-medium text-[var(--text)]">
          {toolTitle}
        </span>
      </div>

      <div className="space-y-4 p-3">
        {activeTool === 'text' && (
          <>
            <p className="text-[12px] text-[var(--text-muted)]">
              Click anywhere on a page to place a text box.
            </p>
            <div className="space-y-1.5">
              <label className="block text-[12px] font-medium text-[var(--text-muted)]">
                Font
              </label>
              <div className="grid grid-cols-[1fr_68px] gap-1.5">
                <select
                  aria-label="Default font family"
                  value={toolDefaults.text.fontFamily}
                  onChange={(e) =>
                    onUpdateDefaults('text', {
                      fontFamily: e.target.value as TextFontFamily,
                    })
                  }
                  className="h-8 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                >
                  <option value="Helvetica">Helvetica</option>
                  <option value="Times">Times</option>
                  <option value="Courier">Courier</option>
                </select>
                <input
                  type="number"
                  min={8}
                  max={96}
                  aria-label="Default font size"
                  value={toolDefaults.text.fontSize}
                  onChange={(e) =>
                    onUpdateDefaults('text', {
                      fontSize: Math.max(8, Math.min(96, Number(e.target.value) || 14)),
                    })
                  }
                  className="h-8 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2 text-[12px] text-[var(--text)] tabular-nums outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <ToggleChip
                  label="Bold"
                  active={toolDefaults.text.bold}
                  onClick={() =>
                    onUpdateDefaults('text', { bold: !toolDefaults.text.bold })
                  }
                >
                  <Bold size={13} strokeWidth={1.8} />
                </ToggleChip>
                <ToggleChip
                  label="Italic"
                  active={toolDefaults.text.italic}
                  onClick={() =>
                    onUpdateDefaults('text', {
                      italic: !toolDefaults.text.italic,
                    })
                  }
                >
                  <Italic size={13} strokeWidth={1.8} />
                </ToggleChip>
              </div>
              <div className="flex items-center gap-0.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-0.5">
                {(
                  [
                    { val: 'left', icon: AlignLeft, label: 'Align left' },
                    { val: 'center', icon: AlignCenter, label: 'Align center' },
                    { val: 'right', icon: AlignRight, label: 'Align right' },
                  ] as Array<{ val: TextAlign; icon: typeof AlignLeft; label: string }>
                ).map(({ val, icon: Icon, label }) => (
                  <button
                    key={val}
                    type="button"
                    aria-label={label}
                    onClick={() => onUpdateDefaults('text', { align: val })}
                    className={`flex h-6 w-6 items-center justify-center rounded-[4px] ${
                      toolDefaults.text.align === val
                        ? 'bg-[var(--surface)] text-[var(--accent)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Icon size={13} strokeWidth={1.7} />
                  </button>
                ))}
              </div>
            </div>

            <ColorPicker
              label="Color"
              value={toolDefaults.text.color}
              onChange={(color) => onUpdateDefaults('text', { color })}
            />
          </>
        )}

        {activeTool === 'pen' && (
          <>
            <ColorPicker
              label="Ink color"
              value={toolDefaults.pen.color}
              onChange={(color) => onUpdateDefaults('pen', { color })}
            />
            <RangeControl
              label="Stroke width"
              value={toolDefaults.pen.strokeWidth}
              min={1}
              max={16}
              step={0.5}
              suffix="pt"
              onChange={(strokeWidth) =>
                onUpdateDefaults('pen', { strokeWidth })
              }
            />
            <RangeControl
              label="Opacity"
              value={Math.round(toolDefaults.pen.opacity * 100)}
              min={15}
              max={100}
              step={5}
              suffix="%"
              onChange={(pct) => onUpdateDefaults('pen', { opacity: pct / 100 })}
            />
          </>
        )}

        {activeTool === 'highlighter' && (
          <>
            <ColorPicker
              label="Highlight color"
              value={toolDefaults.highlighter.color}
              presets={HIGHLIGHTER_COLORS}
              onChange={(color) => onUpdateDefaults('highlighter', { color })}
            />
            <RangeControl
              label="Width"
              value={toolDefaults.highlighter.strokeWidth}
              min={8}
              max={36}
              step={1}
              suffix="pt"
              onChange={(strokeWidth) =>
                onUpdateDefaults('highlighter', { strokeWidth })
              }
            />
            <RangeControl
              label="Opacity"
              value={Math.round(toolDefaults.highlighter.opacity * 100)}
              min={15}
              max={75}
              step={5}
              suffix="%"
              onChange={(pct) =>
                onUpdateDefaults('highlighter', { opacity: pct / 100 })
              }
            />
          </>
        )}

        {isShape && (
          <>
            <div className="space-y-1.5">
              <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                Shape type
              </span>
              <div className="grid grid-cols-4 gap-1">
                {SHAPE_OPTIONS.map(({ type, label, icon: Icon }) => (
                  <button
                    key={type}
                    type="button"
                    title={label}
                    aria-label={label}
                    aria-pressed={activeTool === type}
                    onClick={() => onSelectShapeTool(type)}
                    className={`flex h-8 items-center justify-center rounded-[6px] border transition-colors ${
                      activeTool === type
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Icon size={15} strokeWidth={1.6} />
                  </button>
                ))}
              </div>
            </div>

            <ColorPicker
              label="Stroke"
              value={toolDefaults.shape.strokeColor}
              onChange={(strokeColor) =>
                onUpdateDefaults('shape', { strokeColor })
              }
            />

            {isBoxShapeType(activeTool) && (
              <ColorPicker
                label="Fill"
                value={toolDefaults.shape.fillColor}
                allowTransparent
                onChange={(fillColor) =>
                  onUpdateDefaults('shape', { fillColor })
                }
              />
            )}

            <RangeControl
              label="Stroke width"
              value={toolDefaults.shape.strokeWidth}
              min={1}
              max={12}
              step={0.5}
              suffix="pt"
              onChange={(strokeWidth) =>
                onUpdateDefaults('shape', { strokeWidth })
              }
            />

            <StrokeStyleControl
              value={toolDefaults.shape.strokeStyle}
              onChange={(strokeStyle) =>
                onUpdateDefaults('shape', { strokeStyle })
              }
            />

            <RangeControl
              label="Opacity"
              value={Math.round(toolDefaults.shape.opacity * 100)}
              min={10}
              max={100}
              step={5}
              suffix="%"
              onChange={(pct) =>
                onUpdateDefaults('shape', { opacity: pct / 100 })
              }
            />
          </>
        )}

        {activeTool === 'image' && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={onTriggerImageUpload}
              className="flex h-8 w-full items-center justify-center gap-1.5 rounded-[6px] bg-[var(--accent)] px-3 text-[12px] font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
            >
              <ImagePlus size={14} strokeWidth={1.7} />
              <span>
                {pendingImage ? 'Choose another image' : 'Choose PNG or JPG'}
              </span>
            </button>

            {pendingImage ? (
              <div className="space-y-2">
                <div className="flex items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={pendingImage.dataUrl}
                    alt="Selected image preview"
                    className="max-h-28 max-w-full object-contain"
                  />
                </div>
                <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                  Click anywhere on any page to place this image ({pendingImage.naturalWidth} × {pendingImage.naturalHeight} px).
                </p>
              </div>
            ) : (
              <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                Choose a PNG, JPG, or WebP image from your device, then click any page to place, resize, and rotate it.
              </p>
            )}
          </div>
        )}

        {activeTool === 'signature' && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={onOpenSignatureModal}
              className="flex h-8 w-full items-center justify-center gap-1.5 rounded-[6px] bg-[var(--accent)] px-3 text-[12px] font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
            >
              <Plus size={14} strokeWidth={1.8} />
              <span>Create signature</span>
            </button>

            {savedSignatures.length === 0 ? (
              <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                Draw, type, or upload a signature. Saved signatures stay in this browser for reuse.
              </p>
            ) : (
              <div className="space-y-2">
                <span className="block text-[11px] font-medium text-[var(--text-subtle)]">
                  Saved — click or drag onto any page
                </span>
                {savedSignatures.map((sig) => {
                  const isActive = pendingSignatureUrl === sig.dataUrl;
                  return (
                    <div
                      key={sig.id}
                      draggable
                      onDragStart={(e) => onDragSignature(e, sig)}
                      onClick={() => onPickSignature(sig)}
                      className={`group relative flex cursor-pointer items-center justify-center rounded-[6px] border bg-white p-2.5 transition-colors ${
                        isActive
                          ? 'border-[var(--accent)] ring-2 ring-[var(--accent-ring)]'
                          : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={sig.dataUrl}
                        alt={sig.name}
                        draggable={false}
                        className="max-h-12 max-w-full object-contain"
                      />
                      <button
                        type="button"
                        aria-label={`Remove ${sig.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveSignature(sig.id);
                        }}
                        className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-[4px] bg-[var(--surface-elevated)] text-[var(--text-muted)] opacity-0 transition-opacity hover:text-[var(--danger)] group-hover:opacity-100"
                      >
                        <Trash2 size={11} strokeWidth={1.6} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTool === 'redact' && (
          <>
            <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
              Drag over sensitive areas to redact. Pages with redactions are flattened to images on export so underlying text is permanently removed.
            </p>
            <ColorPicker
              label="Redaction fill"
              value={toolDefaults.redact.fillColor}
              presets={REDACT_COLORS}
              onChange={(fillColor) =>
                onUpdateDefaults('redact', { fillColor })
              }
            />
          </>
        )}

        {activeTool === 'form' && (
          <div className="space-y-2">
            {formFieldCount > 0 ? (
              <>
                <p className="text-[12px] font-medium text-[var(--text)] tabular-nums">
                  {formFieldCount} form {formFieldCount === 1 ? 'field' : 'fields'} detected
                </p>
                <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                  Click any outlined field directly on the document to fill text, checkboxes, radio buttons, or dropdowns.
                </p>
              </>
            ) : (
              <>
                <p className="text-[12px] font-medium text-[var(--text)]">
                  No AcroForm fields found
                </p>
                <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                  Type anywhere mode is active. Click directly on any blank line or field in the document to place text.
                </p>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ToggleChip({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`flex h-7 w-7 items-center justify-center rounded-[6px] border transition-colors ${
        active
          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
          : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)] hover:text-[var(--text)]'
      }`}
    >
      {children}
    </button>
  );
}

function RangeControl({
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
    <div className="space-y-1.5">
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
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[var(--border)] accent-[#2F6BFF]"
      />
    </div>
  );
}

function NumberField({
  label,
  value,
  min,
  suffix,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  suffix?: string;
  onChange: (val: number) => void;
}) {
  return (
    <label className="flex h-7 items-center justify-between gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2 text-[11px]">
      <span className="font-medium text-[var(--text-subtle)]">{label}</span>
      <div className="flex items-center gap-0.5">
        <input
          type="number"
          min={min}
          value={value}
          onChange={(e) => onChange(Number(e.target.value) || 0)}
          className="w-12 bg-transparent text-right text-[12px] text-[var(--text)] tabular-nums outline-none"
        />
        {suffix && (
          <span className="text-[11px] text-[var(--text-subtle)]">{suffix}</span>
        )}
      </div>
    </label>
  );
}

function StrokeStyleControl({
  value,
  onChange,
}: {
  value: StrokeStyle;
  onChange: (v: StrokeStyle) => void;
}) {
  return (
    <div className="space-y-1.5">
      <span className="block text-[12px] font-medium text-[var(--text-muted)]">
        Stroke style
      </span>
      <div className="grid grid-cols-2 gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-0.5">
        {(['solid', 'dashed'] as StrokeStyle[]).map((style) => (
          <button
            key={style}
            type="button"
            onClick={() => onChange(style)}
            className={`h-6 rounded-[4px] text-[11px] font-medium capitalize transition-colors ${
              value === style
                ? 'bg-[var(--surface)] text-[var(--text)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            {style}
          </button>
        ))}
      </div>
    </div>
  );
}
