'use client';

import type { FormField } from '@/store/types';
import { useEditorStore } from '@/store/editorStore';

interface FormOverlayProps {
  fields: FormField[];
  pageIndex: number;
  zoom: number;
  isFormToolActive: boolean;
  isInteractive: boolean;
}

export function FormOverlay({
  fields,
  pageIndex,
  zoom,
  isFormToolActive,
  isInteractive,
}: FormOverlayProps) {
  const formValues = useEditorStore((s) => s.formValues);
  const setFormValue = useEditorStore((s) => s.setFormValue);
  const setCurrentPageIndex = useEditorStore((s) => s.setCurrentPageIndex);

  if (fields.length === 0) return null;

  return (
    <div
      onFocusCapture={() => setCurrentPageIndex(pageIndex)}
      className={`absolute inset-0 ${isInteractive ? 'z-20' : 'z-0'}`}
      style={{ pointerEvents: isInteractive ? 'auto' : 'none' }}
    >
      {fields.map((field) => {
        const left = field.x * zoom;
        const top = field.y * zoom;
        const width = field.width * zoom;
        const height = field.height * zoom;
        const rawVal = formValues[field.fieldName];

        const baseHighlight = isFormToolActive
          ? 'border border-[var(--accent)] bg-[rgba(47,107,255,0.06)] focus:bg-white/95'
          : 'border border-transparent hover:border-[var(--accent)]/60 bg-transparent focus:border-[var(--accent)] focus:bg-white/95';

        if (field.fieldType === 'checkbox') {
          const checked = Boolean(rawVal);
          return (
            <label
              key={field.id}
              style={{ left, top, width, height }}
              className={`absolute flex cursor-pointer items-center justify-center rounded-[2px] transition-colors ${baseHighlight}`}
              title={field.fieldName}
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={field.readOnly}
                aria-label={field.fieldName}
                onChange={(e) => setFormValue(field.fieldName, e.target.checked)}
                className="h-full w-full cursor-pointer accent-[#2F6BFF] opacity-90"
              />
            </label>
          );
        }

        if (field.fieldType === 'radio') {
          const selected = rawVal === field.exportValue;
          return (
            <label
              key={field.id}
              style={{ left, top, width, height }}
              className={`absolute flex cursor-pointer items-center justify-center rounded-full transition-colors ${baseHighlight}`}
              title={field.fieldName}
            >
              <input
                type="radio"
                name={field.fieldName}
                checked={selected}
                disabled={field.readOnly}
                aria-label={`${field.fieldName} ${field.exportValue ?? ''}`}
                onChange={() =>
                  setFormValue(field.fieldName, field.exportValue ?? 'On')
                }
                className="h-full w-full cursor-pointer accent-[#2F6BFF]"
              />
            </label>
          );
        }

        if (field.fieldType === 'select' && field.options?.length) {
          return (
            <select
              key={field.id}
              value={typeof rawVal === 'string' ? rawVal : ''}
              disabled={field.readOnly}
              aria-label={field.fieldName}
              onChange={(e) => setFormValue(field.fieldName, e.target.value)}
              style={{
                left,
                top,
                width,
                height,
                fontSize: Math.max(9, Math.min(14, field.height * 0.6)) * zoom,
              }}
              className={`absolute rounded-[2px] px-1 text-[#14171F] outline-none transition-colors ${baseHighlight}`}
            >
              <option value="" />
              {field.options.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          );
        }

        const textFontSize =
          Math.max(8, Math.min(14, (field.multiLine ? 11 : field.height * 0.62))) *
          zoom;

        if (field.multiLine) {
          return (
            <textarea
              key={field.id}
              value={typeof rawVal === 'string' ? rawVal : ''}
              readOnly={field.readOnly}
              aria-label={field.fieldName}
              onChange={(e) => setFormValue(field.fieldName, e.target.value)}
              style={{
                left,
                top,
                width,
                height,
                fontSize: textFontSize,
                lineHeight: 1.25,
              }}
              className={`absolute resize-none rounded-[2px] px-1 py-0.5 text-[#14171F] outline-none transition-colors ${baseHighlight}`}
            />
          );
        }

        return (
          <input
            key={field.id}
            type="text"
            value={typeof rawVal === 'string' ? rawVal : ''}
            readOnly={field.readOnly}
            aria-label={field.fieldName}
            onChange={(e) => setFormValue(field.fieldName, e.target.value)}
            style={{
              left,
              top,
              width,
              height,
              fontSize: textFontSize,
            }}
            className={`absolute rounded-[2px] px-1 text-[#14171F] outline-none transition-colors ${baseHighlight}`}
          />
        );
      })}
    </div>
  );
}
