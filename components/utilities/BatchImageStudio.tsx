'use client';

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import JSZip from 'jszip';
import {
  ArrowLeft,
  Download,
  FileArchive,
  ImagePlus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_IMAGE_ADJUSTMENTS,
  IMAGE_PRESETS,
  canvasToBlob,
  loadImageElement,
  renderBaseImageToCanvas,
} from '@/lib/imageEngine';
import {
  formatBytes,
  inspectImageMetadata,
  triggerBlobDownload,
  type ExifMetadata,
} from '@/lib/exif';
import { generateId } from '@/lib/coordinates';

interface BatchItem {
  id: string;
  file: File;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
  sizeBytes: number;
  exif: ExifMetadata;
  outputBytes?: number;
}

interface BatchImageStudioProps {
  initialFiles?: File[];
  onBack: () => void;
}

export function BatchImageStudio({
  initialFiles,
  onBack,
}: BatchImageStudioProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const loadedInitialRef = useRef(false);
  const [items, setItems] = useState<BatchItem[]>([]);
  const [format, setFormat] = useState<'image/webp' | 'image/jpeg' | 'image/png'>(
    'image/webp'
  );
  const [quality, setQuality] = useState(0.82);
  const [resizeMode, setResizeMode] = useState<'original' | 'max-width' | 'percent'>(
    'original'
  );
  const [maxWidth, setMaxWidth] = useState(1600);
  const [percent, setPercent] = useState(75);
  const [presetId, setPresetId] = useState('original');
  const [watermarkText, setWatermarkText] = useState('');
  const [processing, setProcessing] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [summary, setSummary] = useState<{
    originalTotal: number;
    outputTotal: number;
  } | null>(null);

  const addFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList).filter((f) =>
      f.type.startsWith('image/') || /\.(png|jpe?g|webp|avif|bmp|gif|svg)$/i.test(f.name)
    );
    const loaded: BatchItem[] = [];
    for (const file of incoming) {
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      });
      if (!dataUrl) continue;
      try {
        const img = await loadImageElement(dataUrl);
        const exif = await inspectImageMetadata(file);
        loaded.push({
          id: generateId(),
          file,
          name: file.name,
          dataUrl,
          width: img.naturalWidth || 1,
          height: img.naturalHeight || 1,
          sizeBytes: file.size,
          exif,
        });
      } catch {
        // skip unreadable image
      }
    }
    if (loaded.length > 0) {
      setItems((prev) => [...prev, ...loaded]);
      setSummary(null);
    }
  };

  useEffect(() => {
    if (loadedInitialRef.current || !initialFiles?.length) return;
    loadedInitialRef.current = true;
    const filesCopy = [...initialFiles];
    const timer = window.setTimeout(() => {
      void addFiles(filesCopy);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialFiles]);

  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) {
      void addFiles(e.target.files);
    }
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files?.length) {
      void addFiles(e.dataTransfer.files);
    }
  };

  const handleProcessAll = async () => {
    if (items.length === 0) return;
    setProcessing(true);
    setSummary(null);

    const ext =
      format === 'image/png' ? 'png' : format === 'image/jpeg' ? 'jpg' : 'webp';
    const preset = IMAGE_PRESETS.find((p) => p.id === presetId);
    const adj = {
      ...DEFAULT_IMAGE_ADJUSTMENTS,
      ...(preset?.values ?? {}),
      presetId,
    };

    const zip = new JSZip();
    let totalIn = 0;
    let totalOut = 0;
    let singleResult: { blob: Blob; name: string } | null = null;
    const sizesById = new Map<string, number>();

    try {
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        setProgressText(`Processing ${i + 1} of ${items.length}...`);
        totalIn += item.sizeBytes;

        const img = await loadImageElement(item.dataUrl);
        let outW = item.width;
        let outH = item.height;

        if (resizeMode === 'max-width' && outW > maxWidth) {
          const ratio = maxWidth / outW;
          outW = Math.max(16, Math.round(outW * ratio));
          outH = Math.max(16, Math.round(outH * ratio));
        } else if (resizeMode === 'percent') {
          const scale = Math.max(10, Math.min(200, percent)) / 100;
          outW = Math.max(16, Math.round(outW * scale));
          outH = Math.max(16, Math.round(outH * scale));
        }

        const canvas = document.createElement('canvas');
        renderBaseImageToCanvas(
          img,
          canvas,
          {
            rotation: 0,
            flipH: false,
            flipV: false,
            straightenDeg: 0,
            crop: null,
            targetWidth: outW,
            targetHeight: outH,
          },
          adj
        );

        const ctx = canvas.getContext('2d');
        if (ctx && watermarkText.trim()) {
          ctx.save();
          const fontSize = Math.max(14, Math.round(Math.min(outW, outH) * 0.04));
          ctx.font = `600 ${fontSize}px Helvetica, Arial, sans-serif`;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
          ctx.lineWidth = Math.max(1, fontSize * 0.08);
          ctx.textAlign = 'right';
          ctx.textBaseline = 'bottom';
          const pad = Math.round(fontSize * 0.8);
          ctx.strokeText(watermarkText.trim(), outW - pad, outH - pad);
          ctx.fillText(watermarkText.trim(), outW - pad, outH - pad);
          ctx.restore();
        }

        let encodeCanvas = canvas;
        if (format === 'image/jpeg') {
          const opaque = document.createElement('canvas');
          opaque.width = outW;
          opaque.height = outH;
          const oCtx = opaque.getContext('2d');
          if (oCtx) {
            oCtx.fillStyle = '#FFFFFF';
            oCtx.fillRect(0, 0, outW, outH);
            oCtx.drawImage(canvas, 0, 0);
          }
          encodeCanvas = opaque;
        }

        const blob = await canvasToBlob(encodeCanvas, format, quality);
        totalOut += blob.size;
        sizesById.set(item.id, blob.size);

        const base = item.name.replace(/\.[^.]+$/, '') || `image-${i + 1}`;
        const outName = `${base}.${ext}`;
        if (items.length === 1) {
          singleResult = { blob, name: outName };
        } else {
          zip.file(outName, blob);
        }
      }

      setItems((prev) =>
        prev.map((it) => ({
          ...it,
          outputBytes: sizesById.get(it.id) ?? it.outputBytes,
        }))
      );
      setSummary({ originalTotal: totalIn, outputTotal: totalOut });

      if (singleResult) {
        triggerBlobDownload(singleResult.blob, singleResult.name);
      } else {
        setProgressText('Bundling ZIP archive...');
        const zipBlob = await zip.generateAsync({ type: 'blob' });
        triggerBlobDownload(zipBlob, `folio-batch-${items.length}-images.zip`);
      }
    } finally {
      setProcessing(false);
      setProgressText(null);
    }
  };

  return (
    <div className="flex h-full flex-col bg-[var(--bg)] text-[var(--text)]">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/*"
        className="hidden"
        onChange={handleFileInput}
      />

      {/* Header */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-4">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            className="flex h-7 items-center gap-1.5 rounded-[6px] px-2 text-[12px] font-medium text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
          >
            <ArrowLeft size={14} strokeWidth={1.7} />
            <span>Back</span>
          </button>
          <span className="h-4 w-[1px] bg-[var(--border)]" />
          <h1 className="text-[13px] font-semibold text-[var(--text)]">
            Batch image processor
          </h1>
          <span className="text-[12px] text-[var(--text-subtle)] tabular-nums">
            {items.length} {items.length === 1 ? 'image' : 'images'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="flex h-8 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-[12px] font-medium hover:bg-[var(--surface-hover)]"
          >
            <ImagePlus size={14} strokeWidth={1.6} />
            <span>Add images</span>
          </button>
          <button
            type="button"
            disabled={items.length === 0 || processing}
            onClick={handleProcessAll}
            className="flex h-8 items-center gap-1.5 rounded-[6px] bg-[var(--accent)] px-3.5 text-[12px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-45"
          >
            {items.length > 1 ? (
              <FileArchive size={14} strokeWidth={1.7} />
            ) : (
              <Download size={14} strokeWidth={1.7} />
            )}
            <span>
              {processing
                ? progressText || 'Processing...'
                : items.length > 1
                  ? 'Process & download ZIP'
                  : 'Process & download'}
            </span>
          </button>
        </div>
      </header>

      {/* Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left queue */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDrop}
          className="flex-1 overflow-y-auto p-6"
        >
          {items.length === 0 ? (
            <div className="mx-auto mt-12 max-w-[440px] rounded-[10px] border border-dashed border-[var(--border-strong)] bg-[var(--surface)] p-10 text-center">
              <ImagePlus
                size={24}
                strokeWidth={1.5}
                className="mx-auto mb-3 text-[var(--text-muted)]"
              />
              <p className="text-[14px] font-medium text-[var(--text)]">
                Drop images to bulk compress, resize, or convert
              </p>
              <p className="mt-1 text-[12px] text-[var(--text-muted)]">
                PNG, JPG, WebP, AVIF, or SVG. All EXIF metadata is automatically stripped.
              </p>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="mt-5 h-8 rounded-[6px] bg-[var(--accent)] px-4 text-[12px] font-medium text-white hover:bg-[var(--accent-hover)]"
              >
                Select images
              </button>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-2">
              {summary && (
                <div className="mb-4 flex items-center justify-between rounded-[8px] border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-4 py-2.5 text-[12px] tabular-nums">
                  <span className="font-medium text-[var(--accent)]">
                    Batch complete — {items.length} images processed
                  </span>
                  <span className="font-semibold text-[var(--accent)]">
                    {formatBytes(summary.originalTotal)} →{' '}
                    {formatBytes(summary.outputTotal)}
                    {summary.outputTotal < summary.originalTotal
                      ? ` (-${Math.round(((summary.originalTotal - summary.outputTotal) / Math.max(1, summary.originalTotal)) * 100)}%)`
                      : ''}
                  </span>
                </div>
              )}

              {items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.dataUrl}
                      alt={item.name}
                      className="h-11 w-11 shrink-0 rounded-[4px] border border-[var(--border)] object-cover"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-[var(--text)]">
                        {item.name}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                        {item.width} × {item.height} px · {formatBytes(item.sizeBytes)}
                        {item.outputBytes !== undefined && (
                          <span className="ml-1.5 font-medium text-[var(--accent)]">
                            → {formatBytes(item.outputBytes)}
                          </span>
                        )}
                        {item.exif.hasGps && (
                          <span className="ml-2 text-[var(--danger)]">
                            · GPS EXIF stripped
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${item.name}`}
                    onClick={() =>
                      setItems((prev) => prev.filter((x) => x.id !== item.id))
                    }
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                  >
                    <Trash2 size={14} strokeWidth={1.6} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right batch settings */}
        <aside className="flex w-[280px] shrink-0 flex-col gap-4 overflow-y-auto border-l border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="space-y-1.5">
            <span className="block text-[12px] font-medium text-[var(--text-muted)]">
              Output format
            </span>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: 'image/webp', label: 'WebP' },
                  { id: 'image/jpeg', label: 'JPG' },
                  { id: 'image/png', label: 'PNG' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFormat(f.id)}
                  className={`h-8 rounded-[6px] border text-[12px] font-medium ${
                    format === f.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {format !== 'image/png' && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-medium text-[var(--text-muted)]">Quality</span>
                <span className="font-mono text-[11px] tabular-nums text-[var(--text-subtle)]">
                  {Math.round(quality * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.25}
                max={1}
                step={0.02}
                value={quality}
                onChange={(e) => setQuality(Number(e.target.value))}
                className="h-1.5 w-full accent-[#2F6BFF]"
              />
            </div>
          )}

          <div className="space-y-2 border-t border-[var(--border)] pt-3">
            <span className="block text-[12px] font-medium text-[var(--text-muted)]">
              Resize
            </span>
            <select
              value={resizeMode}
              onChange={(e) =>
                setResizeMode(
                  e.target.value as 'original' | 'max-width' | 'percent'
                )
              }
              className="h-8 w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2 text-[12px]"
            >
              <option value="original">Keep original dimensions</option>
              <option value="max-width">Limit max width</option>
              <option value="percent">Scale by percentage</option>
            </select>

            {resizeMode === 'max-width' && (
              <label className="flex items-center justify-between text-[12px] text-[var(--text-muted)]">
                <span>Max width (px)</span>
                <input
                  type="number"
                  min={100}
                  max={6000}
                  value={maxWidth}
                  onChange={(e) => setMaxWidth(Number(e.target.value) || 1600)}
                  className="h-8 w-24 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2 text-right text-[12px] tabular-nums"
                />
              </label>
            )}

            {resizeMode === 'percent' && (
              <label className="flex items-center justify-between text-[12px] text-[var(--text-muted)]">
                <span>Scale (%)</span>
                <input
                  type="number"
                  min={10}
                  max={200}
                  value={percent}
                  onChange={(e) => setPercent(Number(e.target.value) || 75)}
                  className="h-8 w-24 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2 text-right text-[12px] tabular-nums"
                />
              </label>
            )}
          </div>

          <div className="space-y-1.5 border-t border-[var(--border)] pt-3">
            <span className="block text-[12px] font-medium text-[var(--text-muted)]">
              Filter preset
            </span>
            <select
              value={presetId}
              onChange={(e) => setPresetId(e.target.value)}
              className="h-8 w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2 text-[12px]"
            >
              {IMAGE_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5 border-t border-[var(--border)] pt-3">
            <span className="block text-[12px] font-medium text-[var(--text-muted)]">
              Corner watermark (optional)
            </span>
            <input
              type="text"
              placeholder="e.g. © Folio Studio"
              value={watermarkText}
              onChange={(e) => setWatermarkText(e.target.value)}
              className="h-8 w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 text-[12px] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="mt-auto flex items-start gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-2.5 text-[11px] text-[var(--text-muted)]">
            <ShieldCheck
              size={14}
              strokeWidth={1.7}
              className="mt-0.5 shrink-0 text-[var(--accent)]"
            />
            <span>
              All processing runs locally in browser memory. EXIF camera & GPS tags are removed automatically.
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
