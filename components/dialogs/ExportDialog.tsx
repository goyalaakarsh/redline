'use client';

import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, Download, FileArchive, Minimize2, X } from 'lucide-react';
import { useEditorStore } from '@/store/editorStore';
import {
  exportEditedPdf,
  exportPdfPagesToImages,
  triggerPdfDownload,
  type PdfPageNumbersOptions,
} from '@/lib/pdfExport';
import { formatBytes, triggerBlobDownload } from '@/lib/exif';

type ExportTab = 'pdf' | 'compress' | 'images';

export function ExportDialog() {
  const open = useEditorStore((s) => s.exportModalOpen);
  const setOpen = useEditorStore((s) => s.setExportModalOpen);
  const fileName = useEditorStore((s) => s.fileName);
  const fileSizeBytes = useEditorStore((s) => s.fileSizeBytes);
  const pages = useEditorStore((s) => s.pages);
  const currentPageIndex = useEditorStore((s) => s.currentPageIndex);
  const selectedPageIds = useEditorStore((s) => s.selectedPageIds);
  const annotations = useEditorStore((s) => s.annotations);
  const formFields = useEditorStore((s) => s.formFields);
  const formValues = useEditorStore((s) => s.formValues);

  const [tab, setTab] = useState<ExportTab>('pdf');
  const [customName, setCustomName] = useState<string | null>(null);

  // Standard PDF export options
  const [flattenAll, setFlattenAll] = useState(false);
  const [grayscale, setGrayscale] = useState(false);
  const [stripMetadata, setStripMetadata] = useState(false);
  const [metaTitle, setMetaTitle] = useState('');
  const [metaAuthor, setMetaAuthor] = useState('');

  // Watermark & Page Numbers
  const [watermarkEnabled, setWatermarkEnabled] = useState(false);
  const [watermarkText, setWatermarkText] = useState('CONFIDENTIAL');
  const [watermarkOpacity, setWatermarkOpacity] = useState(0.18);
  const [pageNumEnabled, setPageNumEnabled] = useState(false);
  const [pageNumPos, setPageNumPos] =
    useState<PdfPageNumbersOptions['position']>('bottom-center');
  const [pageNumFmt, setPageNumFmt] =
    useState<PdfPageNumbersOptions['format']>('n-of-total');

  // Compression options
  const [compressPreset, setCompressPreset] = useState<'small' | 'balanced' | 'high'>(
    'balanced'
  );
  const [compressGrayscale, setCompressGrayscale] = useState(false);
  const [compressedBytesResult, setCompressedBytesResult] = useState<number | null>(
    null
  );

  // PDF -> Images options
  const [imgFormat, setImgFormat] = useState<'image/png' | 'image/jpeg' | 'image/webp'>(
    'image/png'
  );
  const [imgDpiScale, setImgDpiScale] = useState<1.5 | 2 | 3>(2);
  const [imgScope, setImgScope] = useState<'all' | 'current' | 'selected'>('all');
  const effectiveImgScope =
    imgScope === 'selected' && selectedPageIds.length === 0 ? 'all' : imgScope;

  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  const defaultName = `${(fileName || 'document.pdf').replace(/\.pdf$/i, '')}${
    tab === 'compress' ? '-compressed.pdf' : '-edited.pdf'
  }`;
  const outputName = customName ?? defaultName;

  const handleClose = () => {
    if (exporting) return;
    setCustomName(null);
    setError(null);
    setProgress(null);
    setCompressedBytesResult(null);
    setOpen(false);
  };

  const redactedPageCount = new Set(
    annotations.filter((a) => a.type === 'redact').map((a) => a.pageId)
  ).size;

  const compressConfig =
    compressPreset === 'small'
      ? { dpiScale: 1.25, jpegQuality: 0.62 }
      : compressPreset === 'balanced'
        ? { dpiScale: 1.65, jpegQuality: 0.76 }
        : { dpiScale: 2.1, jpegQuality: 0.86 };

  const handleExport = async () => {
    setExporting(true);
    setError(null);
    try {
      if (tab === 'images') {
        const subset =
          effectiveImgScope === 'current' && pages[currentPageIndex]
            ? [pages[currentPageIndex].id]
            : effectiveImgScope === 'selected' && selectedPageIds.length > 0
              ? selectedPageIds
              : undefined;
        const { blob, downloadName } = await exportPdfPagesToImages({
          pages,
          annotations,
          formFields,
          formValues,
          pageIdsSubset: subset,
          format: imgFormat,
          quality: 0.9,
          dpiScale: imgDpiScale,
          baseFileName: fileName || 'document',
          onProgress: (current, total) => setProgress({ current, total }),
        });
        triggerBlobDownload(blob, downloadName);
        setOpen(false);
        return;
      }

      const bytes = await exportEditedPdf({
        pages,
        annotations,
        formFields,
        formValues,
        flattenAll: tab === 'compress' ? true : flattenAll,
        grayscale: tab === 'compress' ? compressGrayscale : grayscale,
        compress:
          tab === 'compress'
            ? {
                enabled: true,
                dpiScale: compressConfig.dpiScale,
                jpegQuality: compressConfig.jpegQuality,
              }
            : undefined,
        watermark: watermarkEnabled
          ? {
              enabled: true,
              text: watermarkText,
              opacity: watermarkOpacity,
              fontSize: 54,
              color: '#64748B',
              angle: -35,
            }
          : undefined,
        pageNumbers: pageNumEnabled
          ? {
              enabled: true,
              position: pageNumPos,
              format: pageNumFmt,
              startAt: 1,
            }
          : undefined,
        metadata: stripMetadata
          ? { stripAll: true }
          : metaTitle || metaAuthor
            ? { title: metaTitle || undefined, author: metaAuthor || undefined }
            : undefined,
        onProgress: (current, total) => setProgress({ current, total }),
      });

      if (tab === 'compress') {
        setCompressedBytesResult(bytes.byteLength);
      }

      triggerPdfDownload(bytes, outputName.trim() || 'document-edited.pdf');
      setCustomName(null);
      if (tab !== 'compress') {
        setOpen(false);
      }
    } catch {
      setError('Export failed. Try flattening all pages or check inserted images.');
    } finally {
      setExporting(false);
      setProgress(null);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Export PDF"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={handleClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 4 }}
            transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[88vh] w-full max-w-[470px] flex-col rounded-[10px] border border-[var(--border)] bg-[var(--surface-elevated)]"
            style={{ boxShadow: 'var(--shadow-dialog)' }}
          >
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
              <h2 className="text-[14px] font-medium text-[var(--text)]">
                Export & optimize
              </h2>
              <button
                type="button"
                disabled={exporting}
                aria-label="Close"
                onClick={handleClose}
                className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
              >
                <X size={16} strokeWidth={1.6} />
              </button>
            </div>

            {/* Tabs */}
            <div className="shrink-0 px-5 pt-4">
              <div className="grid grid-cols-3 gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-1">
                {(
                  [
                    { id: 'pdf', label: 'Export PDF' },
                    { id: 'compress', label: 'Compress PDF' },
                    { id: 'images', label: 'PDF to Images' },
                  ] as Array<{ id: ExportTab; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={exporting}
                    onClick={() => {
                      setTab(item.id);
                      setError(null);
                    }}
                    className={`h-7 rounded-[5px] text-[12px] font-medium transition-colors ${
                      tab === item.id
                        ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {tab === 'pdf' && (
                <>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="folio-export-name"
                      className="block text-[12px] font-medium text-[var(--text-muted)]"
                    >
                      File name
                    </label>
                    <input
                      id="folio-export-name"
                      type="text"
                      value={outputName}
                      disabled={exporting}
                      onChange={(e) => setCustomName(e.target.value)}
                      className="h-9 w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>

                  {/* Watermark */}
                  <div className="space-y-2.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
                    <label className="flex cursor-pointer items-center justify-between text-[12px] font-medium text-[var(--text)]">
                      <span>Stamp diagonal watermark</span>
                      <input
                        type="checkbox"
                        checked={watermarkEnabled}
                        onChange={(e) => setWatermarkEnabled(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[#2F6BFF]"
                      />
                    </label>
                    {watermarkEnabled && (
                      <div className="space-y-2 pt-1">
                        <input
                          type="text"
                          value={watermarkText}
                          onChange={(e) => setWatermarkText(e.target.value)}
                          placeholder="CONFIDENTIAL"
                          className="h-8 w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12px] outline-none focus:border-[var(--accent)]"
                        />
                        <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                          <span>Opacity</span>
                          <input
                            type="range"
                            min={0.08}
                            max={0.5}
                            step={0.02}
                            value={watermarkOpacity}
                            onChange={(e) =>
                              setWatermarkOpacity(Number(e.target.value))
                            }
                            className="h-1.5 flex-1 accent-[#2F6BFF]"
                          />
                          <span className="tabular-nums">
                            {Math.round(watermarkOpacity * 100)}%
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Page numbers */}
                  <div className="space-y-2.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
                    <label className="flex cursor-pointer items-center justify-between text-[12px] font-medium text-[var(--text)]">
                      <span>Add page numbers</span>
                      <input
                        type="checkbox"
                        checked={pageNumEnabled}
                        onChange={(e) => setPageNumEnabled(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[#2F6BFF]"
                      />
                    </label>
                    {pageNumEnabled && (
                      <div className="grid grid-cols-2 gap-1.5 pt-1">
                        <select
                          value={pageNumPos}
                          onChange={(e) =>
                            setPageNumPos(
                              e.target.value as PdfPageNumbersOptions['position']
                            )
                          }
                          className="h-8 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[12px]"
                        >
                          <option value="bottom-center">Bottom center</option>
                          <option value="bottom-right">Bottom right</option>
                          <option value="top-right">Top right</option>
                        </select>
                        <select
                          value={pageNumFmt}
                          onChange={(e) =>
                            setPageNumFmt(
                              e.target.value as PdfPageNumbersOptions['format']
                            )
                          }
                          className="h-8 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[12px]"
                        >
                          <option value="n-of-total">Page 1 of N</option>
                          <option value="n">1, 2, 3</option>
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Flatten, Grayscale, Metadata */}
                  <div className="space-y-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
                    <label className="flex cursor-pointer items-center justify-between text-[12px] text-[var(--text)]">
                      <span>Flatten all pages & annotations</span>
                      <input
                        type="checkbox"
                        checked={flattenAll}
                        onChange={(e) => setFlattenAll(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[#2F6BFF]"
                      />
                    </label>
                    <label className="flex cursor-pointer items-center justify-between text-[12px] text-[var(--text)]">
                      <span>Convert to grayscale (print-ready)</span>
                      <input
                        type="checkbox"
                        checked={grayscale}
                        onChange={(e) => setGrayscale(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[#2F6BFF]"
                      />
                    </label>
                    <label className="flex cursor-pointer items-center justify-between text-[12px] text-[var(--text)]">
                      <span>Strip document metadata (author, title, creator)</span>
                      <input
                        type="checkbox"
                        checked={stripMetadata}
                        onChange={(e) => setStripMetadata(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[#2F6BFF]"
                      />
                    </label>

                    {!stripMetadata && (
                      <div className="grid grid-cols-2 gap-1.5 pt-1.5">
                        <input
                          type="text"
                          placeholder="Title (optional)"
                          value={metaTitle}
                          onChange={(e) => setMetaTitle(e.target.value)}
                          className="h-7 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[11px] outline-none focus:border-[var(--accent)]"
                        />
                        <input
                          type="text"
                          placeholder="Author (optional)"
                          value={metaAuthor}
                          onChange={(e) => setMetaAuthor(e.target.value)}
                          className="h-7 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[11px] outline-none focus:border-[var(--accent)]"
                        />
                      </div>
                    )}
                  </div>

                  {redactedPageCount > 0 && (
                    <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                      {redactedPageCount}{' '}
                      {redactedPageCount === 1 ? 'page contains' : 'pages contain'}{' '}
                      redactions and will automatically be flattened so underlying text is permanently removed.
                    </p>
                  )}
                </>
              )}

              {tab === 'compress' && (
                <>
                  <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                    Re-encode pages at optimized DPI and JPEG compression to shrink large scans for email or upload limits—100% locally.
                  </p>

                  <div className="space-y-1.5">
                    <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                      Compression level
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'small', title: 'Maximum', sub: 'Smallest file' },
                          { id: 'balanced', title: 'Balanced', sub: 'Recommended' },
                          { id: 'high', title: 'Light', sub: 'Crisp text' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setCompressPreset(opt.id)}
                          className={`rounded-[6px] border px-2.5 py-2 text-left transition-colors ${
                            compressPreset === opt.id
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                              : 'border-[var(--border)] bg-[var(--surface-subtle)] hover:border-[var(--border-strong)]'
                          }`}
                        >
                          <div
                            className={`text-[12px] font-medium ${
                              compressPreset === opt.id
                                ? 'text-[var(--accent)]'
                                : 'text-[var(--text)]'
                            }`}
                          >
                            {opt.title}
                          </div>
                          <div className="text-[11px] text-[var(--text-subtle)]">
                            {opt.sub}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-center justify-between rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-3 text-[12px] text-[var(--text)]">
                    <span>Also convert to grayscale (extra size savings)</span>
                    <input
                      type="checkbox"
                      checked={compressGrayscale}
                      onChange={(e) => setCompressGrayscale(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[#2F6BFF]"
                    />
                  </label>

                  <div className="flex items-center justify-between rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-[12px] tabular-nums">
                    <span className="text-[var(--text-muted)]">Original size</span>
                    <span className="font-medium text-[var(--text)]">
                      {fileSizeBytes > 0 ? formatBytes(fileSizeBytes) : 'Blank / generated'}
                    </span>
                  </div>

                  {compressedBytesResult !== null && (
                    <div className="flex items-center justify-between rounded-[6px] border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-2 text-[12px] tabular-nums">
                      <span className="font-medium text-[var(--accent)]">
                        Compressed output
                      </span>
                      <span className="font-semibold text-[var(--accent)]">
                        {formatBytes(compressedBytesResult)}
                        {fileSizeBytes > 0 && compressedBytesResult < fileSizeBytes
                          ? ` (-${Math.round(((fileSizeBytes - compressedBytesResult) / fileSizeBytes) * 100)}%)`
                          : ''}
                      </span>
                    </div>
                  )}
                </>
              )}

              {tab === 'images' && (
                <>
                  <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                    Export PDF pages (including all annotations and form entries) as crisp PNG, JPG, or WebP images. Multi-page exports download as a ZIP archive.
                  </p>

                  <div className="space-y-1.5">
                    <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                      Image format
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'image/png', label: 'PNG' },
                          { id: 'image/jpeg', label: 'JPG' },
                          { id: 'image/webp', label: 'WebP' },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setImgFormat(f.id)}
                          className={`h-8 rounded-[6px] border text-[12px] font-medium ${
                            imgFormat === f.id
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                      Resolution
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { val: 1.5, label: 'Standard (1.5×)' },
                          { val: 2, label: 'Sharp (2×)' },
                          { val: 3, label: 'Print (3×)' },
                        ] as const
                      ).map((r) => (
                        <button
                          key={r.val}
                          type="button"
                          onClick={() => setImgDpiScale(r.val)}
                          className={`h-8 rounded-[6px] border text-[12px] font-medium ${
                            imgDpiScale === r.val
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                          }`}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                      Pages
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setImgScope('all')}
                        className={`h-8 rounded-[6px] border text-[12px] font-medium ${
                          effectiveImgScope === 'all'
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                        }`}
                      >
                        All ({pages.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setImgScope('current')}
                        className={`h-8 rounded-[6px] border text-[12px] font-medium ${
                          effectiveImgScope === 'current'
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                        }`}
                      >
                        Page {currentPageIndex + 1}
                      </button>
                      <button
                        type="button"
                        disabled={selectedPageIds.length === 0}
                        onClick={() => setImgScope('selected')}
                        className={`h-8 rounded-[6px] border text-[12px] font-medium disabled:opacity-40 ${
                          effectiveImgScope === 'selected'
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                        }`}
                      >
                        Selected ({selectedPageIds.length})
                      </button>
                    </div>
                  </div>
                </>
              )}

              {progress && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[12px] text-[var(--text-muted)] tabular-nums">
                    <span>Processing page...</span>
                    <span>
                      {progress.current} / {progress.total}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border)]">
                    <div
                      className="h-full bg-[var(--accent)] transition-all duration-150"
                      style={{
                        width: `${Math.round((progress.current / Math.max(1, progress.total)) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-[6px] border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3 py-2 text-[12px] text-[var(--danger)]"
                >
                  <AlertCircle size={14} className="mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--border)] px-5 py-3">
              <button
                type="button"
                disabled={exporting}
                onClick={handleClose}
                className="h-8 rounded-[6px] border border-[var(--border)] px-3 text-[12px] font-medium text-[var(--text)] hover:bg-[var(--surface-hover)]"
              >
                Close
              </button>
              <button
                type="button"
                disabled={exporting || pages.length === 0}
                onClick={handleExport}
                className="flex h-8 items-center gap-1.5 rounded-[6px] bg-[var(--accent)] px-3.5 text-[12px] font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                {tab === 'compress' ? (
                  <Minimize2 size={14} strokeWidth={1.7} />
                ) : tab === 'images' ? (
                  <FileArchive size={14} strokeWidth={1.7} />
                ) : (
                  <Download size={14} strokeWidth={1.7} />
                )}
                <span>
                  {exporting
                    ? 'Processing...'
                    : tab === 'compress'
                      ? 'Compress & download'
                      : tab === 'images'
                        ? 'Export images'
                        : 'Download PDF'}
                </span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
