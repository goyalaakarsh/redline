'use client';

import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import type { PageModel, SavedSignature } from '@/store/types';
import { useEditorStore } from '@/store/editorStore';
import {
  generateId,
  getVisualPageSize,
  screenToPdfPoint,
} from '@/lib/coordinates';
import {
  cancelCanvasRender,
  renderPageToCanvas,
} from '@/lib/pdfDocumentManager';
import { AnnotationOverlay } from '@/components/editor/AnnotationOverlay';
import { FormOverlay } from '@/components/editor/FormOverlay';

interface PdfPageItemProps {
  page: PageModel;
  pageIndex: number;
  zoom: number;
  scrollRoot: HTMLDivElement | null;
  registerRef: (pageId: string, el: HTMLDivElement | null) => void;
}

export function PdfPageItem({
  page,
  pageIndex,
  zoom,
  scrollRoot,
  registerRef,
}: PdfPageItemProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isNearViewport, setIsNearViewport] = useState(pageIndex < 3);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [isDragOverSig, setIsDragOverSig] = useState(false);

  const annotations = useEditorStore((s) => s.annotations);
  const formFields = useEditorStore((s) => s.formFields);
  const activeTool = useEditorStore((s) => s.activeTool);
  const addAnnotation = useEditorStore((s) => s.addAnnotation);
  const selectAnnotation = useEditorStore((s) => s.selectAnnotation);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const setCurrentPageIndex = useEditorStore((s) => s.setCurrentPageIndex);

  const pageAnnotations = useMemo(
    () => annotations.filter((a) => a.pageId === page.id),
    [annotations, page.id]
  );

  const pageFormFields = useMemo(
    () => formFields.filter((f) => f.pageId === page.id),
    [formFields, page.id]
  );

  const hasPageFormFields = pageFormFields.length > 0;
  const { width: visualW, height: visualH } = getVisualPageSize(page);
  const displayW = Math.round(visualW * zoom);
  const displayH = Math.round(visualH * zoom);

  // Lazy rendering observer scoped directly to the scroll container (iframe-safe!)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    registerRef(page.id, el);

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setIsNearViewport(entry.isIntersecting);
        }
      },
      {
        root: scrollRoot,
        rootMargin: '800px 0px 800px 0px',
        threshold: 0,
      }
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
      registerRef(page.id, null);
    };
  }, [page.id, scrollRoot, registerRef]);

  // Render PDF page canvas when near viewport; release backing buffer when far away
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (!isNearViewport) {
      cancelCanvasRender(canvas);
      // Keep canvas DOM node mounted (prevents scroll-anchoring jumps) while freeing GPU pixels
      canvas.width = 1;
      canvas.height = 1;
      return;
    }

    let active = true;
    renderPageToCanvas(page, canvas, zoom)
      .then((ok) => {
        if (active && ok) {
          setRenderError(null);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        const message =
          err instanceof Error ? err.message : 'Failed to render page.';
        setRenderError(message);
      });

    return () => {
      active = false;
      cancelCanvasRender(canvas);
    };
  }, [
    isNearViewport,
    page,
    page.id,
    page.sourceId,
    page.sourcePageIndex,
    page.rotation,
    page.baseRotation,
    zoom,
    retryCount,
  ]);

  // Allow dragging a saved signature directly onto any page
  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer.types.includes('application/x-folio-signature')) {
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'copy';
      if (!isDragOverSig) setIsDragOverSig(true);
    }
  };

  const handleDragLeave = () => {
    if (isDragOverSig) setIsDragOverSig(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    const raw = e.dataTransfer.getData('application/x-folio-signature');
    setIsDragOverSig(false);
    if (!raw || !containerRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      const sig = JSON.parse(raw) as SavedSignature;
      const rect = containerRef.current.getBoundingClientRect();
      const pt = screenToPdfPoint(e.clientX, e.clientY, rect, zoom);
      const ratio = sig.width / Math.max(1, sig.height);
      const w = Math.min(180, visualW * 0.35);
      const h = Math.max(24, w / ratio);
      const id = generateId();
      addAnnotation(
        {
          id,
          pageId: page.id,
          type: 'signature',
          x: Math.max(8, Math.min(visualW - w - 8, pt.x - w / 2)),
          y: Math.max(8, Math.min(visualH - h - 8, pt.y - h / 2)),
          width: w,
          height: h,
          rotation: 0,
          opacity: 1,
          dataUrl: sig.dataUrl,
          label: sig.name,
          naturalWidth: sig.width,
          naturalHeight: sig.height,
          inkColor: sig.inkColor,
        },
        true
      );
      setCurrentPageIndex(pageIndex);
      setActiveTool('select');
      selectAnnotation(id);
    } catch {
      // ignore invalid drag payload
    }
  };

  return (
    <div
      ref={containerRef}
      data-page-index={pageIndex}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      style={{
        width: displayW,
        height: displayH,
        boxShadow: 'var(--canvas-page-shadow)',
        isolation: 'isolate',
      }}
      className={`relative shrink-0 bg-white transition-shadow ${
        isDragOverSig ? 'ring-2 ring-[var(--accent)]' : ''
      }`}
    >
      {/* Permanently mounted canvas (backing buffer freed when off-screen) */}
      <canvas
        ref={canvasRef}
        aria-label={`Page ${pageIndex + 1}`}
        className="block h-full w-full"
      />

      {/* Render error fallback */}
      {renderError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/95 p-6 text-center text-[#141416]">
          <p className="text-[13px] font-medium">
            Could not render page {pageIndex + 1}
          </p>
          <p className="max-w-xs text-[12px] text-[#52525B]">{renderError}</p>
          <button
            type="button"
            onClick={() => {
              setRenderError(null);
              setRetryCount((c) => c + 1);
            }}
            className="mt-1 rounded-[6px] bg-[var(--accent)] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[var(--accent-hover)]"
          >
            Retry
          </button>
        </div>
      )}

      {/* AcroForm field layer */}
      <FormOverlay
        fields={pageFormFields}
        pageIndex={pageIndex}
        zoom={zoom}
        isFormToolActive={activeTool === 'form'}
        isInteractive={activeTool === 'form' && hasPageFormFields}
      />

      {/* Non-destructive annotation overlay */}
      <AnnotationOverlay
        page={page}
        pageIndex={pageIndex}
        zoom={zoom}
        annotations={pageAnnotations}
        hasFormFields={hasPageFormFields}
      />
    </div>
  );
}
