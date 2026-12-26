'use client';

const PRESET_COLORS = [
  { hex: '#141416', name: 'Ink' },
  { hex: '#63636A', name: 'Graphite' },
  { hex: '#2F6BFF', name: 'Blue' },
  { hex: '#D92D20', name: 'Red' },
  { hex: '#15803D', name: 'Green' },
  { hex: '#D97706', name: 'Amber' },
  { hex: '#FACC15', name: 'Yellow' },
  { hex: '#FFFFFF', name: 'White' },
];

interface ColorPickerProps {
  label?: string;
  value: string;
  onChange: (color: string) => void;
  allowTransparent?: boolean;
  presets?: Array<{ hex: string; name: string }>;
}

export function ColorPicker({
  label,
  value,
  onChange,
  allowTransparent = false,
  presets = PRESET_COLORS,
}: ColorPickerProps) {
  const normalized = value.toLowerCase();

  return (
    <div className="space-y-1.5">
      {label && (
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-medium text-[var(--text-muted)]">
            {label}
          </span>
          <span className="font-mono text-[11px] uppercase text-[var(--text-subtle)] tabular-nums">
            {normalized === 'transparent' ? 'None' : normalized}
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {allowTransparent && (
          <button
            type="button"
            title="No fill"
            aria-label="No fill"
            onClick={() => onChange('transparent')}
            className={`relative h-6 w-6 rounded-[5px] border transition-transform duration-150 ${
              normalized === 'transparent'
                ? 'border-[var(--accent)] ring-2 ring-[var(--accent-ring)]'
                : 'border-[var(--border-strong)] hover:scale-105'
            } bg-[var(--surface)]`}
          >
            <span className="pointer-events-none absolute inset-0.5 block overflow-hidden rounded-[3px]">
              <span className="absolute left-0 top-1/2 h-[1.5px] w-full -rotate-45 bg-[var(--danger)]" />
            </span>
          </button>
        )}

        {presets.map((preset) => {
          const isSelected = normalized === preset.hex.toLowerCase();
          return (
            <button
              key={preset.hex}
              type="button"
              title={preset.name}
              aria-label={preset.name}
              onClick={() => onChange(preset.hex)}
              className={`h-6 w-6 rounded-[5px] border transition-transform duration-150 ${
                isSelected
                  ? 'border-[var(--accent)] ring-2 ring-[var(--accent-ring)]'
                  : 'border-[var(--border-strong)] hover:scale-105'
              }`}
              style={{ backgroundColor: preset.hex }}
            />
          );
        })}

        <label
          title="Custom color"
          className="relative flex h-6 w-6 cursor-pointer items-center justify-center overflow-hidden rounded-[5px] border border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[11px] font-medium text-[var(--text-muted)] hover:border-[var(--text-muted)]"
        >
          <span>+</span>
          <input
            type="color"
            aria-label="Custom color"
            value={normalized === 'transparent' ? '#141416' : value}
            onChange={(e) => onChange(e.target.value)}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </label>
      </div>
    </div>
  );
}
