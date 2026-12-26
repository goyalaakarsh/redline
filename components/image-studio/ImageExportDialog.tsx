'use client';

import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Download, ShieldCheck, X } from 'lucide-react';
import { useImageStore } from '@/store/imageStore';
import {
  exportImageComposite,
  loadImageElement,
  type ImageExportFormat,
} from '@/lib/imageEngine';
import { formatBytes, triggerBlobDownload } from '@/lib/exif';

const FORMAT_OPTIONS: Array<{
  id: ImageExportFormat;
  label: string;
  ext: string;
}> = [
  { id: 'image/png', label: 'PNG', ext: 'png' },
  { id: 'image/jpeg', label: 'JPG', ext: 'jpg' },
  { id: 'image/webp', label: 'WebP', ext: 'webp' },
  { id: 'application/pdf', label: 'PDF', ext: 'pdf' },
];

const SCALE_OPTIONS = [
  { val: 1, label: '100%' },
  { val: 0.75, label: '75%' },
  { val: 0.5, label: '50%' },
];

export function ImageExportDialog() {
  const open = useImageStore((s) => s.exportOpen);
  const setOpen = useImageStore((s) => s.setExportOpen);
  const fileName = useImageStore((s) => s.fileName);
  const fileSizeBytes = useImageStore((s) => s.fileSizeBytes);
  const sourceDataUrl = useImageStore((s) => s.sourceDataUrl);
  const transform = useImageStore((s) => s.transform);
  const adjustments = useImageStore((s) => s.adjustments);
  const objects = useImageStore((s) => s.objects);
  const exif = useImageStore((s) => s.exif);

  const [format, setFormat] = useState<ImageExportFormat>('image/jpeg');
  const [quality, setQuality] = useState(0.88);
  const [scaleMultiplier, setScaleMultiplier] = useState(1);
  const [customBaseName, setCustomBaseName] = useState<string | null>(null);
  const [estimatedBytes, setEstimatedBytes] = useState<number | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [exporting, setExporting] = useState(false);

  const baseName =
    customBaseName ??
    `${(fileName || 'image').replace(/\.[^.]+$/, '')}-edited`;
  const ext =
    FORMAT_OPTIONS.find((f) => f.id === format)?.ext ?? 'png';

  const outW = Math.max(1, Math.round(transform.targetWidth * scaleMultiplier));
  const outH = Math.max(1, Math.round(transform.targetHeight * scaleMultiplier));

  // Live size estimation whenever format/quality/scale changes while dialog is open
  useEffect(() => {
    if (!open || !sourceDataUrl) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setEstimating(true);
      try {
        const img = await loadImageElement(sourceDataUrl);
        if (cancelled) return;
        const blob = await exportImageComposite(
          img,
          transform,
          adjustments,
          objects,
          { format, quality, scaleMultiplier }
        );
        if (!cancelled) {
          setEstimatedBytes(blob.size);
        }
      } catch {
        if (!cancelled) setEstimatedBytes(null);
      } finally {
        if (!cancelled) setEstimating(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    open,
    sourceDataUrl,
    transform,
    adjustments,
    objects,
    format,
    quality,
    scaleMultiplier,
  ]);

  const handleClose = () => {
    if (exporting) return;
    setCustomBaseName(null);
    setOpen(false);
  };

  const handleDownload = async () => {
    if (!sourceDataUrl) return;
    setExporting(true);
    try {
      const img = await loadImageElement(sourceDataUrl);
      const blob = await exportImageComposite(
        img,
        transform,
        adjustments,
        objects,
        { format, quality, scaleMultiplier }
      );
      const cleanBase = baseName.trim() || 'image-edited';
      triggerBlobDownload(blob, `${cleanBase}.${ext}`);
      setCustomBaseName(null);
      setOpen(false);
    } finally {
      setExporting(false);
    }
  };

  const savingsPct =
    estimatedBytes !== null && fileSizeBytes > 0
      ? Math.round(((fileSizeBytes - estimatedBytes) / fileSizeBytes) * 100)
      : null;

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Export image"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={handleClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 4 }}
            transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[430px] rounded-[10px] border border-[var(--border)] bg-[var(--surface-elevated)]"
            style={{ boxShadow: 'var(--shadow-dialog)' }}
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
              <h2 className="text-[14px] font-medium text-[var(--text)]">
                Export image
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={handleClose}
                className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
              >
                <X size={16} strokeWidth={1.6} />
              </button>
            </div>

            <div className="space-y-4 px-5 py-4">
              {/* File name */}
              <div className="space-y-1.5">
                <label className="block text-[12px] font-medium text-[var(--text-muted)]">
                  File name
                </label>
                <div className="flex items-center overflow-hidden rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] focus-within:border-[var(--accent)]">
                  <input
                    type="text"
                    value={baseName}
                    onChange={(e) => setCustomBaseName(e.target.value)}
                    className="h-9 flex-1 bg-transparent px-3 text-[13px] text-[var(--text)] outline-none"
                  />
                  <span className="border-l border-[var(--border)] px-2.5 text-[12px] font-medium text-[var(--text-subtle)]">
                    .{ext}
                  </span>
                </div>
              </div>

              {/* Format */}
              <div className="space-y-1.5">
                <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                  Format
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {FORMAT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setFormat(opt.id)}
                      className={`h-8 rounded-[6px] border text-[12px] font-medium transition-colors ${
                        format === opt.id
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Quality slider for lossy formats */}
              {format !== 'image/png' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-medium text-[var(--text-muted)]">
                      Compression quality
                    </span>
                    <span className="font-mono text-[11px] text-[var(--text-subtle)] tabular-nums">
                      {Math.round(quality * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={1}
                    step={0.02}
                    value={quality}
                    onChange={(e) => setQuality(Number(e.target.value))}
                    className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[var(--border)] accent-[#2F6BFF]"
                  />
                </div>
              )}

              {/* Resolution scale */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-medium text-[var(--text-muted)]">
                    Output dimensions
                  </span>
                  <span className="font-mono text-[11px] text-[var(--text-subtle)] tabular-nums">
                    {outW} × {outH} px
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {SCALE_OPTIONS.map((s) => (
                    <button
                      key={s.val}
                      type="button"
                      onClick={() => setScaleMultiplier(s.val)}
                      className={`h-7 rounded-[6px] border text-[12px] font-medium tabular-nums transition-colors ${
                        scaleMultiplier === s.val
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Size estimate + EXIF privacy notice */}
              <div className="space-y-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-3 text-[12px]">
                <div className="flex items-center justify-between tabular-nums">
                  <span className="text-[var(--text-muted)]">Estimated size</span>
                  <span className="font-medium text-[var(--text)]">
                    {estimating
                      ? 'Calculating...'
                      : estimatedBytes !== null
                        ? formatBytes(estimatedBytes)
                        : '—'}
                    {!estimating && savingsPct !== null && savingsPct > 0 && (
                      <span className="ml-1.5 text-[var(--accent)]">
                        (-{savingsPct}%)
                      </span>
                    )}
                  </span>
                </div>
                <div className="flex items-start gap-2 text-[var(--text-muted)]">
                  <ShieldCheck
                    size={14}
                    strokeWidth={1.7}
                    className="mt-0.5 shrink-0 text-[var(--accent)]"
                  />
                  <span>
                    {exif?.hasMetadata
                      ? 'All EXIF camera & GPS metadata will be stripped on export.'
                      : 'Clean re-encoded output with zero hidden EXIF metadata.'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--border)] px-5 py-3">
              <button
                type="button"
                onClick={handleClose}
                className="h-8 rounded-[6px] border border-[var(--border)] px-3 text-[12px] font-medium text-[var(--text)] hover:bg-[var(--surface-hover)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={handleDownload}
                className="flex h-8 items-center gap-1.5 rounded-[6px] bg-[var(--accent)] px-3.5 text-[12px] font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                <Download size={14} strokeWidth={1.7} />
                <span>{exporting ? 'Exporting...' : `Download .${ext}`}</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
