'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  FolderOpen,
  Images,
  Layers,
  Minus,
  Plus,
  QrCode,
  Redo2,
  Settings,
  SplitSquareHorizontal,
  Undo2,
  Wrench,
} from 'lucide-react';
import { useEditorStore } from '@/store/editorStore';
import { Tooltip } from '@/components/ui/Tooltip';
import type { UtilityWorkspace } from '@/components/editor/EmptyState';

const ZOOM_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

interface TopBarProps {
  onOpenNewFile: () => void;
  onJumpToPage: (index: number) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onOpenWorkspace: (workspace: UtilityWorkspace) => void;
}

export function TopBar({
  onOpenNewFile,
  onJumpToPage,
  onZoomIn,
  onZoomOut,
  onOpenWorkspace,
}: TopBarProps) {
  const fileName = useEditorStore((s) => s.fileName);
  const pagesCount = useEditorStore((s) => s.pages.length);
  const currentPageIndex = useEditorStore((s) => s.currentPageIndex);
  const zoom = useEditorStore((s) => s.zoom);
  const zoomMode = useEditorStore((s) => s.zoomMode);
  const canUndo = useEditorStore((s) => s.past.length > 0);
  const canRedo = useEditorStore((s) => s.future.length > 0);

  const setFileName = useEditorStore((s) => s.setFileName);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const setZoom = useEditorStore((s) => s.setZoom);
  const setZoomMode = useEditorStore((s) => s.setZoomMode);
  const setSettingsOpen = useEditorStore((s) => s.setSettingsOpen);
  const setExportModalOpen = useEditorStore((s) => s.setExportModalOpen);
  const closeDocument = useEditorStore((s) => s.closeDocument);

  const [draftPageInput, setDraftPageInput] = useState<string | null>(null);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const zoomMenuRef = useRef<HTMLDivElement>(null);
  const toolsMenuRef = useRef<HTMLDivElement>(null);

  const pageInput = draftPageInput ?? String(currentPageIndex + 1);

  useEffect(() => {
    if (!zoomMenuOpen && !toolsMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (
        zoomMenuRef.current &&
        !zoomMenuRef.current.contains(e.target as Node)
      ) {
        setZoomMenuOpen(false);
      }
      if (
        toolsMenuRef.current &&
        !toolsMenuRef.current.contains(e.target as Node)
      ) {
        setToolsMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [zoomMenuOpen, toolsMenuOpen]);

  const commitPageJump = () => {
    const num = parseInt(pageInput, 10);
    if (!Number.isNaN(num) && num >= 1 && num <= pagesCount) {
      onJumpToPage(num - 1);
    }
    setDraftPageInput(null);
  };

  return (
    <header className="z-30 flex h-12 shrink-0 items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--surface)] px-3">
      {/* Left: Brand & File Name */}
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={closeDocument}
          title="Close document"
          className="flex shrink-0 items-center gap-2 rounded-[6px] px-1.5 py-1 text-[14px] font-semibold tracking-tight text-[var(--text)] transition-colors hover:bg-[var(--surface-hover)]"
        >
          <span
            aria-hidden="true"
            className="flex h-5 w-5 items-center justify-center rounded-[5px] bg-[var(--accent)] text-[11px] font-semibold text-white"
          >
            F
          </span>
          <span className="whitespace-nowrap">Folio</span>
        </button>

        <span
          aria-hidden="true"
          className="h-4 w-[1px] shrink-0 bg-[var(--border)]"
        />

        {editingName ? (
          <input
            autoFocus
            type="text"
            value={fileName}
            aria-label="Document file name"
            onChange={(e) => setFileName(e.target.value)}
            onBlur={() => setEditingName(false)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape') {
                setEditingName(false);
              }
            }}
            className="h-7 w-44 rounded-[6px] border border-[var(--accent)] bg-[var(--surface-subtle)] px-2 text-[13px] font-medium text-[var(--text)] outline-none"
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditingName(true)}
            title="Click to rename file"
            className="max-w-[200px] truncate rounded-[6px] px-2 py-1 text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-hover)]"
          >
            {fileName || 'Untitled.pdf'}
          </button>
        )}

        <Tooltip label="Open PDF or image" side="bottom">
          <button
            type="button"
            onClick={onOpenNewFile}
            aria-label="Open PDF or image file"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
          >
            <FolderOpen size={15} strokeWidth={1.6} />
          </button>
        </Tooltip>
      </div>

      {/* Center: Undo/Redo, Page Indicator, Zoom */}
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-0.5">
          <Tooltip label="Undo" shortcut="Ctrl+Z" side="bottom">
            <button
              type="button"
              disabled={!canUndo}
              onClick={undo}
              aria-label="Undo"
              className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)] disabled:pointer-events-none disabled:opacity-35"
            >
              <Undo2 size={15} strokeWidth={1.6} />
            </button>
          </Tooltip>
          <Tooltip label="Redo" shortcut="Ctrl+Shift+Z" side="bottom">
            <button
              type="button"
              disabled={!canRedo}
              onClick={redo}
              aria-label="Redo"
              className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)] disabled:pointer-events-none disabled:opacity-35"
            >
              <Redo2 size={15} strokeWidth={1.6} />
            </button>
          </Tooltip>
        </div>

        <span
          aria-hidden="true"
          className="h-4 w-[1px] shrink-0 bg-[var(--border)]"
        />

        {/* Page indicator */}
        <div className="flex items-center gap-1 text-[12px] text-[var(--text-muted)] tabular-nums">
          <input
            type="text"
            inputMode="numeric"
            aria-label="Current page"
            value={pageInput}
            onChange={(e) =>
              setDraftPageInput(e.target.value.replace(/[^\d]/g, ''))
            }
            onBlur={commitPageJump}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitPageJump();
                e.currentTarget.blur();
              }
            }}
            className="h-7 w-10 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] text-center text-[12px] font-medium text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          <span className="select-none text-[var(--text-subtle)]">/</span>
          <span className="min-w-[16px] select-none font-medium">
            {pagesCount}
          </span>
        </div>

        <span
          aria-hidden="true"
          className="h-4 w-[1px] shrink-0 bg-[var(--border)]"
        />

        {/* Zoom controls */}
        <div className="flex items-center gap-0.5">
          <Tooltip label="Zoom out" shortcut="Ctrl+-" side="bottom">
            <button
              type="button"
              onClick={onZoomOut}
              disabled={zoom <= 0.25}
              aria-label="Zoom out"
              className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)] disabled:pointer-events-none disabled:opacity-35"
            >
              <Minus size={14} strokeWidth={1.6} />
            </button>
          </Tooltip>

          <div ref={zoomMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setZoomMenuOpen((v) => !v)}
              aria-label="Zoom options"
              aria-expanded={zoomMenuOpen}
              className="flex h-7 min-w-[66px] items-center justify-center gap-1 rounded-[6px] px-2 text-[12px] font-medium text-[var(--text)] tabular-nums transition-colors hover:bg-[var(--surface-hover)]"
            >
              <span>{Math.round(zoom * 100)}%</span>
              <ChevronDown size={12} strokeWidth={1.6} className="text-[var(--text-subtle)]" />
            </button>

            {zoomMenuOpen && (
              <div
                className="absolute left-1/2 top-full z-50 mt-1.5 w-36 -translate-x-1/2 rounded-[10px] border border-[var(--border)] bg-[var(--surface-elevated)] p-1"
                style={{ boxShadow: 'var(--shadow-popover)' }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setZoomMode('fit-width');
                    setZoomMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-[6px] px-2.5 py-1.5 text-left text-[12px] font-medium transition-colors ${
                    zoomMode === 'fit-width'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--text)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  <span>Fit width</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoomMode('fit-page');
                    setZoomMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-[6px] px-2.5 py-1.5 text-left text-[12px] font-medium transition-colors ${
                    zoomMode === 'fit-page'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--text)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  <span>Fit page</span>
                </button>
                <div className="my-1 h-[1px] bg-[var(--border)]" />
                {ZOOM_PRESETS.map((preset) => {
                  const isCurrent =
                    zoomMode === 'custom' && Math.abs(zoom - preset) < 0.01;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setZoom(preset, 'custom');
                        setZoomMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-[6px] px-2.5 py-1 text-left text-[12px] tabular-nums transition-colors ${
                        isCurrent
                          ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                          : 'text-[var(--text)] hover:bg-[var(--surface-hover)]'
                      }`}
                    >
                      <span>{Math.round(preset * 100)}%</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <Tooltip label="Zoom in" shortcut="Ctrl++" side="bottom">
            <button
              type="button"
              onClick={onZoomIn}
              disabled={zoom >= 4}
              aria-label="Zoom in"
              className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)] disabled:pointer-events-none disabled:opacity-35"
            >
              <Plus size={14} strokeWidth={1.6} />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Right: Tools menu, Settings & Export CTA */}
      <div className="flex shrink-0 items-center gap-1.5">
        <div ref={toolsMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setToolsMenuOpen((v) => !v)}
            aria-label="Workspace tools"
            aria-expanded={toolsMenuOpen}
            className="flex h-8 items-center gap-1.5 rounded-[6px] px-2 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
          >
            <Wrench size={14} strokeWidth={1.6} />
            <span className="hidden sm:inline">Utilities</span>
            <ChevronDown size={12} strokeWidth={1.6} />
          </button>

          {toolsMenuOpen && (
            <div
              className="absolute right-0 top-full z-50 mt-1.5 w-48 rounded-[10px] border border-[var(--border)] bg-[var(--surface-elevated)] p-1"
              style={{ boxShadow: 'var(--shadow-popover)' }}
            >
              <button
                type="button"
                onClick={() => {
                  setToolsMenuOpen(false);
                  onOpenWorkspace('qr');
                }}
                className="flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[12px] font-medium text-[var(--text)] hover:bg-[var(--surface-hover)]"
              >
                <QrCode size={14} strokeWidth={1.6} className="text-[var(--text-muted)]" />
                <span>QR Code Studio</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setToolsMenuOpen(false);
                  onOpenWorkspace('stitch');
                }}
                className="flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[12px] font-medium text-[var(--text)] hover:bg-[var(--surface-hover)]"
              >
                <Layers size={14} strokeWidth={1.6} className="text-[var(--text-muted)]" />
                <span>Images to PDF / Stitch</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setToolsMenuOpen(false);
                  onOpenWorkspace('batch');
                }}
                className="flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[12px] font-medium text-[var(--text)] hover:bg-[var(--surface-hover)]"
              >
                <Images size={14} strokeWidth={1.6} className="text-[var(--text-muted)]" />
                <span>Batch Image Processor</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setToolsMenuOpen(false);
                  onOpenWorkspace('compare');
                }}
                className="flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[12px] font-medium text-[var(--text)] hover:bg-[var(--surface-hover)]"
              >
                <SplitSquareHorizontal
                  size={14}
                  strokeWidth={1.6}
                  className="text-[var(--text-muted)]"
                />
                <span>Visual Compare</span>
              </button>
            </div>
          )}
        </div>

        <Tooltip label="Settings" side="bottom">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Open settings"
            className="flex h-8 w-8 items-center justify-center rounded-[6px] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
          >
            <Settings size={16} strokeWidth={1.6} />
          </button>
        </Tooltip>

        <button
          type="button"
          onClick={() => setExportModalOpen(true)}
          className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-[6px] bg-[var(--accent)] px-3 text-[13px] font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
        >
          <Download size={14} strokeWidth={1.7} />
          <span>Export</span>
        </button>
      </div>
    </header>
  );
}
