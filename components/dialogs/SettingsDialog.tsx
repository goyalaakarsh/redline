'use client';

import { useSyncExternalStore } from 'react';
import { useTheme } from 'next-themes';
import { invoke } from '@tauri-apps/api/core';
import { AnimatePresence, motion } from 'motion/react';
import { Monitor, Moon, Sun, X } from 'lucide-react';
import { useEditorStore } from '@/store/editorStore';

const THEME_OPTIONS = [
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'system', label: 'System', icon: Monitor },
] as const;

const emptySubscribe = () => () => {};

export function SettingsDialog() {
  const open = useEditorStore((s) => s.settingsOpen);
  const setOpen = useEditorStore((s) => s.setSettingsOpen);
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Settings"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setOpen(false)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 4 }}
            transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[380px] rounded-[10px] border border-[var(--border)] bg-[var(--surface-elevated)]"
            style={{ boxShadow: 'var(--shadow-dialog)' }}
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
              <h2 className="text-[14px] font-medium text-[var(--text)]">
                Settings
              </h2>
              <button
                type="button"
                aria-label="Close settings"
                onClick={() => setOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
              >
                <X size={16} strokeWidth={1.6} />
              </button>
            </div>

            <div className="space-y-5 px-5 py-4">
              <div className="space-y-2">
                <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                  Appearance
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {THEME_OPTIONS.map(({ id, label, icon: Icon }) => {
                    const active = mounted && theme === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setTheme(id)}
                        className={`flex flex-col items-center gap-1.5 rounded-[6px] border py-3 text-[12px] font-medium transition-colors ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text)] hover:bg-[var(--surface-hover)]'
                        }`}
                      >
                        <Icon size={16} strokeWidth={1.6} />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-[var(--border)] pt-4 space-y-2">
                <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                  Redline runs completely offline. Documents stay in local memory and never leave your machine.
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Redline v1.0.0 · Built by{' '}
                  <a
                    href="https://aakarshgoyal.in"
                    onClick={(e) => {
                      e.preventDefault();
                      invoke('open_path', { path: 'https://aakarshgoyal.in' }).catch(() => {});
                    }}
                    className="cursor-pointer text-[var(--text)] underline decoration-[var(--border)] underline-offset-2 hover:opacity-80"
                  >
                    Aakarsh Goyal
                  </a>
                </p>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
