'use client';

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Eraser, Upload, X } from 'lucide-react';
import { useEditorStore } from '@/store/editorStore';
import { useImageStore } from '@/store/imageStore';
import { generateId } from '@/lib/coordinates';
import {
  SIGNATURE_FONTS,
  recolorSignatureDataUrl,
  renderTypedSignatureToDataUrl,
  trimCanvasToDataUrl,
  type SignatureFontId,
} from '@/lib/signatures';

type TabMode = 'draw' | 'type' | 'upload';

const INK_COLORS = [
  { hex: '#141416', name: 'Black ink' },
  { hex: '#1E3A8A', name: 'Navy ink' },
  { hex: '#2F6BFF', name: 'Blue ink' },
  { hex: '#B91C1C', name: 'Crimson ink' },
  { hex: '#15803D', name: 'Forest ink' },
  { hex: '#6D28D9', name: 'Purple ink' },
];

const PEN_WEIGHTS = [
  { label: 'Fine', width: 1.8 },
  { label: 'Medium', width: 2.8 },
  { label: 'Bold', width: 4.2 },
];

export function SignatureDialog() {
  const open = useEditorStore((s) => s.signatureModalOpen);
  const setOpen = useEditorStore((s) => s.setSignatureModalOpen);
  const addSavedSignature = useEditorStore((s) => s.addSavedSignature);
  const setPendingSignature = useEditorStore((s) => s.setPendingSignature);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);

  const [tab, setTab] = useState<TabMode>('draw');
  const [inkColor, setInkColor] = useState('#141416');
  const [penWidth, setPenWidth] = useState(2.8);
  const [saveForReuse, setSaveForReuse] = useState(true);

  // Draw state
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const [hasStroke, setHasStroke] = useState(false);

  // Type state
  const [typedText, setTypedText] = useState('');
  const [selectedFont, setSelectedFont] = useState<SignatureFontId>('dancing');

  // Upload state
  const [uploadedPreview, setUploadedPreview] = useState<{
    dataUrl: string;
    originalDataUrl: string;
    width: number;
    height: number;
    name: string;
  } | null>(null);
  const [tintUploaded, setTintUploaded] = useState(false);

  // Initialize high-DPI drawing canvas when tab opens
  useEffect(() => {
    if (!open || tab !== 'draw') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const cssW = 468;
    const cssH = 164;
    canvas.width = Math.floor(cssW * dpr);
    canvas.height = Math.floor(cssH * dpr);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.scale(dpr, dpr);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
    }
    const t = window.setTimeout(() => setHasStroke(false), 0);
    return () => window.clearTimeout(t);
  }, [open, tab]);

  const handleChangeInkColor = (nextColor: string) => {
    setInkColor(nextColor);

    // Live-recolor any existing strokes on the Draw canvas!
    if (tab === 'draw' && hasStroke && canvasRef.current) {
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'source-in';
        ctx.fillStyle = nextColor;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.restore();
      }
    }

    // Live-recolor uploaded transparent signature if tint mode is enabled
    if (tab === 'upload' && uploadedPreview && tintUploaded) {
      void recolorSignatureDataUrl(
        uploadedPreview.originalDataUrl,
        nextColor
      ).then((tinted) => {
        setUploadedPreview((prev) =>
          prev ? { ...prev, dataUrl: tinted } : prev
        );
      });
    }
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    }
    setHasStroke(false);
  };

  const getCanvasPoint = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * 468,
      y: ((e.clientY - rect.top) / rect.height) * 164,
    };
  };

  const handleDrawPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getCanvasPoint(e);
    lastPtRef.current = pt;

    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) {
      ctx.fillStyle = inkColor;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, penWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      setHasStroke(true);
    }
  };

  const handleDrawPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPtRef.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const pt = getCanvasPoint(e);
    const prev = lastPtRef.current;

    ctx.strokeStyle = inkColor;
    ctx.lineWidth = penWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    const midX = (prev.x + pt.x) / 2;
    const midY = (prev.y + pt.y) / 2;
    ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();

    lastPtRef.current = pt;
    if (!hasStroke) setHasStroke(true);
  };

  const handleDrawPointerUp = () => {
    drawingRef.current = false;
    lastPtRef.current = null;
  };

  const handleUploadChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const width = img.naturalWidth || 240;
        const height = img.naturalHeight || 80;
        const name = file.name.replace(/\.[^.]+$/, '');

        const finalize = (normalizedUrl: string) => {
          setTintUploaded(false);
          setUploadedPreview({
            dataUrl: normalizedUrl,
            originalDataUrl: normalizedUrl,
            width,
            height,
            name,
          });
        };

        if (file.type === 'image/png' || file.type === 'image/jpeg') {
          finalize(rawDataUrl);
          return;
        }
        try {
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          canvas.getContext('2d')?.drawImage(img, 0, 0, width, height);
          finalize(canvas.toDataURL('image/png'));
        } catch {
          finalize(rawDataUrl);
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  const toggleTintUpload = (enabled: boolean) => {
    setTintUploaded(enabled);
    if (!uploadedPreview) return;
    if (!enabled) {
      setUploadedPreview({
        ...uploadedPreview,
        dataUrl: uploadedPreview.originalDataUrl,
      });
    } else {
      void recolorSignatureDataUrl(
        uploadedPreview.originalDataUrl,
        inkColor
      ).then((tinted) => {
        setUploadedPreview((prev) =>
          prev ? { ...prev, dataUrl: tinted } : prev
        );
      });
    }
  };

  const canConfirm =
    (tab === 'draw' && hasStroke) ||
    (tab === 'type' && typedText.trim().length > 0) ||
    (tab === 'upload' && uploadedPreview !== null);

  const handleApply = async () => {
    let result: {
      dataUrl: string;
      width: number;
      height: number;
      name: string;
      inkColor?: string;
    } | null = null;

    if (tab === 'draw' && canvasRef.current) {
      const trimmed = trimCanvasToDataUrl(canvasRef.current, 14);
      if (trimmed) {
        result = { ...trimmed, name: 'Drawn signature', inkColor };
      }
    } else if (tab === 'type' && typedText.trim()) {
      if (typeof document !== 'undefined' && 'fonts' in document) {
        try {
          await document.fonts.ready;
        } catch {
          // proceed with available fonts
        }
      }
      const fontMeta =
        SIGNATURE_FONTS.find((f) => f.id === selectedFont) ?? SIGNATURE_FONTS[0];
      const rendered = renderTypedSignatureToDataUrl(
        typedText,
        fontMeta.cssVar,
        inkColor
      );
      if (rendered) {
        result = { ...rendered, name: typedText.trim(), inkColor };
      }
    } else if (tab === 'upload' && uploadedPreview) {
      result = {
        dataUrl: uploadedPreview.dataUrl,
        width: uploadedPreview.width,
        height: uploadedPreview.height,
        name: uploadedPreview.name,
        inkColor: tintUploaded ? inkColor : undefined,
      };
    }

    if (!result) return;

    if (saveForReuse) {
      addSavedSignature({
        id: generateId(),
        name: result.name,
        dataUrl: result.dataUrl,
        inkColor: result.inkColor,
        width: result.width,
        height: result.height,
        createdAt: Date.now(),
      });
    }

    setPendingSignature({
      dataUrl: result.dataUrl,
      label: result.name,
      inkColor: result.inkColor,
      naturalWidth: result.width,
      naturalHeight: result.height,
    });
    setActiveTool('signature');

    const imgStore = useImageStore.getState();
    if (imgStore.isLoaded) {
      imgStore.setPendingStamp({
        dataUrl: result.dataUrl,
        label: result.name,
        inkColor: result.inkColor,
        naturalWidth: result.width,
        naturalHeight: result.height,
        kind: 'signature',
      });
      imgStore.setActiveTool('signature');
    }

    setOpen(false);
    setTypedText('');
    setUploadedPreview(null);
    setTintUploaded(false);
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create signature"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setOpen(false)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 4 }}
            transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[520px] rounded-[10px] border border-[var(--border)] bg-[var(--surface-elevated)]"
            style={{ boxShadow: 'var(--shadow-dialog)' }}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
              <h2 className="text-[14px] font-medium text-[var(--text)]">
                Create signature
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
              >
                <X size={16} strokeWidth={1.6} />
              </button>
            </div>

            {/* Mode tabs */}
            <div className="px-5 pt-4">
              <div className="grid grid-cols-3 gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-1">
                {(['draw', 'type', 'upload'] as TabMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setTab(mode)}
                    className={`h-7 rounded-[5px] text-[12px] font-medium capitalize transition-colors ${
                      tab === mode
                        ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            {/* Body */}
            <div className="space-y-4 px-5 py-4">
              {tab === 'draw' && (
                <div className="space-y-3">
                  <div className="relative overflow-hidden rounded-[6px] border border-[var(--border-strong)] bg-white">
                    <canvas
                      ref={canvasRef}
                      onPointerDown={handleDrawPointerDown}
                      onPointerMove={handleDrawPointerMove}
                      onPointerUp={handleDrawPointerUp}
                      onPointerCancel={handleDrawPointerUp}
                      className="block h-[164px] w-full cursor-crosshair touch-none"
                    />
                    <div className="pointer-events-none absolute bottom-6 left-6 right-6 border-b border-dashed border-[#D4D4D8]" />
                    {!hasStroke && (
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[12px] text-[#9CA3AF]">
                        Draw with mouse or touch
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <InkColorBar
                      value={inkColor}
                      onChange={handleChangeInkColor}
                    />

                    <div className="flex items-center gap-1.5">
                      <div className="flex items-center rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-0.5">
                        {PEN_WEIGHTS.map((w) => (
                          <button
                            key={w.label}
                            type="button"
                            onClick={() => setPenWidth(w.width)}
                            className={`rounded-[4px] px-2 py-0.5 text-[11px] font-medium transition-colors ${
                              penWidth === w.width
                                ? 'bg-[var(--surface)] text-[var(--text)]'
                                : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                            }`}
                          >
                            {w.label}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={clearCanvas}
                        className="flex items-center gap-1 rounded-[6px] px-2 py-1 text-[12px] font-medium text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
                      >
                        <Eraser size={13} strokeWidth={1.6} />
                        <span>Clear</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {tab === 'type' && (
                <div className="space-y-3">
                  <input
                    type="text"
                    autoFocus
                    placeholder="Type your full name"
                    value={typedText}
                    onChange={(e) => setTypedText(e.target.value)}
                    className="h-9 w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />

                  <div className="grid grid-cols-2 gap-2">
                    {SIGNATURE_FONTS.map((font) => {
                      const active = selectedFont === font.id;
                      return (
                        <button
                          key={font.id}
                          type="button"
                          onClick={() => setSelectedFont(font.id)}
                          className={`flex h-16 flex-col items-center justify-center overflow-hidden rounded-[6px] border bg-white px-3 transition-colors ${
                            active
                              ? 'border-[var(--accent)] ring-2 ring-[var(--accent-ring)]'
                              : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                          }`}
                        >
                          <span
                            className={`${font.className} max-w-full truncate text-[26px] leading-none`}
                            style={{ color: inkColor }}
                          >
                            {typedText.trim() || 'Jane Doe'}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <InkColorBar
                    value={inkColor}
                    onChange={handleChangeInkColor}
                  />
                </div>
              )}

              {tab === 'upload' && (
                <div className="space-y-3">
                  <label className="flex h-36 cursor-pointer flex-col items-center justify-center rounded-[6px] border border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)] p-4 text-center transition-colors hover:border-[var(--accent)]">
                    {uploadedPreview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={uploadedPreview.dataUrl}
                        alt="Uploaded signature preview"
                        className="max-h-24 max-w-full object-contain"
                      />
                    ) : (
                      <>
                        <Upload
                          size={18}
                          strokeWidth={1.6}
                          className="mb-2 text-[var(--text-muted)]"
                        />
                        <span className="text-[13px] font-medium text-[var(--text)]">
                          Choose PNG or JPG signature
                        </span>
                        <span className="mt-1 text-[12px] text-[var(--text-subtle)]">
                          Transparent PNG works best
                        </span>
                      </>
                    )}
                    <input
                      type="file"
                      accept="image/png,image/jpeg"
                      onChange={handleUploadChange}
                      className="hidden"
                    />
                  </label>

                  {uploadedPreview && (
                    <div className="space-y-2">
                      <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[var(--text-muted)]">
                        <input
                          type="checkbox"
                          checked={tintUploaded}
                          onChange={(e) => toggleTintUpload(e.target.checked)}
                          className="h-3.5 w-3.5 rounded accent-[#2F6BFF]"
                        />
                        <span>Recolor signature ink (transparent PNG)</span>
                      </label>
                      {tintUploaded && (
                        <InkColorBar
                          value={inkColor}
                          onChange={handleChangeInkColor}
                        />
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Save toggle */}
              <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[var(--text-muted)]">
                <input
                  type="checkbox"
                  checked={saveForReuse}
                  onChange={(e) => setSaveForReuse(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-[#2F6BFF]"
                />
                <span>Save locally in this browser for reuse</span>
              </label>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-2 border-t border-[var(--border)] px-5 py-3">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="h-8 rounded-[6px] border border-[var(--border)] px-3 text-[12px] font-medium text-[var(--text)] hover:bg-[var(--surface-hover)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!canConfirm}
                onClick={handleApply}
                className="h-8 rounded-[6px] bg-[var(--accent)] px-3.5 text-[12px] font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:pointer-events-none disabled:opacity-40"
              >
                Place signature
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

function InkColorBar({
  value,
  onChange,
}: {
  value: string;
  onChange: (hex: string) => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      {INK_COLORS.map((c) => (
        <button
          key={c.hex}
          type="button"
          title={c.name}
          aria-label={c.name}
          onClick={() => onChange(c.hex)}
          className={`h-5 w-5 rounded-[4px] border transition-transform hover:scale-105 ${
            value.toLowerCase() === c.hex.toLowerCase()
              ? 'border-[var(--accent)] ring-2 ring-[var(--accent-ring)]'
              : 'border-[var(--border-strong)]'
          }`}
          style={{ backgroundColor: c.hex }}
        />
      ))}
      <label
        title="Custom ink color"
        className="relative flex h-5 w-5 cursor-pointer items-center justify-center overflow-hidden rounded-[4px] border border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[10px] font-medium text-[var(--text-muted)] hover:border-[var(--text-muted)]"
      >
        <span>+</span>
        <input
          type="color"
          aria-label="Custom ink color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
}
