'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Download,
  FileUp,
  Layers,
  ScanEye,
  SplitSquareHorizontal,
  Trash2,
} from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { canvasToBlob, loadImageElement } from '@/lib/imageEngine';
import { triggerBlobDownload } from '@/lib/exif';

type CompareMode = 'slider' | 'diff' | 'overlay';

interface LoadedCompareSlot {
  kind: 'image' | 'pdf';
  name: string;
  pageCount: number;
  currentPage: number;
  pdfDoc?: PDFDocumentProxy;
  destroyPdf?: () => Promise<void> | void;
  imageDataUrl?: string;
  renderedDataUrl: string;
  width: number;
  height: number;
}

interface VisualCompareStudioProps {
  onBack: () => void;
}

async function getPdfJsIsolated() {
  const pdfjs = await import('pdfjs-dist');
  if (typeof window !== 'undefined' && !pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).toString();
  }
  return pdfjs;
}

async function renderPdfDocPageToDataUrl(
  doc: PDFDocumentProxy,
  pageNumber: number
): Promise<{ dataUrl: string; width: number; height: number }> {
  const page = await doc.getPage(pageNumber);
  const baseVp = page.getViewport({ scale: 1 });
  const maxDim = 1800;
  const scale = Math.min(2, maxDim / Math.max(baseVp.width, baseVp.height, 1));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d', { alpha: false });
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  await page.render({ canvas, viewport }).promise;
  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: canvas.width,
    height: canvas.height,
  };
}

