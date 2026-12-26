'use client';

import { useState, type ReactNode } from 'react';

interface TooltipProps {
  label: string;
  shortcut?: string;
  side?: 'right' | 'bottom' | 'top';
  children: ReactNode;
}

export function Tooltip({
  label,
  shortcut,
  side = 'right',
  children,
}: TooltipProps) {
  const [open, setOpen] = useState(false);

  const posClass =
    side === 'right'
      ? 'left-full top-1/2 -translate-y-1/2 ml-2'
      : side === 'top'
        ? 'bottom-full left-1/2 -translate-x-1/2 mb-2'
        : 'top-full left-1/2 -translate-x-1/2 mt-2';

  return (
    <div
      className="relative inline-flex"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {children}
      {open && (
        <div
          role="tooltip"
          className={`pointer-events-none absolute z-50 ${posClass} flex items-center gap-2 whitespace-nowrap rounded-[6px] border border-[var(--border)] bg-[var(--surface-elevated)] px-2 py-1 text-[12px] font-medium text-[var(--text)]`}
          style={{ boxShadow: 'var(--shadow-popover)' }}
        >
          <span>{label}</span>
          {shortcut && (
            <kbd className="font-mono text-[11px] font-normal text-[var(--text-subtle)]">
              {shortcut}
            </kbd>
          )}
        </div>
      )}
    </div>
  );
}
