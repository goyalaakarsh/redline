'use client';

import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Eye, EyeOff, Lock, X } from 'lucide-react';

interface PasswordDialogProps {
  open: boolean;
  fileName: string;
  errorMessage: string | null;
  onSubmit: (password: string) => void;
  onCancel: () => void;
}

export function PasswordDialog({
  open,
  fileName,
  errorMessage,
  onSubmit,
  onCancel,
}: PasswordDialogProps) {
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!password) return;
    onSubmit(password);
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Password required"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 4 }}
            transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-[380px] rounded-[10px] border border-[var(--border)] bg-[var(--surface-elevated)]"
            style={{ boxShadow: 'var(--shadow-dialog)' }}
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
              <div className="flex items-center gap-2 text-[14px] font-medium text-[var(--text)]">
                <Lock size={15} strokeWidth={1.6} className="text-[var(--text-muted)]" />
                <span>Password required</span>
              </div>
              <button
                type="button"
                aria-label="Cancel"
                onClick={() => {
                  setPassword('');
                  onCancel();
                }}
                className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
              >
                <X size={16} strokeWidth={1.6} />
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="space-y-3 px-5 py-4">
                <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                  Enter the password to open{' '}
                  <span className="font-medium text-[var(--text)]">{fileName}</span>.
                </p>

                <div className="relative">
                  <input
                    autoFocus
                    type={visible ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Document password"
                    aria-label="Document password"
                    className="h-9 w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] pl-3 pr-9 text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    type="button"
                    aria-label={visible ? 'Hide password' : 'Show password'}
                    onClick={() => setVisible((v) => !v)}
                    className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text)]"
                  >
                    {visible ? (
                      <EyeOff size={14} strokeWidth={1.6} />
                    ) : (
                      <Eye size={14} strokeWidth={1.6} />
                    )}
                  </button>
                </div>

                {errorMessage && (
                  <p role="alert" className="text-[12px] text-[var(--danger)]">
                    {errorMessage}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[var(--border)] px-5 py-3">
                <button
                  type="button"
                  onClick={() => {
                    setPassword('');
                    onCancel();
                  }}
                  className="h-8 rounded-[6px] border border-[var(--border)] px-3 text-[12px] font-medium text-[var(--text)] hover:bg-[var(--surface-hover)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!password}
                  className="h-8 rounded-[6px] bg-[var(--accent)] px-3.5 text-[12px] font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-40"
                >
                  Unlock
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
