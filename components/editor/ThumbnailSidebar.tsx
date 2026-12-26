'use client';

import { useEffect, useRef, useState, type DragEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Copy,
  FilePlus2,
  Files,
  RotateCcw,
  RotateCw,
  Scissors,
  Trash2,
} from 'lucide-react';
import type { PageModel } from '@/store/types';
import { useEditorStore } from '@/store/editorStore';
import { getVisualPageSize } from '@/lib/coordinates';
import { renderPageToCanvas } from '@/lib/pdfDocumentManager';
import { exportEditedPdf, triggerPdfDownload } from '@/lib/pdfExport';

interface ThumbnailSidebarProps {
  onSelectPage: (index: number) => void;
  onMergePdf: () => void;
}

export function ThumbnailSidebar({
  onSelectPage,
  onMergePdf,
}: ThumbnailSidebarProps) {
  const sidebarOpen = useEditorStore((s) => s.sidebarOpen);
  const pages = useEditorStore((s) => s.pages);
  const annotations = useEditorStore((s) => s.annotations);
  const formFields = useEditorStore((s) => s.formFields);
  const formValues = useEditorStore((s) => s.formValues);
  const fileName = useEditorStore((s) => s.fileName);
  const currentPageIndex = useEditorStore((s) => s.currentPageIndex);
  const selectedPageIds = useEditorStore((s) => s.selectedPageIds);

  const reorderPages = useEditorStore((s) => s.reorderPages);
  const rotatePage = useEditorStore((s) => s.rotatePage);
  const rotateSelectedPages = useEditorStore((s) => s.rotateSelectedPages);
  const duplicatePage = useEditorStore((s) => s.duplicatePage);
  const deletePage = useEditorStore((s) => s.deletePage);
  const deleteSelectedPages = useEditorStore((s) => s.deleteSelectedPages);
  const insertBlankPage = useEditorStore((s) => s.insertBlankPage);
  const togglePageSelection = useEditorStore((s) => s.togglePageSelection);
  const selectAllPages = useEditorStore((s) => s.selectAllPages);
  const clearPageSelection = useEditorStore((s) => s.clearPageSelection);
  const setNotice = useEditorStore((s) => s.setNotice);

  const [listScrollRoot, setListScrollRoot] = useState<HTMLDivElement | null>(
    null
  );
  const [dragFromIndex, setDragFromIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [extracting, setExtracting] = useState(false);

  const handleExtractPages = async () => {
    const targetIds =
      selectedPageIds.length > 0
        ? selectedPageIds
        : pages[currentPageIndex]
          ? [pages[currentPageIndex].id]
          : [];
    if (targetIds.length === 0) return;

    setExtracting(true);
    try {
      const bytes = await exportEditedPdf({
        pages,
        annotations,
        formFields,
        formValues,
        pageIdsSubset: targetIds,
      });
      const baseName = fileName.replace(/\.pdf$/i, '') || 'document';
      const pageNum = pages.findIndex((p) => p.id === targetIds[0]) + 1;
      const suffix =
        targetIds.length === 1
          ? `-page-${pageNum}`
          : `-extracted-${targetIds.length}p`;
      const outFileName = `${baseName}${suffix}.pdf`;
      triggerPdfDownload(bytes, outFileName);
      setNotice(
        targetIds.length === 1
          ? `Extracted page ${pageNum} as ${outFileName}`
          : `Extracted ${targetIds.length} pages as ${outFileName}`
      );
    } catch {
      setNotice('Could not extract selected pages.');
    } finally {
      setExtracting(false);
    }
  };

  return (
    <AnimatePresence initial={false}>
      {sidebarOpen && (
        <motion.aside
          key="thumbnail-sidebar"
          initial={{ opacity: 0, x: -12 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -12 }}
          transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
          aria-label="Page thumbnails"
          className="flex w-[212px] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface)]"
        >
          {/* Sidebar header */}
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-[var(--border)] px-3">
            <div className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--text)]">
              <span>Pages</span>
              <span className="text-[var(--text-subtle)] tabular-nums">
                {pages.length}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {pages.length > 1 && selectedPageIds.length < pages.length && (
                <button
                  type="button"
                  onClick={selectAllPages}
                  className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  Select all
                </button>
              )}
              {selectedPageIds.length > 0 && (
                <button
                  type="button"
                  onClick={clearPageSelection}
                  className="text-[11px] font-medium text-[var(--accent)] hover:underline"
                >
                  Clear ({selectedPageIds.length})
                </button>
              )}
            </div>
          </div>

          {/* Thumbnail list */}
          <div
            ref={setListScrollRoot}
            className="flex-1 space-y-2 overflow-y-auto p-3"
          >
            {pages.map((page, index) => {
              const isCurrent = index === currentPageIndex;
              const isChecked = selectedPageIds.includes(page.id);
              const isDropTarget =
                dragOverIndex === index &&
                dragFromIndex !== null &&
                dragFromIndex !== index;
              const pageRedactions = annotations.filter(
                (a) => a.pageId === page.id && a.type === 'redact'
              ).length;

              return (
                <div
                  key={page.id}
                  draggable
                  onDragStart={(e: DragEvent<HTMLDivElement>) => {
                    setDragFromIndex(index);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', String(index));
                  }}
                  onDragOver={(e: DragEvent<HTMLDivElement>) => {
                    if (dragFromIndex === null) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverIndex !== index) setDragOverIndex(index);
                  }}
                  onDrop={(e: DragEvent<HTMLDivElement>) => {
                    e.preventDefault();
                    if (dragFromIndex !== null && dragFromIndex !== index) {
                      reorderPages(dragFromIndex, index);
                    }
                    setDragFromIndex(null);
                    setDragOverIndex(null);
                  }}
                  onDragEnd={() => {
                    setDragFromIndex(null);
                    setDragOverIndex(null);
                  }}
                  className={`group relative rounded-[8px] p-2 transition-colors ${
                    isCurrent
                      ? 'bg-[var(--accent-soft)]'
                      : 'hover:bg-[var(--surface-subtle)]'
                  } ${
                    isDropTarget
                      ? 'ring-2 ring-[var(--accent)]'
                      : ''
                  }`}
                >
                  {/* Selection checkbox */}
                  <button
                    type="button"
                    aria-label={`Select page ${index + 1}`}
                    aria-pressed={isChecked}
                    onClick={(e) => {
                      e.stopPropagation();
                      togglePageSelection(page.id);
                    }}
                    className={`absolute left-3 top-3 z-10 flex h-4 w-4 items-center justify-center rounded-[4px] border transition-opacity ${
                      isChecked
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-white opacity-100'
                        : 'border-[var(--border-strong)] bg-[var(--surface)] opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    {isChecked && <Check size={11} strokeWidth={2.4} />}
                  </button>

                  {/* Hover quick actions */}
                  <div className="absolute right-2.5 top-2.5 z-10 flex items-center gap-0.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-elevated)] p-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      type="button"
                      title="Rotate 90° counter-clockwise"
                      aria-label={`Rotate page ${index + 1} counter-clockwise`}
                      onClick={(e) => {
                        e.stopPropagation();
                        rotatePage(page.id, 'ccw');
                      }}
                      className="flex h-5 w-5 items-center justify-center rounded-[4px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
                    >
                      <RotateCcw size={11} strokeWidth={1.6} />
                    </button>
                    <button
                      type="button"
                      title="Rotate 90° clockwise"
                      aria-label={`Rotate page ${index + 1} clockwise`}
                      onClick={(e) => {
                        e.stopPropagation();
                        rotatePage(page.id, 'cw');
                      }}
                      className="flex h-5 w-5 items-center justify-center rounded-[4px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
                    >
                      <RotateCw size={11} strokeWidth={1.6} />
                    </button>
                    <button
                      type="button"
                      title="Duplicate page"
                      aria-label={`Duplicate page ${index + 1}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        duplicatePage(page.id);
                      }}
                      className="flex h-5 w-5 items-center justify-center rounded-[4px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
                    >
                      <Copy size={11} strokeWidth={1.6} />
                    </button>
                    <button
                      type="button"
                      disabled={pages.length <= 1}
                      title={
                        pages.length <= 1
                          ? 'Cannot delete the only page'
                          : 'Delete page'
                      }
                      aria-label={`Delete page ${index + 1}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        deletePage(page.id);
                      }}
                      className="flex h-5 w-5 items-center justify-center rounded-[4px] text-[var(--text-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] disabled:pointer-events-none disabled:opacity-30"
                    >
                      <Trash2 size={11} strokeWidth={1.6} />
                    </button>
                  </div>

                  {/* Thumbnail canvas button */}
                  <button
                    type="button"
                    onClick={() => onSelectPage(index)}
                    className="flex w-full flex-col items-center gap-1.5 text-center outline-none"
                  >
                    <ThumbnailCanvas
                      page={page}
                      isCurrent={isCurrent}
                      scrollRoot={listScrollRoot}
                    />
                    <div className="flex items-center gap-1.5 text-[11px] tabular-nums">
                      <span
                        className={
                          isCurrent
                            ? 'font-semibold text-[var(--accent)]'
                            : 'font-medium text-[var(--text-muted)]'
                        }
                      >
                        {index + 1}
                      </span>
                      {pageRedactions > 0 && (
                        <span className="text-[10px] text-[var(--text-subtle)]">
                          · Redacted
                        </span>
                      )}
                    </div>
                  </button>
                </div>
              );
            })}
          </div>

          {/* Page management action footer */}
          <div className="shrink-0 space-y-1.5 border-t border-[var(--border)] p-2.5">
            {selectedPageIds.length > 0 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={extracting}
                  onClick={handleExtractPages}
                  className="flex h-7 flex-1 items-center justify-center gap-1.5 rounded-[6px] bg-[var(--accent)] px-2 text-[12px] font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  <Scissors size={13} strokeWidth={1.6} />
                  <span>Extract ({selectedPageIds.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => rotateSelectedPages('cw')}
                  title="Rotate selected pages 90° clockwise"
                  aria-label="Rotate selected pages"
                  className="flex h-7 w-7 items-center justify-center rounded-[6px] border border-[var(--border)] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
                >
                  <RotateCw size={13} strokeWidth={1.6} />
                </button>
                <button
                  type="button"
                  disabled={selectedPageIds.length >= pages.length}
                  onClick={deleteSelectedPages}
                  title={
                    selectedPageIds.length >= pages.length
                      ? 'Keep at least one page'
                      : 'Delete selected pages'
                  }
                  aria-label="Delete selected pages"
                  className="flex h-7 w-7 items-center justify-center rounded-[6px] border border-[var(--border)] text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)] disabled:pointer-events-none disabled:opacity-35"
                >
                  <Trash2 size={13} strokeWidth={1.6} />
                </button>
              </div>
            )}

            <div className="grid grid-cols-3 gap-1">
              <button
                type="button"
                onClick={() => insertBlankPage(currentPageIndex)}
                title="Insert blank page after current"
                className="flex h-7 items-center justify-center gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-1.5 text-[11px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-hover)]"
              >
                <FilePlus2 size={13} strokeWidth={1.6} />
                <span>Blank</span>
              </button>
              <button
                type="button"
                onClick={onMergePdf}
                title="Merge another PDF"
                className="flex h-7 items-center justify-center gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-1.5 text-[11px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-hover)]"
              >
                <Files size={13} strokeWidth={1.6} />
                <span>Merge</span>
              </button>
              <button
                type="button"
                disabled={extracting}
                onClick={handleExtractPages}
                title={
                  selectedPageIds.length > 0
                    ? 'Extract selected pages'
                    : 'Extract current page'
                }
                className="flex h-7 items-center justify-center gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-1.5 text-[11px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-50"
              >
                <Scissors size={13} strokeWidth={1.6} />
                <span>Split</span>
              </button>
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

function ThumbnailCanvas({
  page,
  isCurrent,
  scrollRoot,
}: {
  page: PageModel;
  isCurrent: boolean;
  scrollRoot: HTMLDivElement | null;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);

  const { width, height } = getVisualPageSize(page);
  const maxThumbW = 148;
  const maxThumbH = 186;
  const scale = Math.min(maxThumbW / width, maxThumbH / height);
  const thumbW = Math.max(40, Math.round(width * scale));
  const thumbH = Math.max(40, Math.round(height * scale));

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
        }
      },
      { root: scrollRoot, rootMargin: '250px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [scrollRoot]);

  useEffect(() => {
    if (!visible || !canvasRef.current) return;
    renderPageToCanvas(page, canvasRef.current, scale, { maxDpr: 1.5 }).catch(
      () => {}
    );
  }, [visible, page, scale]);

  return (
    <div
      ref={wrapRef}
      style={{ width: thumbW, height: thumbH }}
      className={`overflow-hidden rounded-[4px] border bg-white ${
        isCurrent
          ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]'
          : 'border-[var(--border)]'
      }`}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}
