'use client';

import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Download,
  ExternalLink,
  ImagePlus,
  Trash2,
} from 'lucide-react';
import {
  buildPdfFromImageDataUrls,
  canvasToBlob,
  loadImageElement,
  stitchImagesToCanvas,
} from '@/lib/imageEngine';
import { triggerPdfDownload } from '@/lib/pdfExport';
import { triggerBlobDownload } from '@/lib/exif';
import { generateId } from '@/lib/coordinates';

interface QueuedImg {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
}

interface StitchAndPdfStudioProps {
  onBack: () => void;
  onOpenPdfBytesInEditor: (bytes: Uint8Array, fileName: string) => Promise<void>;
  onOpenImageInStudio: (file: File) => Promise<void>;
}

export function StitchAndPdfStudio({
  onBack,
  onOpenPdfBytesInEditor,
  onOpenImageInStudio,
}: StitchAndPdfStudioProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<'pdf' | 'stitch'>('pdf');
  const [items, setItems] = useState<QueuedImg[]>([]);

  // Images -> PDF options
  const [pageSize, setPageSize] = useState<'fit' | 'a4' | 'letter'>('a4');
  const [layout, setLayout] = useState<'single' | 'id-2up'>('single');
  const [marginPt, setMarginPt] = useState(24);

  // Stitch options
  const [direction, setDirection] = useState<'vertical' | 'horizontal'>('vertical');
  const [gap, setGap] = useState(8);
  const [padding, setPadding] = useState(16);
  const [matchSize, setMatchSize] = useState(true);
  const [bgColor, setBgColor] = useState('#FFFFFF');

  const [working, setWorking] = useState(false);

  const addFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList).filter((f) =>
      f.type.startsWith('image/') || /\.(png|jpe?g|webp|avif|bmp|gif|svg)$/i.test(f.name)
    );
    const added: QueuedImg[] = [];
    for (const f of incoming) {
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => resolve('');
        reader.readAsDataURL(f);
      });
      if (!dataUrl) continue;
      try {
        const img = await loadImageElement(dataUrl);
        added.push({
          id: generateId(),
          name: f.name,
          dataUrl,
          width: img.naturalWidth || 1,
          height: img.naturalHeight || 1,
        });
      } catch {
        // skip
      }
    }
    if (added.length > 0) {
      setItems((prev) => [...prev, ...added]);
    }
  };

  const moveItem = (idx: number, delta: -1 | 1) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= items.length) return;
    setItems((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const handleBuildPdf = async (openInEditor: boolean) => {
    if (items.length === 0) return;
    setWorking(true);
    try {
      const bytes = await buildPdfFromImageDataUrls(
        items.map((it) => ({
          dataUrl: it.dataUrl,
          width: it.width,
          height: it.height,
        })),
        { pageSize, marginPt, layout }
      );
      const name =
        layout === 'id-2up'
          ? 'id-card-printable.pdf'
          : 'images-combined.pdf';
      if (openInEditor) {
        await onOpenPdfBytesInEditor(bytes, name);
      } else {
        triggerPdfDownload(bytes, name);
      }
    } finally {
      setWorking(false);
    }
  };

  const handleStitch = async (openInEditor: boolean) => {
    if (items.length === 0) return;
    setWorking(true);
    try {
      const canvas = await stitchImagesToCanvas(items, {
        direction,
        gap,
        padding,
        backgroundColor: bgColor,
        matchSize,
      });
      const blob = await canvasToBlob(canvas, 'image/png', 0.95);
      if (openInEditor) {
        const file = new File([blob], 'stitched-image.png', {
          type: 'image/png',
        });
        await onOpenImageInStudio(file);
      } else {
        triggerBlobDownload(blob, 'stitched-image.png');
      }
    } finally {
      setWorking(false);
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
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          if (e.target.files?.length) void addFiles(e.target.files);
          e.target.value = '';
        }}
      />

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
          <div className="flex rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-0.5">
            <button
              type="button"
              onClick={() => setMode('pdf')}
              className={`h-6 rounded-[4px] px-2.5 text-[12px] font-medium ${
                mode === 'pdf'
                  ? 'bg-[var(--surface)] text-[var(--text)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              Images to PDF
            </button>
            <button
              type="button"
              onClick={() => setMode('stitch')}
              className={`h-6 rounded-[4px] px-2.5 text-[12px] font-medium ${
                mode === 'stitch'
                  ? 'bg-[var(--surface)] text-[var(--text)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              Screenshot stitcher
            </button>
          </div>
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
            disabled={items.length === 0 || working}
            onClick={() =>
              mode === 'pdf' ? handleBuildPdf(true) : handleStitch(true)
            }
            className="flex h-8 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-[12px] font-medium hover:bg-[var(--surface-hover)] disabled:opacity-45"
          >
            <ExternalLink size={13} strokeWidth={1.7} />
            <span>Open in editor</span>
          </button>

          <button
            type="button"
            disabled={items.length === 0 || working}
            onClick={() =>
              mode === 'pdf' ? handleBuildPdf(false) : handleStitch(false)
            }
            className="flex h-8 items-center gap-1.5 rounded-[6px] bg-[var(--accent)] px-3.5 text-[12px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-45"
          >
            <Download size={14} strokeWidth={1.7} />
            <span>
              {working
                ? 'Building...'
                : mode === 'pdf'
                  ? 'Download PDF'
                  : 'Download PNG'}
            </span>
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Image sequence list */}
        <div
          onDragOver={(e: DragEvent<HTMLDivElement>) => e.preventDefault()}
          onDrop={(e: DragEvent<HTMLDivElement>) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length) void addFiles(e.dataTransfer.files);
          }}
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
                {mode === 'pdf'
                  ? 'Drop photos, scans, or ID front & back'
                  : 'Drop screenshots to stitch into one image'}
              </p>
              <p className="mt-1 text-[12px] text-[var(--text-muted)]">
                Reorder them in sequence, then export or open directly in Folio&apos;s editor.
              </p>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="mt-5 h-8 rounded-[6px] bg-[var(--accent)] px-4 text-[12px] font-medium text-white hover:bg-[var(--accent-hover)]"
              >
                Choose images
              </button>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-2">
              {items.map((item, idx) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="w-6 text-center text-[12px] font-medium text-[var(--text-subtle)] tabular-nums">
                      {idx + 1}
                    </span>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.dataUrl}
                      alt={item.name}
                      className="h-12 w-12 shrink-0 rounded-[4px] border border-[var(--border)] object-cover"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-[var(--text)]">
                        {item.name}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                        {item.width} × {item.height} px
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveItem(idx, -1)}
                      aria-label="Move up"
                      className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] disabled:opacity-30"
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      disabled={idx === items.length - 1}
                      onClick={() => moveItem(idx, 1)}
                      aria-label="Move down"
                      className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] disabled:opacity-30"
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setItems((prev) => prev.filter((x) => x.id !== item.id))
                      }
                      aria-label="Remove"
                      className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right options */}
        <aside className="flex w-[272px] shrink-0 flex-col gap-4 border-l border-[var(--border)] bg-[var(--surface)] p-4">
          {mode === 'pdf' ? (
            <>
              <div className="space-y-1.5">
                <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                  Layout
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setLayout('single')}
                    className={`rounded-[6px] border p-2 text-left text-[12px] ${
                      layout === 'single'
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                    }`}
                  >
                    <div className="font-medium">1 per page</div>
                    <div className="text-[11px] opacity-75">Standard PDF</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLayout('id-2up')}
                    className={`rounded-[6px] border p-2 text-left text-[12px] ${
                      layout === 'id-2up'
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                    }`}
                  >
                    <div className="font-medium">ID 2-up</div>
                    <div className="text-[11px] opacity-75">Front & back A4</div>
                  </button>
                </div>
              </div>

              {layout === 'single' && (
                <div className="space-y-1.5">
                  <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                    Page size
                  </span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'a4', label: 'A4' },
                        { id: 'letter', label: 'Letter' },
                        { id: 'fit', label: 'Fit image' },
                      ] as const
                    ).map((sz) => (
                      <button
                        key={sz.id}
                        type="button"
                        onClick={() => setPageSize(sz.id)}
                        className={`h-8 rounded-[6px] border text-[12px] font-medium ${
                          pageSize === sz.id
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                        }`}
                      >
                        {sz.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <div className="flex justify-between text-[12px]">
                  <span className="font-medium text-[var(--text-muted)]">
                    Page margin
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-subtle)]">
                    {marginPt}pt
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={64}
                  step={4}
                  value={marginPt}
                  onChange={(e) => setMarginPt(Number(e.target.value))}
                  className="h-1.5 w-full accent-[#2F6BFF]"
                />
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                  Stitch direction
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDirection('vertical')}
                    className={`h-8 rounded-[6px] border text-[12px] font-medium ${
                      direction === 'vertical'
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                    }`}
                  >
                    Vertical stack
                  </button>
                  <button
                    type="button"
                    onClick={() => setDirection('horizontal')}
                    className={`h-8 rounded-[6px] border text-[12px] font-medium ${
                      direction === 'horizontal'
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                    }`}
                  >
                    Side by side
                  </button>
                </div>
              </div>

              <label className="flex cursor-pointer items-center justify-between text-[12px] text-[var(--text)]">
                <span>Match width / height</span>
                <input
                  type="checkbox"
                  checked={matchSize}
                  onChange={(e) => setMatchSize(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#2F6BFF]"
                />
              </label>

              <div className="space-y-1">
                <div className="flex justify-between text-[12px]">
                  <span className="font-medium text-[var(--text-muted)]">Gap</span>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-subtle)]">
                    {gap}px
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={48}
                  step={2}
                  value={gap}
                  onChange={(e) => setGap(Number(e.target.value))}
                  className="h-1.5 w-full accent-[#2F6BFF]"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[12px]">
                  <span className="font-medium text-[var(--text-muted)]">
                    Outer padding
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-subtle)]">
                    {padding}px
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={64}
                  step={4}
                  value={padding}
                  onChange={(e) => setPadding(Number(e.target.value))}
                  className="h-1.5 w-full accent-[#2F6BFF]"
                />
              </div>

              <div className="space-y-1.5">
                <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                  Background
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {[
                    { hex: '#FFFFFF', label: 'White' },
                    { hex: '#14171F', label: 'Dark' },
                    { hex: 'transparent', label: 'Clear' },
                  ].map((b) => (
                    <button
                      key={b.hex}
                      type="button"
                      onClick={() => setBgColor(b.hex)}
                      className={`h-7 rounded-[6px] border text-[11px] font-medium ${
                        bgColor === b.hex
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
