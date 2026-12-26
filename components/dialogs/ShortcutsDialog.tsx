'use client';

import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { useEditorStore } from '@/store/editorStore';

const SHORTCUT_GROUPS = [
  {
    title: 'Tools',
    items: [
      { label: 'Select', key: 'V' },
      { label: 'Text', key: 'T' },
      { label: 'Pen', key: 'P' },
      { label: 'Highlighter', key: 'H' },
      { label: 'Rectangle', key: 'R' },
      { label: 'Ellipse', key: 'O' },
      { label: 'Line', key: 'L' },
      { label: 'Arrow', key: 'A' },
      { label: 'Image', key: 'I' },
      { label: 'Signature', key: 'S' },
      { label: 'Redact', key: 'X' },
      { label: 'Form fill', key: 'F' },
    ],
  },
  {
    title: 'Editing & View',
    items: [
      { label: 'Undo', key: 'Ctrl+Z' },
      { label: 'Redo', key: 'Ctrl+Shift+Z' },
      { label: 'Copy object', key: 'Ctrl+C' },
      { label: 'Paste object', key: 'Ctrl+V' },
      { label: 'Duplicate object', key: 'Ctrl+D' },
      { label: 'Delete selected', key: 'Delete' },
      { label: 'Zoom in / out', key: 'Ctrl + / -' },
      { label: 'Fit width', key: 'Ctrl+0' },
      { label: 'Deselect / cancel', key: 'Esc' },
    ],
  },
];

export function ShortcutsDialog() {
  const open = useEditorStore((s) => s.shortcutsOpen);
  const setOpen = useEditorStore((s) => s.setShortcutsOpen);

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard shortcuts"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setOpen(false)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 4 }}
            transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[480px] rounded-[10px] border border-[var(--border)] bg-[var(--surface-elevated)]"
            style={{ boxShadow: 'var(--shadow-dialog)' }}
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
              <h2 className="text-[14px] font-medium text-[var(--text)]">
                Keyboard shortcuts
              </h2>
              <button
                type="button"
                aria-label="Close shortcuts"
                onClick={() => setOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
              >
                <X size={16} strokeWidth={1.6} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-6 px-5 py-4">
              {SHORTCUT_GROUPS.map((group) => (
                <div key={group.title} className="space-y-2">
                  <h3 className="text-[12px] font-medium text-[var(--text-muted)]">
                    {group.title}
                  </h3>
                  <div className="space-y-1.5">
                    {group.items.map((item) => (
                      <div
                        key={item.label}
                        className="flex items-center justify-between text-[12px]"
                      >
                        <span className="text-[var(--text)]">{item.label}</span>
                        <kbd className="font-mono text-[11px] text-[var(--text-subtle)]">
                          {item.key}
                        </kbd>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
