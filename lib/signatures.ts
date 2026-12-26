import type { SavedSignature } from '@/store/types';

const STORAGE_KEY = 'folio_saved_signatures_v1';

export const SIGNATURE_FONTS = [
  {
    id: 'dancing',
    label: 'Dancing Script',
    className: 'font-sig-dancing',
    cssVar: '--font-sig-dancing',
  },
  {
    id: 'vibes',
    label: 'Great Vibes',
    className: 'font-sig-vibes',
    cssVar: '--font-sig-vibes',
  },
  {
    id: 'caveat',
    label: 'Caveat',
    className: 'font-sig-caveat',
    cssVar: '--font-sig-caveat',
  },
  {
    id: 'sacramento',
    label: 'Sacramento',
    className: 'font-sig-sacramento',
    cssVar: '--font-sig-sacramento',
  },
] as const;

export type SignatureFontId = (typeof SIGNATURE_FONTS)[number]['id'];

export function loadSavedSignatures(): SavedSignature[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedSignature =>
        typeof item?.id === 'string' && typeof item?.dataUrl === 'string'
    );
  } catch {
    return [];
  }
}

export function persistSavedSignatures(list: SavedSignature[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // localStorage quota exceeded or private browsing
  }
}

export function trimCanvasToDataUrl(
  sourceCanvas: HTMLCanvasElement,
  padding = 12
): { dataUrl: string; width: number; height: number } | null {
  const ctx = sourceCanvas.getContext('2d');
  if (!ctx) return null;

  const { width, height } = sourceCanvas;
  const imgData = ctx.getImageData(0, 0, width, height).data;

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let hasPixels = false;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = imgData[(y * width + x) * 4 + 3];
      if (alpha > 8) {
        hasPixels = true;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (!hasPixels) return null;

  const cropX = Math.max(0, minX - padding);
  const cropY = Math.max(0, minY - padding);
  const cropW = Math.min(width - cropX, maxX - minX + 1 + padding * 2);
  const cropH = Math.min(height - cropY, maxY - minY + 1 + padding * 2);

  const trimmed = document.createElement('canvas');
  trimmed.width = cropW;
  trimmed.height = cropH;
  const tCtx = trimmed.getContext('2d');
  if (!tCtx) return null;

  tCtx.drawImage(sourceCanvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

  return {
    dataUrl: trimmed.toDataURL('image/png'),
    width: cropW,
    height: cropH,
  };
}

export function renderTypedSignatureToDataUrl(
  text: string,
  fontCssVar: string,
  color: string
): { dataUrl: string; width: number; height: number } | null {
  const trimmedText = text.trim();
  if (!trimmedText || typeof window === 'undefined') return null;

  const resolvedFont =
    getComputedStyle(document.documentElement)
      .getPropertyValue(fontCssVar)
      .trim() || 'cursive';

  const canvas = document.createElement('canvas');
  canvas.width = 1400;
  canvas.height = 360;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  let fontSize = 136;
  ctx.font = `500 ${fontSize}px ${resolvedFont}, cursive`;
  const measured = ctx.measureText(trimmedText);
  if (measured.width > canvas.width - 120) {
    fontSize = Math.max(
      48,
      Math.floor(fontSize * ((canvas.width - 120) / measured.width))
    );
    ctx.font = `500 ${fontSize}px ${resolvedFont}, cursive`;
  }

  ctx.fillText(trimmedText, canvas.width / 2, canvas.height / 2);

  return trimCanvasToDataUrl(canvas, 20);
}

/**
 * Re-tints all opaque/semi-opaque ink pixels of a transparent signature PNG to a new hex color,
 * preserving anti-aliased alpha edges cleanly.
 */
export function recolorSignatureDataUrl(
  dataUrl: string,
  hexColor: string
): Promise<string> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !dataUrl) {
      resolve(dataUrl);
      return;
    }
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || 1;
      const h = img.naturalHeight || 1;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = hexColor;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

