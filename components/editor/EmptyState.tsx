'use client';

import { useState, type DragEvent } from 'react';
import {
  AlertCircle,
  FileText,
  FileUp,
  Images,
  Layers,
  QrCode,
  Settings,
  SplitSquareHorizontal,
} from 'lucide-react';
import { useEditorStore } from '@/store/editorStore';

export type UtilityWorkspace = 'batch' | 'compare' | 'stitch' | 'qr';

interface EmptyStateProps {
  onFilesSelected: (files: File[]) => void;
  onCreateBlank: () => void;
  onChooseFileClick: () => void;
  onOpenWorkspace: (workspace: UtilityWorkspace) => void;
  loading: boolean;
  errorMessage: string | null;
  onClearError: () => void;
}

export function EmptyState({
  onFilesSelected,
  onCreateBlank,
  onChooseFileClick,
  onOpenWorkspace,
  loading,
  errorMessage,
  onClearError,
}: EmptyStateProps) {
  const [dragging, setDragging] = useState(false);
  const setSettingsOpen = useEditorStore((s) => s.setSettingsOpen);

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!dragging) setDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) {
      onClearError();
      onFilesSelected(files);
    }
  };

  return (
    <div className="flex h-full flex-col bg-[var(--bg)]">
      {/* Slim header */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-4">
        <div className="flex items-center gap-2 text-[14px] font-semibold tracking-tight text-[var(--text)]">
          <span
            aria-hidden="true"
            className="flex h-5 w-5 items-center justify-center rounded-[5px] bg-[var(--accent)] text-[11px] font-semibold text-white"
          >
            F
          </span>
          <span>Folio</span>
        </div>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          aria-label="Open settings"
          className="flex h-8 w-8 items-center justify-center rounded-[6px] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
        >
          <Settings size={16} strokeWidth={1.6} />
        </button>
      </header>

      {/* Centered drop zone + quiet utility strip */}
      <main
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className="flex flex-1 flex-col items-center justify-center p-6"
      >
        <div
          className={`w-full max-w-[480px] rounded-[10px] border bg-[var(--surface)] p-8 text-center transition-colors duration-150 ${
            dragging
              ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
              : 'border-[var(--border)]'
          }`}
        >
          <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
            <FileUp size={20} strokeWidth={1.5} />
          </div>

          <h1 className="text-[16px] font-medium text-[var(--text)]">
            {loading ? 'Opening file...' : 'Open a PDF or image'}
          </h1>
          <p className="mt-1.5 text-[13px] text-[var(--text-muted)]">
            Drop a PDF, photo, or multiple images here to edit, redact, convert, or compress.
          </p>

          <div className="mt-6 flex items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={loading}
              onClick={onChooseFileClick}
              className="flex h-9 items-center gap-2 whitespace-nowrap rounded-[6px] bg-[var(--accent)] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              <FileUp size={15} strokeWidth={1.7} />
              <span>Choose file</span>
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={onCreateBlank}
              className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-50"
            >
              <FileText size={14} strokeWidth={1.6} />
              <span>Blank PDF</span>
            </button>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2 rounded-[6px] border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3 py-2.5 text-left text-[12px] text-[var(--danger)]"
            >
              <AlertCircle
                size={15}
                strokeWidth={1.7}
                className="mt-0.5 shrink-0"
              />
              <span>{errorMessage}</span>
            </div>
          )}

          <p className="mt-6 text-[12px] text-[var(--text-subtle)]">
            100% client-side. Nothing is uploaded and files clear when this tab closes.
          </p>
        </div>

        {/* Local utilities strip */}
        <div className="mt-4 grid w-full max-w-[480px] grid-cols-2 gap-2 sm:grid-cols-4">
          <button
            type="button"
            onClick={() => onOpenWorkspace('stitch')}
            className="flex flex-col items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-3 text-center transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)]"
          >
            <Layers size={16} strokeWidth={1.6} className="text-[var(--text-muted)]" />
            <span className="text-[12px] font-medium text-[var(--text)]">
              Images to PDF
            </span>
          </button>

          <button
            type="button"
            onClick={() => onOpenWorkspace('batch')}
            className="flex flex-col items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-3 text-center transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)]"
          >
            <Images size={16} strokeWidth={1.6} className="text-[var(--text-muted)]" />
            <span className="text-[12px] font-medium text-[var(--text)]">
              Batch Images
            </span>
          </button>

          <button
            type="button"
            onClick={() => onOpenWorkspace('compare')}
            className="flex flex-col items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-3 text-center transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)]"
          >
            <SplitSquareHorizontal
              size={16}
              strokeWidth={1.6}
              className="text-[var(--text-muted)]"
            />
            <span className="text-[12px] font-medium text-[var(--text)]">
              Compare Files
            </span>
          </button>

          <button
            type="button"
            onClick={() => onOpenWorkspace('qr')}
            className="flex flex-col items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-3 text-center transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)]"
          >
            <QrCode size={16} strokeWidth={1.6} className="text-[var(--text-muted)]" />
            <span className="text-[12px] font-medium text-[var(--text)]">
              QR Studio
            </span>
          </button>
        </div>
      </main>
    </div>
  );
}
