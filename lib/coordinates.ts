import type { Annotation, FormField, PageModel, PageRotation } from '@/store/types';

export function normalizeRotation(deg: number): PageRotation {
  const mod = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  return mod as PageRotation;
}

export function getTotalRotation(
  baseRotation: PageRotation,
  userRotation: PageRotation
): PageRotation {
  return normalizeRotation(baseRotation + userRotation);
}

/**
 * Returns the visual page width and height in PDF points (72 DPI)
 * after applying both baseRotation and userRotation.
 */
export function getVisualPageSize(page: PageModel): {
  width: number;
  height: number;
} {
  const total = getTotalRotation(page.baseRotation, page.rotation);
  if (total === 90 || total === 270) {
    return { width: page.rawHeight, height: page.rawWidth };
  }
  return { width: page.rawWidth, height: page.rawHeight };
}

/**
 * Converts browser client coordinates to visual PDF page coordinates (top-left origin, in points).
 */
export function screenToPdfPoint(
  clientX: number,
  clientY: number,
  pageRect: DOMRect,
  zoom: number
): { x: number; y: number } {
  return {
    x: (clientX - pageRect.left) / zoom,
    y: (clientY - pageRect.top) / zoom,
  };
}

export function pdfToScreenLength(pts: number, zoom: number): number {
  return pts * zoom;
}

/**
 * Rotates a point (x, y) inside a page of size (oldW, oldH) by 90 degrees clockwise.
 */
function rotatePoint90CW(
  x: number,
  y: number,
  oldH: number
): { x: number; y: number } {
  return {
    x: oldH - y,
    y: x,
  };
}

/**
 * Transforms an annotation into the new visual page coordinate frame
 * when its host page is rotated clockwise by `stepsCW` (1 = 90 deg, 3 = 270 deg).
 */
export function rotateAnnotationWithPage(
  ann: Annotation,
  oldW: number,
  oldH: number,
  stepsCW: 1 | 2 | 3
): Annotation {
  let current: Annotation = structuredClone(ann);
  let w = oldW;
  let h = oldH;

  for (let s = 0; s < stepsCW; s++) {
    const cx = current.x + current.width / 2;
    const cy = current.y + current.height / 2;
    const newCenter = rotatePoint90CW(cx, cy, h);

    current = {
      ...current,
      x: newCenter.x - current.width / 2,
      y: newCenter.y - current.height / 2,
      rotation: ((current.rotation + 90) % 360 + 360) % 360,
    };

    const nextW = h;
    const nextH = w;
    w = nextW;
    h = nextH;
  }

  return current;
}

/**
 * Transforms an AcroForm field rectangle when the host page is rotated clockwise.
 */
export function rotateFormFieldWithPage(
  field: FormField,
  oldW: number,
  oldH: number,
  stepsCW: 1 | 2 | 3
): FormField {
  let x = field.x;
  let y = field.y;
  let fw = field.width;
  let fh = field.height;
  let pageW = oldW;
  let pageH = oldH;

  for (let s = 0; s < stepsCW; s++) {
    const nx = pageH - (y + fh);
    const ny = x;
    const nfw = fh;
    const nfh = fw;
    x = nx;
    y = ny;
    fw = nfw;
    fh = nfh;
    const nextPageW = pageH;
    const nextPageH = pageW;
    pageW = nextPageW;
    pageH = nextPageH;
  }

  return { ...field, x, y, width: fw, height: fh };
}

/**
 * Returns the 2D PDF affine transformation matrix [a, b, c, d, e, f]
 * that maps visual bottom-left coordinates (u in [0..visualW], v in [0..visualH])
 * onto the unrotated raw PDF page (with crop/media box offset cropX, cropY).
 */
export function getPdfLibVisualTransformMatrix(
  cropX: number,
  cropY: number,
  cropW: number,
  cropH: number,
  totalRotation: PageRotation
): [number, number, number, number, number, number] {
  switch (totalRotation) {
    case 90:
      return [0, 1, -1, 0, cropX + cropW, cropY];
    case 180:
      return [-1, 0, 0, -1, cropX + cropW, cropY + cropH];
    case 270:
      return [0, -1, 1, 0, cropX, cropY + cropH];
    case 0:
    default:
      return [1, 0, 0, 1, cropX, cropY];
  }
}

export function hexToRgb01(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) / 255;
    const g = parseInt(clean[1] + clean[1], 16) / 255;
    const b = parseInt(clean[2] + clean[2], 16) / 255;
    return { r: r || 0, g: g || 0, b: b || 0 };
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    return { r: r || 0, g: g || 0, b: b || 0 };
  }
  return { r: 0, g: 0, b: 0 };
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