export function VisualCompareStudio({ onBack }: VisualCompareStudioProps) {
  const inputARef = useRef<HTMLInputElement>(null);
  const inputBRef = useRef<HTMLInputElement>(null);
  const sliderContainerRef = useRef<HTMLDivElement>(null);
  const diffCanvasRef = useRef<HTMLCanvasElement>(null);

  const [slotA, setSlotA] = useState<LoadedCompareSlot | null>(null);
  const [slotB, setSlotB] = useState<LoadedCompareSlot | null>(null);
  const [loadingSlot, setLoadingSlot] = useState<'A' | 'B' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [mode, setMode] = useState<CompareMode>('slider');
  const [sliderPos, setSliderPos] = useState(50);
  const [overlayOpacity, setOverlayOpacity] = useState(50);
  const [sensitivity, setSensitivity] = useState<number>(24); // RGB channel delta threshold
  const [syncPages, setSyncPages] = useState(true);
  const [diffStats, setDiffStats] = useState<{
    percentChanged: number;
    changedPixels: number;
    totalPixels: number;
    diffDataUrl: string | null;
  } | null>(null);

  const draggingSliderRef = useRef(false);
  const slotARef = useRef<LoadedCompareSlot | null>(null);
  const slotBRef = useRef<LoadedCompareSlot | null>(null);

  useEffect(() => {
    slotARef.current = slotA;
  }, [slotA]);

  useEffect(() => {
    slotBRef.current = slotB;
  }, [slotB]);

  // Clean up isolated PDF proxies when leaving Compare Studio
  useEffect(() => {
    return () => {
      try {
        void slotARef.current?.destroyPdf?.();
      } catch {
        // ignore
      }
      try {
        void slotBRef.current?.destroyPdf?.();
      } catch {
        // ignore
      }
    };
  }, []);

  const loadFileIntoSlot = useCallback(async (which: 'A' | 'B', file: File) => {
    setLoadingSlot(which);
    setErrorMsg(null);

    const prevSlot = which === 'A' ? slotARef.current : slotBRef.current;

    try {
      const isPdf =
        file.type === 'application/pdf' ||
        file.name.toLowerCase().endsWith('.pdf');

      let nextSlot: LoadedCompareSlot;

      if (isPdf) {
        const pdfjs = await getPdfJsIsolated();
        const bytes = new Uint8Array(await file.arrayBuffer());
        const loadingTask = pdfjs.getDocument({
          data: bytes,
          useSystemFonts: true,
        });
        const pdfDoc = await loadingTask.promise;
        const rendered = await renderPdfDocPageToDataUrl(pdfDoc, 1);
        nextSlot = {
          kind: 'pdf',
          name: file.name,
          pageCount: pdfDoc.numPages,
          currentPage: 1,
          pdfDoc,
          destroyPdf: () => loadingTask.destroy(),
          renderedDataUrl: rendered.dataUrl,
          width: rendered.width,
          height: rendered.height,
        };
      } else {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Could not read file'));
          reader.readAsDataURL(file);
        });
        const img = await loadImageElement(dataUrl);
        nextSlot = {
          kind: 'image',
          name: file.name,
          pageCount: 1,
          currentPage: 1,
          imageDataUrl: dataUrl,
          renderedDataUrl: dataUrl,
          width: img.naturalWidth || 1,
          height: img.naturalHeight || 1,
        };
      }

      if (prevSlot?.destroyPdf) {
        try {
          void prevSlot.destroyPdf();
        } catch {
          // ignore
        }
      }

      if (which === 'A') {
        setSlotA(nextSlot);
      } else {
        setSlotB(nextSlot);
      }
    } catch {
      setErrorMsg(
        `Could not open "${file.name}". Please choose a standard PDF or image file.`
      );
    } finally {
      setLoadingSlot(null);
    }
  }, []);

  const changePage = useCallback(
    async (which: 'A' | 'B', targetPage: number) => {
      const updateOne = async (slot: LoadedCompareSlot | null, page: number) => {
        if (!slot || slot.kind !== 'pdf' || !slot.pdfDoc) return slot;
        const clamped = Math.max(1, Math.min(slot.pageCount, page));
        if (clamped === slot.currentPage) return slot;
        const rendered = await renderPdfDocPageToDataUrl(slot.pdfDoc, clamped);
        return {
          ...slot,
          currentPage: clamped,
          renderedDataUrl: rendered.dataUrl,
          width: rendered.width,
          height: rendered.height,
        };
      };

      if (which === 'A') {
        const nextA = await updateOne(slotARef.current, targetPage);
        if (nextA) setSlotA(nextA);
        if (syncPages && slotBRef.current?.kind === 'pdf') {
          const nextB = await updateOne(slotBRef.current, targetPage);
          if (nextB) setSlotB(nextB);
        }
      } else {
        const nextB = await updateOne(slotBRef.current, targetPage);
        if (nextB) setSlotB(nextB);
        if (syncPages && slotARef.current?.kind === 'pdf') {
          const nextA = await updateOne(slotARef.current, targetPage);
          if (nextA) setSlotA(nextA);
        }
      }
    },
    [syncPages]
  );

  // Compute pixel diff whenever both renderedDataUrls or sensitivity change
  useEffect(() => {
    const aUrl = slotA?.renderedDataUrl;
    const bUrl = slotB?.renderedDataUrl;
    if (!aUrl || !bUrl) {
      return;
    }

    let cancelled = false;

    const computeDiff = async () => {
      try {
        const [imgA, imgB] = await Promise.all([
          loadImageElement(aUrl),
          loadImageElement(bUrl),
        ]);
        if (cancelled) return;

        const maxDim = 1400;
        const rawW = Math.max(imgA.naturalWidth, imgB.naturalWidth);
        const rawH = Math.max(imgA.naturalHeight, imgB.naturalHeight);
        const scale = Math.min(1, maxDim / Math.max(rawW, rawH, 1));
        const w = Math.max(1, Math.round(rawW * scale));
        const h = Math.max(1, Math.round(rawH * scale));

        const cA = document.createElement('canvas');
        cA.width = w;
        cA.height = h;
        const ctxA = cA.getContext('2d', { willReadFrequently: true });
        if (!ctxA) return;
        ctxA.fillStyle = '#FFFFFF';
        ctxA.fillRect(0, 0, w, h);
        ctxA.drawImage(imgA, 0, 0, w, h);
        const dataA = ctxA.getImageData(0, 0, w, h).data;

        const cB = document.createElement('canvas');
        cB.width = w;
        cB.height = h;
        const ctxB = cB.getContext('2d', { willReadFrequently: true });
        if (!ctxB) return;
        ctxB.fillStyle = '#FFFFFF';
        ctxB.fillRect(0, 0, w, h);
        ctxB.drawImage(imgB, 0, 0, w, h);
        const dataB = ctxB.getImageData(0, 0, w, h).data;

        const outCanvas = document.createElement('canvas');
        outCanvas.width = w;
        outCanvas.height = h;
        const outCtx = outCanvas.getContext('2d');
        if (!outCtx) return;
        const outImg = outCtx.createImageData(w, h);
        const out = outImg.data;

        let changed = 0;
        const total = w * h;
        const thresh = sensitivity;

        for (let i = 0; i < dataA.length; i += 4) {
          const dr = Math.abs(dataA[i] - dataB[i]);
          const dg = Math.abs(dataA[i + 1] - dataB[i + 1]);
          const db = Math.abs(dataA[i + 2] - dataB[i + 2]);
          const maxDelta = Math.max(dr, dg, db);

          if (maxDelta > thresh) {
            changed += 1;
            // Highlight changed pixel cleanly in crisp crimson-red
            out[i] = 239;
            out[i + 1] = 68;
            out[i + 2] = 68;
            out[i + 3] = 255;
          } else {
            // Softly dimmed monochrome base so differences stand out cleanly
            const lum = Math.round(
              0.299 * dataB[i] + 0.587 * dataB[i + 1] + 0.114 * dataB[i + 2]
            );
            const muted = Math.round(255 - (255 - lum) * 0.32);
            out[i] = muted;
            out[i + 1] = muted;
            out[i + 2] = muted;
            out[i + 3] = 255;
          }
        }

        outCtx.putImageData(outImg, 0, 0);

        if (!cancelled) {
          const diffDataUrl = outCanvas.toDataURL('image/png');
          setDiffStats({
            percentChanged: total > 0 ? (changed / total) * 100 : 0,
            changedPixels: changed,
            totalPixels: total,
            diffDataUrl,
          });
          if (diffCanvasRef.current) {
            diffCanvasRef.current.width = w;
            diffCanvasRef.current.height = h;
            diffCanvasRef.current.getContext('2d')?.drawImage(outCanvas, 0, 0);
          }
        }
      } catch {
        // ignore
      }
    };

    void computeDiff();
    return () => {
      cancelled = true;
    };
  }, [slotA?.renderedDataUrl, slotB?.renderedDataUrl, sensitivity]);

  const updateSliderFromClientX = (clientX: number) => {
    const el = sliderContainerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = ((clientX - rect.left) / Math.max(rect.width, 1)) * 100;
    setSliderPos(Math.max(0, Math.min(100, pct)));
  };

  const handleSliderPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingSliderRef.current = true;
    updateSliderFromClientX(e.clientX);
  };

  const handleSliderPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingSliderRef.current) return;
    updateSliderFromClientX(e.clientX);
  };

  const handleSliderPointerUp = () => {
    draggingSliderRef.current = false;
  };

  const handleSwap = () => {
    setSlotA(slotB);
    setSlotB(slotA);
  };

  const handleClearSlot = (which: 'A' | 'B') => {
    if (which === 'A') {
      try {
        void slotA?.destroyPdf?.();
      } catch {
        // ignore
      }
      setSlotA(null);
    } else {
      try {
        void slotB?.destroyPdf?.();
      } catch {
        // ignore
      }
      setSlotB(null);
    }
    setDiffStats(null);
  };

  const handleExportDiffPng = async () => {
    if (!diffStats?.diffDataUrl) return;
    const img = await loadImageElement(diffStats.diffDataUrl);
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext('2d')?.drawImage(img, 0, 0);
    const blob = await canvasToBlob(canvas, 'image/png', 1);
    triggerBlobDownload(blob, 'folio-visual-diff.png');
  };

  const handleDropSlot = (which: 'A' | 'B') => (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const f = e.dataTransfer.files?.[0];
    if (f) void loadFileIntoSlot(which, f);
  };

  const handleInputSlot =
    (which: 'A' | 'B') => (e: ChangeEvent<HTMLInputElement>) => {
      const f = e.target.files?.[0];
      e.target.value = '';
      if (f) void loadFileIntoSlot(which, f);
    };

  const bothLoaded = Boolean(slotA && slotB);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      {/* Hidden inputs */}
      <input
        ref={inputARef}
        type="file"
        accept="application/pdf,.pdf,image/*"
        className="hidden"
        onChange={handleInputSlot('A')}
      />
      <input
        ref={inputBRef}
        type="file"
        accept="application/pdf,.pdf,image/*"
        className="hidden"
        onChange={handleInputSlot('B')}
      />

      {/* Top Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="flex h-8 items-center gap-1.5 rounded-[6px] px-2 text-[13px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
          >
            <ArrowLeft size={15} strokeWidth={1.6} />
            <span>Back</span>
          </button>

          <span className="h-4 w-[1px] bg-[var(--border)]" />

          <h1 className="text-[14px] font-medium text-[var(--text)]">
            Visual Compare
          </h1>
        </div>

        {/* Center mode switcher */}
        <div className="flex items-center gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-0.5">
          <button
            type="button"
            onClick={() => setMode('slider')}
            className={`flex h-7 items-center gap-1.5 rounded-[5px] px-2.5 text-[12px] font-medium transition-colors ${
              mode === 'slider'
                ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                : 'text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            <SplitSquareHorizontal size={13} strokeWidth={1.6} />
            <span>Slider</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('diff')}
            className={`flex h-7 items-center gap-1.5 rounded-[5px] px-2.5 text-[12px] font-medium transition-colors ${
              mode === 'diff'
                ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                : 'text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            <ScanEye size={13} strokeWidth={1.6} />
            <span>Pixel Diff</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('overlay')}
            className={`flex h-7 items-center gap-1.5 rounded-[5px] px-2.5 text-[12px] font-medium transition-colors ${
              mode === 'overlay'
                ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                : 'text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            <Layers size={13} strokeWidth={1.6} />
            <span>Overlay</span>
          </button>
        </div>

        {/* Right actions */}
        <div className="flex items-center gap-2">
          {bothLoaded && (
            <button
              type="button"
              onClick={handleSwap}
              className="flex h-8 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 text-[12px] font-medium text-[var(--text)] hover:bg-[var(--surface-hover)]"
            >
              <ArrowLeftRight size={13} strokeWidth={1.6} />
              <span>Swap A/B</span>
            </button>
          )}
          <button
            type="button"
            disabled={!bothLoaded || !diffStats?.diffDataUrl}
            onClick={() => void handleExportDiffPng()}
            className="flex h-8 items-center gap-1.5 rounded-[6px] bg-[var(--accent)] px-3 text-[12px] font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:pointer-events-none disabled:opacity-45"
          >
            <Download size={14} strokeWidth={1.7} />
            <span>Export Diff PNG</span>
          </button>
        </div>
      </header>

      {/* Secondary file & metrics bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-2 text-[12px]">
        <div className="flex flex-wrap items-center gap-3">
          {/* Slot A badge */}
          <div className="flex items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 py-1">
            <span className="font-semibold text-[var(--accent)]">A</span>
            <button
              type="button"
              onClick={() => inputARef.current?.click()}
              className="max-w-[160px] truncate text-[var(--text)] hover:underline"
            >
              {slotA ? slotA.name : 'Choose original…'}
            </button>
            {slotA && slotA.pageCount > 1 && (
              <div className="ml-1 flex items-center gap-0.5 border-l border-[var(--border)] pl-1.5 tabular-nums">
                <button
                  type="button"
                  disabled={slotA.currentPage <= 1}
                  onClick={() => void changePage('A', slotA.currentPage - 1)}
                  aria-label="Previous page A"
                  className="rounded p-0.5 hover:bg-[var(--surface-hover)] disabled:opacity-35"
                >
                  <ChevronLeft size={13} strokeWidth={1.6} />
                </button>
                <span>
                  {slotA.currentPage}/{slotA.pageCount}
                </span>
                <button
                  type="button"
                  disabled={slotA.currentPage >= slotA.pageCount}
                  onClick={() => void changePage('A', slotA.currentPage + 1)}
                  aria-label="Next page A"
                  className="rounded p-0.5 hover:bg-[var(--surface-hover)] disabled:opacity-35"
                >
                  <ChevronRight size={13} strokeWidth={1.6} />
                </button>
              </div>
            )}
            {slotA && (
              <button
                type="button"
                onClick={() => handleClearSlot('A')}
                aria-label="Clear file A"
                className="ml-0.5 text-[var(--text-subtle)] hover:text-[var(--danger)]"
              >
                <Trash2 size={12} strokeWidth={1.6} />
              </button>
            )}
          </div>

          {/* Slot B badge */}
          <div className="flex items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 py-1">
            <span className="font-semibold text-[var(--text)]">B</span>
            <button
              type="button"
              onClick={() => inputBRef.current?.click()}
              className="max-w-[160px] truncate text-[var(--text)] hover:underline"
            >
              {slotB ? slotB.name : 'Choose revised…'}
            </button>
            {slotB && slotB.pageCount > 1 && (
              <div className="ml-1 flex items-center gap-0.5 border-l border-[var(--border)] pl-1.5 tabular-nums">
                <button
                  type="button"
                  disabled={slotB.currentPage <= 1}
                  onClick={() => void changePage('B', slotB.currentPage - 1)}
                  aria-label="Previous page B"
                  className="rounded p-0.5 hover:bg-[var(--surface-hover)] disabled:opacity-35"
                >
                  <ChevronLeft size={13} strokeWidth={1.6} />
                </button>
                <span>
                  {slotB.currentPage}/{slotB.pageCount}
                </span>
                <button
                  type="button"
                  disabled={slotB.currentPage >= slotB.pageCount}
                  onClick={() => void changePage('B', slotB.currentPage + 1)}
                  aria-label="Next page B"
                  className="rounded p-0.5 hover:bg-[var(--surface-hover)] disabled:opacity-35"
                >
                  <ChevronRight size={13} strokeWidth={1.6} />
                </button>
              </div>
            )}
            {slotB && (
              <button
                type="button"
                onClick={() => handleClearSlot('B')}
                aria-label="Clear file B"
                className="ml-0.5 text-[var(--text-subtle)] hover:text-[var(--danger)]"
              >
                <Trash2 size={12} strokeWidth={1.6} />
              </button>
            )}
          </div>

          {slotA?.kind === 'pdf' && slotB?.kind === 'pdf' && (
            <label className="flex cursor-pointer items-center gap-1.5 text-[var(--text-muted)]">
              <input
                type="checkbox"
                checked={syncPages}
                onChange={(e) => setSyncPages(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-[#2F6BFF]"
              />
              <span>Sync pages</span>
            </label>
          )}
        </div>

        {/* Mode-specific inline controls & diff readout */}
        <div className="flex items-center gap-4">
          {mode === 'overlay' && bothLoaded && (
            <div className="flex items-center gap-2">
              <span className="text-[var(--text-muted)]">B opacity</span>
              <input
                type="range"
                min={0}
                max={100}
                value={overlayOpacity}
                onChange={(e) => setOverlayOpacity(Number(e.target.value))}
                className="w-28 accent-[#2F6BFF]"
              />
              <span className="w-8 text-right tabular-nums text-[var(--text)]">
                {overlayOpacity}%
              </span>
            </div>
          )}

          {mode === 'diff' && bothLoaded && (
            <div className="flex items-center gap-2">
              <span className="text-[var(--text-muted)]">Tolerance</span>
              <input
                type="range"
                min={4}
                max={64}
                step={4}
                value={sensitivity}
                onChange={(e) => setSensitivity(Number(e.target.value))}
                className="w-24 accent-[#2F6BFF]"
              />
            </div>
          )}

          {bothLoaded &&
            slotA &&
            slotB &&
            (slotA.width !== slotB.width || slotA.height !== slotB.height) && (
              <span
                title="Files have different pixel dimensions and are scaled to common bounds for comparison"
                className="hidden text-[11px] text-[var(--text-subtle)] tabular-nums md:inline"
              >
                A: {slotA.width}×{slotA.height} · B: {slotB.width}×{slotB.height}
              </span>
            )}

          {bothLoaded && diffStats && (
            <div className="flex items-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 tabular-nums">
              <span
                className={`h-2 w-2 rounded-full ${
                  diffStats.percentChanged < 0.01
                    ? 'bg-emerald-500'
                    : 'bg-[#EF4444]'
                }`}
              />
              <span className="font-medium text-[var(--text)]">
                {diffStats.percentChanged < 0.01
                  ? 'Identical'
                  : `${diffStats.percentChanged.toFixed(2)}% changed`}
              </span>
            </div>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="shrink-0 border-b border-[var(--danger)]/20 bg-[var(--danger-soft)] px-4 py-2 text-[12px] text-[var(--danger)]">
          {errorMsg}
        </div>
      )}

      {/* Main workspace */}
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[var(--canvas-bg)] p-6">
        {!bothLoaded ? (
          <div className="grid w-full max-w-[780px] grid-cols-1 gap-5 sm:grid-cols-2">
            {/* Dropzone A */}
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleDropSlot('A')}
              onClick={() => inputARef.current?.click()}
              className="flex min-h-[280px] cursor-pointer flex-col items-center justify-center rounded-[10px] border border-dashed border-[var(--border-strong)] bg-[var(--surface)] p-6 text-center transition-colors hover:border-[var(--accent)]"
            >
              {slotA ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={slotA.renderedDataUrl}
                    alt={slotA.name}
                    className="mb-3 max-h-44 max-w-full rounded-[6px] border border-[var(--border)] object-contain"
                  />
                  <span className="text-[13px] font-medium text-[var(--text)]">
                    A · {slotA.name}
                  </span>
                  <span className="mt-0.5 text-[12px] text-[var(--text-subtle)]">
                    Click to replace
                  </span>
                </>
              ) : (
                <>
                  <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--accent)]">
                    <FileUp size={18} strokeWidth={1.6} />
                  </div>
                  <p className="text-[14px] font-medium text-[var(--text)]">
                    {loadingSlot === 'A' ? 'Loading…' : 'File A (Original)'}
                  </p>
                  <p className="mt-1 text-[12px] text-[var(--text-muted)]">
                    Drop a PDF or image, or click to select
                  </p>
                </>
              )}
            </div>

            {/* Dropzone B */}
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleDropSlot('B')}
              onClick={() => inputBRef.current?.click()}
              className="flex min-h-[280px] cursor-pointer flex-col items-center justify-center rounded-[10px] border border-dashed border-[var(--border-strong)] bg-[var(--surface)] p-6 text-center transition-colors hover:border-[var(--accent)]"
            >
              {slotB ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={slotB.renderedDataUrl}
                    alt={slotB.name}
                    className="mb-3 max-h-44 max-w-full rounded-[6px] border border-[var(--border)] object-contain"
                  />
                  <span className="text-[13px] font-medium text-[var(--text)]">
                    B · {slotB.name}
                  </span>
                  <span className="mt-0.5 text-[12px] text-[var(--text-subtle)]">
                    Click to replace
                  </span>
                </>
              ) : (
                <>
                  <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                    <FileUp size={18} strokeWidth={1.6} />
                  </div>
                  <p className="text-[14px] font-medium text-[var(--text)]">
                    {loadingSlot === 'B' ? 'Loading…' : 'File B (Revised)'}
                  </p>
                  <p className="mt-1 text-[12px] text-[var(--text-muted)]">
                    Drop a PDF or image, or click to select
                  </p>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="flex max-h-full max-w-full items-center justify-center">
            {mode === 'slider' && slotA && slotB && (
              <div
                ref={sliderContainerRef}
                onPointerDown={handleSliderPointerDown}
                onPointerMove={handleSliderPointerMove}
                onPointerUp={handleSliderPointerUp}
                onPointerCancel={handleSliderPointerUp}
                className="relative max-h-[calc(100vh-170px)] select-none overflow-hidden rounded-[6px] border border-[var(--border)] bg-white touch-none cursor-ew-resize"
                style={{ boxShadow: 'var(--shadow-page)' }}
              >
                {/* Base image B (right side) */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={slotB.renderedDataUrl}
                  alt="File B"
                  draggable={false}
                  className="block max-h-[calc(100vh-174px)] max-w-[calc(100vw-80px)] object-contain"
                />

                {/* Clipped image A (left side) */}
                <div
                  className="pointer-events-none absolute inset-0 overflow-hidden"
                  style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={slotA.renderedDataUrl}
                    alt="File A"
                    draggable={false}
                    className="h-full w-full object-fill"
                  />
                </div>

                {/* Divider line + handle */}
                <div
                  className="pointer-events-none absolute bottom-0 top-0 w-[2px] bg-[var(--accent)]"
                  style={{ left: `${sliderPos}%` }}
                >
                  <div className="absolute left-1/2 top-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white bg-[var(--accent)] text-white shadow">
                    <ArrowLeftRight size={14} strokeWidth={1.8} />
                  </div>
                </div>

                {/* Labels */}
                <span className="pointer-events-none absolute left-3 top-3 rounded-[5px] bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white">
                  A · Original
                </span>
                <span className="pointer-events-none absolute right-3 top-3 rounded-[5px] bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white">
                  B · Revised
                </span>
              </div>
            )}

            {mode === 'diff' && (
              <div
                className="relative overflow-hidden rounded-[6px] border border-[var(--border)] bg-white"
                style={{ boxShadow: 'var(--shadow-page)' }}
              >
                {diffStats?.diffDataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={diffStats.diffDataUrl}
                    alt="Pixel difference map"
                    className="block max-h-[calc(100vh-174px)] max-w-[calc(100vw-80px)] object-contain"
                  />
                ) : (
                  <div className="flex h-64 w-96 items-center justify-center text-[13px] text-[var(--text-muted)]">
                    Computing pixel diff…
                  </div>
                )}
                <canvas ref={diffCanvasRef} className="hidden" />
              </div>
            )}

            {mode === 'overlay' && slotA && slotB && (
              <div
                className="relative overflow-hidden rounded-[6px] border border-[var(--border)] bg-white"
                style={{ boxShadow: 'var(--shadow-page)' }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={slotA.renderedDataUrl}
                  alt="File A"
                  className="block max-h-[calc(100vh-174px)] max-w-[calc(100vw-80px)] object-contain"
                />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={slotB.renderedDataUrl}
                  alt="File B overlay"
                  className="pointer-events-none absolute inset-0 h-full w-full object-fill"
                  style={{ opacity: overlayOpacity / 100 }}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
