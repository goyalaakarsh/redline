'use client';

import { useEffect } from 'react';
import { useEditorStore } from '@/store/editorStore';

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return false;
}

export function useKeyboardShortcuts(handlers: {
  enabled?: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  onTriggerImageUpload: () => void;
}) {
  const {
    enabled = true,
    onZoomIn,
    onZoomOut,
    onZoomReset,
    onTriggerImageUpload,
  } = handlers;

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const state = useEditorStore.getState();
      if (!state.isLoaded) return;

      const mod = e.metaKey || e.ctrlKey;
      const typing = isTypingTarget(e.target);

      // Escape closes modals, exits text editing, or returns to select tool
      if (e.key === 'Escape') {
        if (state.settingsOpen) {
          state.setSettingsOpen(false);
          return;
        }
        if (state.signatureModalOpen) {
          state.setSignatureModalOpen(false);
          return;
        }
        if (state.exportModalOpen) {
          state.setExportModalOpen(false);
          return;
        }
        if (state.shortcutsOpen) {
          state.setShortcutsOpen(false);
          return;
        }
        if (state.editingTextId) {
          state.setEditingTextId(null);
          return;
        }
        if (state.pendingImage) {
          state.setPendingImage(null);
          state.setActiveTool('select');
          return;
        }
        if (state.pendingSignature) {
          state.setPendingSignature(null);
          state.setActiveTool('select');
          return;
        }
        if (state.selectedAnnotationId) {
          state.selectAnnotation(null);
          return;
        }
        if (state.activeTool !== 'select') {
          state.setActiveTool('select');
        }
        return;
      }

      // Skip shortcuts when a modal is open
      if (
        state.settingsOpen ||
        state.signatureModalOpen ||
        state.exportModalOpen ||
        state.shortcutsOpen
      ) {
        return;
      }

      // Modifier shortcuts
      if (mod) {
        const key = e.key.toLowerCase();

        // Undo / Redo (skip if typing inside an input/textarea so native text undo works)
        if (!typing && key === 'z') {
          e.preventDefault();
          if (e.shiftKey) state.redo();
          else state.undo();
          return;
        }
        if (!typing && key === 'y') {
          e.preventDefault();
          state.redo();
          return;
        }

        // Copy / Paste / Duplicate selected object
        if (!typing && key === 'c' && state.selectedAnnotationId) {
          e.preventDefault();
          state.copySelected();
          return;
        }
        if (!typing && key === 'v' && state.clipboard) {
          e.preventDefault();
          state.pasteClipboard();
          return;
        }
        if (!typing && key === 'd' && state.selectedAnnotationId) {
          e.preventDefault();
          state.duplicateSelected();
          return;
        }

        // Zoom
        if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          onZoomIn();
          return;
        }
        if (e.key === '-' || e.key === '_') {
          e.preventDefault();
          onZoomOut();
          return;
        }
        if (e.key === '0') {
          e.preventDefault();
          onZoomReset();
          return;
        }

        return;
      }

      // Single-key shortcuts (only when not typing)
      if (typing) return;

      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        state.selectedAnnotationId
      ) {
        e.preventDefault();
        state.deleteAnnotation(state.selectedAnnotationId);
        return;
      }

      // Precision arrow-key nudging for selected annotation
      if (
        state.selectedAnnotationId &&
        !state.editingTextId &&
        (e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown')
      ) {
        const ann = state.annotations.find(
          (a) => a.id === state.selectedAnnotationId
        );
        if (ann) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          const dx =
            e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy =
            e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          state.updateAnnotation(
            ann.id,
            { x: ann.x + dx, y: ann.y + dy },
            true
          );
          return;
        }
      }

      if (e.key === '?') {
        e.preventDefault();
        state.setShortcutsOpen(true);
        return;
      }

      const key = e.key.toLowerCase();
      switch (key) {
        case 'v':
          state.setActiveTool('select');
          break;
        case 't':
          state.setActiveTool('text');
          break;
        case 'p':
          state.setActiveTool('pen');
          break;
        case 'h':
          state.setActiveTool('highlighter');
          break;
        case 'r':
          state.setActiveTool('rect');
          break;
        case 'o':
          state.setActiveTool('ellipse');
          break;
        case 'l':
          state.setActiveTool('line');
          break;
        case 'a':
          state.setActiveTool('arrow');
          break;
        case 'i':
          state.setActiveTool('image');
          onTriggerImageUpload();
          break;
        case 's':
          state.setActiveTool('signature');
          state.setSignatureModalOpen(true);
          break;
        case 'x':
          state.setActiveTool('redact');
          break;
        case 'f':
          state.setActiveTool('form');
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, onZoomIn, onZoomOut, onZoomReset, onTriggerImageUpload]);
}
