'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useEditorStore } from '@/store/editorStore';
import { generateId, getVisualPageSize } from '@/lib/coordinates';
import { PdfPageItem } from '@/components/editor/PdfPageItem';

interface DocumentViewerProps {
  scrollToPageRef: React.MutableRefObject<((pageIndex: number) => void) | null>;
}

export function DocumentViewer({ scrollToPageRef }: DocumentViewerProps) {
  const [scrollContainer, setScrollContainer] = useState<HTMLDivElement | null>(
    null
  );
  const pageElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const lastDocSessionRef = useRef<number>(-1);

  const docSessionId = useEditorStore((s) => s.docSessionId);
  const pages = useEditorStore((s) => s.pages);
  const zoom = useEditorStore((s) => s.zoom);
  const zoomMode = useEditorStore((s) => s.zoomMode);
  const currentPageIndex = useEditorStore((s) => s.currentPageIndex);
  const pendingImage = useEditorStore((s) => s.pendingImage);
  const pendingSignature = useEditorStore((s) => s.pendingSignature);
  const setZoom = useEditorStore((s) => s.setZoom);
  const setCurrentPageIndex = useEditorStore((s) => s.setCurrentPageIndex);
  const setPendingImage = useEditorStore((s) => s.setPendingImage);
  const setPendingSignature = useEditorStore((s) => s.setPendingSignature);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const addAnnotation = useEditorStore((s) => s.addAnnotation);
  const selectAnnotation = useEditorStore((s) => s.selectAnnotation);

  const registerPageRef = useCallback(
    (pageId: string, el: HTMLDivElement | null) => {
      if (el) pageElementsRef.current.set(pageId, el);
      else pageElementsRef.current.delete(pageId);
    },
    []
  );

  // Expose imperative scrollToPage using direct scrollTop math (never scrolls outer window/iframe!)
  useEffect(() => {
    scrollToPageRef.current = (index: number) => {
      const targetPage = pages[index];
      if (!targetPage || !scrollContainer) return;
      const el = pageElementsRef.current.get(targetPage.id);
      if (el) {
        const containerRect = scrollContainer.getBoundingClientRect();
        const elRect = el.getBoundingClientRect();
        const targetTop =
          scrollContainer.scrollTop + (elRect.top - containerRect.top) - 24;
        scrollContainer.scrollTo({
          top: Math.max(0, targetTop),
          behavior: 'smooth',
        });
        setCurrentPageIndex(index);
      }
    };
    return () => {
      scrollToPageRef.current = null;
    };
  }, [pages, scrollContainer, scrollToPageRef, setCurrentPageIndex]);

  // Compute fit zoom ONLY on explicit zoomMode change, document load, or browser window resize
  // (NEVER when PropertiesPanel slides open/closed while switching tools, so the page never jumps!)
  const recomputeFitZoom = useCallback(() => {
    if (!scrollContainer) return;
    const state = useEditorStore.getState();
    if (state.pages.length === 0 || state.zoomMode === 'custom') return;

    const refPage = state.pages[state.currentPageIndex] ?? state.pages[0];
    const { width: pageW, height: pageH } = getVisualPageSize(refPage);

    const paddingX = 64;
    const paddingY = 56;
    const availW = Math.max(240, scrollContainer.clientWidth - paddingX);
    const availH = Math.max(240, scrollContainer.clientHeight - paddingY);

    let nextZoom = 1;
    if (state.zoomMode === 'fit-width') {
      nextZoom = availW / pageW;
    } else if (state.zoomMode === 'fit-page') {
      nextZoom = Math.min(availW / pageW, availH / pageH);
    }

    const clamped = Math.max(0.25, Math.min(4, Number(nextZoom.toFixed(3))));
    if (Math.abs(clamped - state.zoom) > 0.015) {
      setZoom(clamped, state.zoomMode);
    }
  }, [scrollContainer, setZoom]);

  // Trigger fit zoom when zoomMode changes or a brand-new document loads
  useEffect(() => {
    if (!scrollContainer) return;
    const isNewDoc = docSessionId !== lastDocSessionRef.current;
    if (isNewDoc) {
      lastDocSessionRef.current = docSessionId;
      scrollContainer.scrollTo({ top: 0, behavior: 'auto' });
    }
    recomputeFitZoom();
  }, [scrollContainer, docSessionId, zoomMode, recomputeFitZoom]);

  // Recompute fit zoom only on browser window resize (not contextual panel toggles)
  useEffect(() => {
    if (!scrollContainer) return;
    const onResize = () => recomputeFitZoom();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [scrollContainer, recomputeFitZoom]);

  // Track active page while scrolling
  useEffect(() => {
    if (!scrollContainer) return;

    let rafId = 0;
    const onScroll = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const containerRect = scrollContainer.getBoundingClientRect();
        const midY = containerRect.top + containerRect.height * 0.4;
        let closestIndex = 0;
        let closestEdgeDist = Infinity;
        let closestCenterDist = Infinity;

        pages.forEach((p, idx) => {
          const el = pageElementsRef.current.get(p.id);
          if (!el) return;
          const r = el.getBoundingClientRect();
          const edgeDist =
            midY < r.top ? r.top - midY : midY > r.bottom ? midY - r.bottom : 0;
          const centerDist = Math.abs(r.top + r.height / 2 - midY);
          if (
            edgeDist < closestEdgeDist ||
            (edgeDist === closestEdgeDist && centerDist < closestCenterDist)
          ) {
            closestEdgeDist = edgeDist;
            closestCenterDist = centerDist;
            closestIndex = idx;
          }
        });

        setCurrentPageIndex(closestIndex);
      });
    };

    scrollContainer.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(rafId);
      scrollContainer.removeEventListener('scroll', onScroll);
    };
  }, [scrollContainer, pages, setCurrentPageIndex]);

  // Ctrl / Cmd + Wheel zoom
  useEffect(() => {
    if (!scrollContainer) return;

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const current = useEditorStore.getState().zoom;
        const factor = e.deltaY < 0 ? 1.1 : 0.9;
        setZoom(current * factor, 'custom');
      }
    };

    scrollContainer.addEventListener('wheel', onWheel, { passive: false });
    return () => scrollContainer.removeEventListener('wheel', onWheel);
  }, [scrollContainer, setZoom]);

  const handlePlaceCenteredOnCurrentPage = () => {
    const targetPage = pages[currentPageIndex] ?? pages[0];
    if (!targetPage) return;
    const { width: pageW, height: pageH } = getVisualPageSize(targetPage);

    if (pendingSignature) {
      const targetW = Math.min(180, pageW * 0.35);
      const ratio =
        pendingSignature.naturalWidth /
        Math.max(1, pendingSignature.naturalHeight);
      const w = targetW;
      const h = Math.max(24, w / ratio);
      const id = generateId();
      addAnnotation(
        {
          id,
          pageId: targetPage.id,
          type: 'signature',
          x: (pageW - w) / 2,
          y: (pageH - h) / 2,
          width: w,
          height: h,
          rotation: 0,
          opacity: 1,
          dataUrl: pendingSignature.dataUrl,
          label: pendingSignature.label,
          naturalWidth: pendingSignature.naturalWidth,
          naturalHeight: pendingSignature.naturalHeight,
          inkColor: pendingSignature.inkColor,
        },
        true
      );
      setPendingSignature(null);
      setActiveTool('select');
      selectAnnotation(id);
      return;
    }

    if (pendingImage) {
      const maxW = Math.min(240, pageW * 0.45);
      const ratio =
        pendingImage.naturalWidth / Math.max(1, pendingImage.naturalHeight);
      const w = Math.min(maxW, pendingImage.naturalWidth);
      const h = Math.max(24, w / ratio);
      const id = generateId();
      addAnnotation(
        {
          id,
          pageId: targetPage.id,
          type: 'image',
          x: (pageW - w) / 2,
          y: (pageH - h) / 2,
          width: w,
          height: h,
          rotation: 0,
          opacity: 1,
          dataUrl: pendingImage.dataUrl,
          mimeType: pendingImage.mimeType,
          naturalWidth: pendingImage.naturalWidth,
          naturalHeight: pendingImage.naturalHeight,
        },
        true
      );
      setPendingImage(null);
      setActiveTool('select');
      selectAnnotation(id);
    }
  };

  const placementBanner = pendingSignature
    ? 'Click anywhere on a page to place your signature'
    : pendingImage
      ? 'Click anywhere on a page to place your image'
      : null;

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden bg-[var(--bg)]">
      {placementBanner && (
        <div className="z-20 flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-4 py-1.5 text-[12px] text-[var(--text)]">
          <span>{placementBanner}</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handlePlaceCenteredOnCurrentPage}
              className="rounded-[6px] bg-[var(--accent)] px-2.5 py-1 text-[12px] font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
            >
              Place on page {currentPageIndex + 1}
            </button>
            <button
              type="button"
              onClick={() => {
                setPendingImage(null);
                setPendingSignature(null);
                setActiveTool('select');
              }}
              className="rounded-[6px] px-2 py-1 text-[12px] font-medium text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div
        ref={setScrollContainer}
        style={{ overflowAnchor: 'none' }}
        className="flex-1 overflow-auto px-8 py-7"
      >
        <div className="mx-auto flex w-fit flex-col items-center gap-6">
          {pages.map((page, index) => (
            <PdfPageItem
              key={page.id}
              page={page}
              pageIndex={index}
              zoom={zoom}
              scrollRoot={scrollContainer}
              registerRef={registerPageRef}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
