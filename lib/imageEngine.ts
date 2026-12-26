import { PDFDocument } from 'pdf-lib';
import type {
  ImageAnnotation,
  LineAnnotation,
  PathAnnotation,
  RedactAnnotation,
  ShapeAnnotation,
  SignatureAnnotation,
  TextAnnotation,
  TextFontFamily,
} from '@/store/types';
import { drawBoxShapeOnCanvas } from '@/lib/shapes';

export interface ImageAdjustments {
  brightness: number; // -100 to 100
  contrast: number; // -100 to 100
  saturation: number; // -100 to 100
  exposure: number; // -100 to 100
  warmth: number; // -100 to 100
  grayscale: number; // 0 to 100
  sepia: number; // 0 to 100
  blur: number; // 0 to 20 px
  vignette: number; // 0 to 100
  invert: boolean;
  presetId: string;
}

export const DEFAULT_IMAGE_ADJUSTMENTS: ImageAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  exposure: 0,
  warmth: 0,
  grayscale: 0,
  sepia: 0,
  blur: 0,
  vignette: 0,
  invert: false,
  presetId: 'original',
};

export interface ImagePreset {
  id: string;
  label: string;
  values: Partial<ImageAdjustments>;
}

export const IMAGE_PRESETS: ImagePreset[] = [
  { id: 'original', label: 'Original', values: {} },
  {
    id: 'doc-scan',
    label: 'Doc scan',
    values: { brightness: 18, contrast: 42, saturation: -85, exposure: 12 },
  },
  {
    id: 'bw-crisp',
    label: 'B&W crisp',
    values: { grayscale: 100, contrast: 32, brightness: 6 },
  },
  {
    id: 'vivid',
    label: 'Vivid',
    values: { contrast: 14, saturation: 30, brightness: 4 },
  },
  {
    id: 'warm',
    label: 'Warm',
    values: { warmth: 35, saturation: 12, brightness: 4 },
  },
  {
    id: 'cool',
    label: 'Cool',
    values: { warmth: -32, contrast: 8, saturation: 6 },
  },
  {
    id: 'matte',
    label: 'Matte',
    values: { contrast: -14, brightness: 8, saturation: -18, vignette: 20 },
  },
  {
    id: 'sepia',
    label: 'Sepia',
    values: { sepia: 75, contrast: 8, brightness: 2 },
  },
];

export interface ImageCropRect {
  /** Normalized 0..1 relative to rotated/flipped base image */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ImageTransformState {
  rotation: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  straightenDeg: number; // -45 to 45
  crop: ImageCropRect | null;
  targetWidth: number;
  targetHeight: number;
}

export type PrivacyMode = 'pixelate' | 'blur' | 'solid';

export interface ImagePrivacyBox {
  id: string;
  type: 'privacy';
  /** Coordinates in logical output image pixels (0..targetWidth, 0..targetHeight) */
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  mode: PrivacyMode;
  intensity: number; // 4..32
  fillColor: string;
}

export type ImageStudioObject =
  | Omit<TextAnnotation, 'pageId'>
  | Omit<PathAnnotation, 'pageId'>
  | Omit<ShapeAnnotation, 'pageId'>
  | Omit<LineAnnotation, 'pageId'>
  | Omit<ImageAnnotation, 'pageId'>
  | Omit<SignatureAnnotation, 'pageId'>
  | Omit<RedactAnnotation, 'pageId'>
  | ImagePrivacyBox;

export function buildCssFilterString(adj: ImageAdjustments): string {
  const parts: string[] = [];
  const totalBrightness = Math.max(
    10,
    100 + adj.brightness + adj.exposure * 0.75
  );
  if (Math.abs(totalBrightness - 100) > 0.5) {
    parts.push(`brightness(${totalBrightness.toFixed(1)}%)`);
  }
  if (adj.contrast !== 0) {
    parts.push(`contrast(${Math.max(10, 100 + adj.contrast).toFixed(1)}%)`);
  }
  if (adj.saturation !== 0) {
    parts.push(`saturate(${Math.max(0, 100 + adj.saturation).toFixed(1)}%)`);
  }
  if (adj.grayscale > 0) {
    parts.push(`grayscale(${adj.grayscale}%)`);
  }
  if (adj.sepia > 0) {
    parts.push(`sepia(${adj.sepia}%)`);
  }
  if (adj.blur > 0) {
    parts.push(`blur(${adj.blur}px)`);
  }
  if (adj.invert) {
    parts.push('invert(100%)');
  }
  return parts.length > 0 ? parts.join(' ') : 'none';
}

export function getRotatedBaseDimensions(
  naturalWidth: number,
  naturalHeight: number,
  rotation: 0 | 90 | 180 | 270
): { width: number; height: number } {
  if (rotation === 90 || rotation === 270) {
    return { width: naturalHeight, height: naturalWidth };
  }
  return { width: naturalWidth, height: naturalHeight };
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

/**
 * Renders the transformed + filtered base image (without annotations) onto a canvas.
 */
export function renderBaseImageToCanvas(
  sourceImg: HTMLImageElement,
  targetCanvas: HTMLCanvasElement,
  transform: ImageTransformState,
  adjustments: ImageAdjustments,
  options?: {
    ignoreCrop?: boolean;
    maxDisplayDimension?: number;
    skipFilters?: boolean;
  }
): { width: number; height: number } {
  const natW = sourceImg.naturalWidth || 1;
  const natH = sourceImg.naturalHeight || 1;
  const baseDim = getRotatedBaseDimensions(natW, natH, transform.rotation);

  // Step 1: render rotated + flipped + straightened full base canvas
  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = baseDim.width;
  baseCanvas.height = baseDim.height;
  const bCtx = baseCanvas.getContext('2d');
  if (!bCtx) return { width: baseDim.width, height: baseDim.height };

  bCtx.save();
  bCtx.translate(baseDim.width / 2, baseDim.height / 2);

  if (transform.straightenDeg !== 0) {
    // Auto-scale slightly so corners stay filled when straightening
    const rad = Math.abs((transform.straightenDeg * Math.PI) / 180);
    const scaleBoost =
      Math.cos(rad) +
      Math.sin(rad) *
        Math.max(baseDim.width / baseDim.height, baseDim.height / baseDim.width);
    bCtx.scale(scaleBoost, scaleBoost);
    bCtx.rotate((transform.straightenDeg * Math.PI) / 180);
  }

  bCtx.scale(transform.flipH ? -1 : 1, transform.flipV ? -1 : 1);
  bCtx.rotate((transform.rotation * Math.PI) / 180);
  bCtx.drawImage(sourceImg, -natW / 2, -natH / 2, natW, natH);
  bCtx.restore();

  // Step 2: determine source crop region in baseCanvas space
  const crop =
    !options?.ignoreCrop && transform.crop
      ? transform.crop
      : { x: 0, y: 0, width: 1, height: 1 };

  const sx = Math.max(0, Math.round(crop.x * baseDim.width));
  const sy = Math.max(0, Math.round(crop.y * baseDim.height));
  const sw = Math.max(
    1,
    Math.min(baseDim.width - sx, Math.round(crop.width * baseDim.width))
  );
  const sh = Math.max(
    1,
    Math.min(baseDim.height - sy, Math.round(crop.height * baseDim.height))
  );

  let outW = options?.ignoreCrop ? baseDim.width : Math.max(1, Math.round(transform.targetWidth));
  let outH = options?.ignoreCrop ? baseDim.height : Math.max(1, Math.round(transform.targetHeight));

  if (options?.maxDisplayDimension) {
    const maxD = options.maxDisplayDimension;
    if (outW > maxD || outH > maxD) {
      const ratio = Math.min(maxD / outW, maxD / outH);
      outW = Math.max(1, Math.round(outW * ratio));
      outH = Math.max(1, Math.round(outH * ratio));
    }
  }

  targetCanvas.width = outW;
  targetCanvas.height = outH;
  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return { width: outW, height: outH };

  ctx.clearRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (!options?.skipFilters) {
    ctx.filter = buildCssFilterString(adjustments);
  }
  ctx.drawImage(baseCanvas, sx, sy, sw, sh, 0, 0, outW, outH);
  ctx.filter = 'none';

  // Warmth color tint (subtle multiply/screen warmth shift)
  if (!options?.skipFilters && adjustments.warmth !== 0) {
    ctx.save();
    const strength = Math.abs(adjustments.warmth) / 100;
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle =
      adjustments.warmth > 0
        ? `rgba(255, 168, 76, ${(strength * 0.45).toFixed(3)})`
        : `rgba(74, 154, 255, ${(strength * 0.45).toFixed(3)})`;
    ctx.fillRect(0, 0, outW, outH);
    ctx.restore();
  }

  // Vignette
  if (!options?.skipFilters && adjustments.vignette > 0) {
    ctx.save();
    const strength = (adjustments.vignette / 100) * 0.78;
    const cx = outW / 2;
    const cy = outH / 2;
    const outerR = Math.hypot(cx, cy);
    const grad = ctx.createRadialGradient(cx, cy, outerR * 0.35, cx, cy, outerR);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${strength.toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, outW, outH);
    ctx.restore();
  }

  return { width: outW, height: outH };
}

/**
 * Applies pixelate, blur, or solid redaction directly onto canvas pixels (destructive on export).
 */
export function applyPrivacyRegionOnCanvas(
  ctx: CanvasRenderingContext2D,
  sourceCanvas: HTMLCanvasElement,
  box: {
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
    mode: PrivacyMode;
    intensity: number;
    fillColor: string;
  },
  scaleX: number,
  scaleY: number
): void {
  const x = box.x * scaleX;
  const y = box.y * scaleY;
  const w = Math.max(2, box.width * scaleX);
  const h = Math.max(2, box.height * scaleY);
  const cx = x + w / 2;
  const cy = y + h / 2;

  ctx.save();
  if (box.rotation) {
    ctx.translate(cx, cy);
    ctx.rotate((box.rotation * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }

  if (box.mode === 'solid') {
    ctx.fillStyle = box.fillColor || '#000000';
    ctx.fillRect(x, y, w, h);
    ctx.restore();
    return;
  }

  // Clip to region
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  if (box.mode === 'pixelate') {
    const blockSize = Math.max(
      4,
      Math.round(box.intensity * Math.max(scaleX, scaleY))
    );
    const smallW = Math.max(1, Math.round(w / blockSize));
    const smallH = Math.max(1, Math.round(h / blockSize));

    const temp = document.createElement('canvas');
    temp.width = smallW;
    temp.height = smallH;
    const tCtx = temp.getContext('2d');
    if (tCtx) {
      tCtx.imageSmoothingEnabled = false;
      tCtx.drawImage(
        sourceCanvas,
        Math.max(0, x),
        Math.max(0, y),
        w,
        h,
        0,
        0,
        smallW,
        smallH
      );
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(temp, 0, 0, smallW, smallH, x, y, w, h);
      ctx.imageSmoothingEnabled = true;
    }
  } else if (box.mode === 'blur') {
    const blurPx = Math.max(4, Math.round(box.intensity * Math.max(scaleX, scaleY)));
    ctx.filter = `blur(${blurPx}px)`;
    // Draw slightly padded region to avoid transparent edge bleed
    const pad = blurPx * 2;
    ctx.drawImage(
      sourceCanvas,
      x - pad,
      y - pad,
      w + pad * 2,
      h + pad * 2,
      x - pad,
      y - pad,
      w + pad * 2,
      h + pad * 2
    );
    ctx.filter = 'none';
  }

  ctx.restore();
}

/**
 * Draws full composite image: base + filters + privacy regions + vector/text/signature annotations.
 */
export async function renderFullImageComposite(
  sourceImg: HTMLImageElement,
  targetCanvas: HTMLCanvasElement,
  transform: ImageTransformState,
  adjustments: ImageAdjustments,
  objects: ImageStudioObject[],
  options?: { maxDisplayDimension?: number; skipFilters?: boolean; includeAnnotations?: boolean }
): Promise<{ width: number; height: number }> {
  const { width: outW, height: outH } = renderBaseImageToCanvas(
    sourceImg,
    targetCanvas,
    transform,
    adjustments,
    {
      maxDisplayDimension: options?.maxDisplayDimension,
      skipFilters: options?.skipFilters,
    }
  );

  if (options?.includeAnnotations === false) {
    return { width: outW, height: outH };
  }

  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return { width: outW, height: outH };

  const scaleX = outW / Math.max(1, transform.targetWidth);
  const scaleY = outH / Math.max(1, transform.targetHeight);
  const scale = (scaleX + scaleY) / 2;

  // Snapshot base pixels so pixelate/blur read clean filtered pixels
  const baseSnapshot = document.createElement('canvas');
  baseSnapshot.width = outW;
  baseSnapshot.height = outH;
  baseSnapshot.getContext('2d')?.drawImage(targetCanvas, 0, 0);

  for (const obj of objects) {
    if (obj.type === 'privacy') {
      applyPrivacyRegionOnCanvas(ctx, baseSnapshot, obj, scaleX, scaleY);
      continue;
    }

    ctx.save();
    const x = obj.x * scaleX;
    const y = obj.y * scaleY;
    const w = obj.width * scaleX;
    const h = obj.height * scaleY;
    const cx = x + w / 2;
    const cy = y + h / 2;

    if (obj.rotation) {
      ctx.translate(cx, cy);
      ctx.rotate((obj.rotation * Math.PI) / 180);
      ctx.translate(-cx, -cy);
    }

    ctx.globalAlpha = Math.max(0, Math.min(1, obj.opacity));

    switch (obj.type) {
      case 'text': {
        const fontMap: Record<TextFontFamily, string> = {
          Helvetica: 'Helvetica, Arial, sans-serif',
          Times: '"Times New Roman", Times, serif',
          Courier: '"Courier New", Courier, monospace',
        };
        ctx.font = `${obj.italic ? 'italic ' : ''}${obj.bold ? '700 ' : '400 '}${obj.fontSize * scale}px ${fontMap[obj.fontFamily]}`;
        ctx.fillStyle = obj.color;
        ctx.textBaseline = 'top';

        const padX = 4 * scale;
        const padY = 2 * scale;
        const maxW = Math.max(20, w - padX * 2);
        const lineHeight = obj.fontSize * 1.3 * scale;
        const lines: string[] = [];

        for (const para of obj.text.split('\n')) {
          if (!para) {
            lines.push('');
            continue;
          }
          let line = '';
          for (const word of para.split(' ')) {
            const candidate = line ? `${line} ${word}` : word;
            if (ctx.measureText(candidate).width <= maxW || !line) {
              line = candidate;
            } else {
              lines.push(line);
              line = word;
            }
          }
          if (line) lines.push(line);
        }

        ctx.textAlign = obj.align;
        const drawX =
          obj.align === 'center'
            ? x + w / 2
            : obj.align === 'right'
              ? x + w - padX
              : x + padX;
        lines.forEach((line, idx) => {
          ctx.fillText(line, drawX, y + padY + idx * lineHeight);
        });
        break;
      }

      case 'pen':
      case 'highlighter': {
        if (obj.points.length < 2) break;
        if (obj.type === 'highlighter') {
          ctx.globalCompositeOperation = 'multiply';
        }
        ctx.strokeStyle = obj.color;
        ctx.lineWidth = obj.strokeWidth * scale;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        obj.points.forEach((pt, idx) => {
          const px = x + pt.x * w;
          const py = y + pt.y * h;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
        break;
      }

      case 'rect':
      case 'rounded-rect':
      case 'ellipse':
      case 'triangle':
      case 'diamond':
      case 'star': {
        drawBoxShapeOnCanvas(ctx, obj.type, x, y, w, h, {
          strokeColor: obj.strokeColor,
          fillColor: obj.fillColor,
          strokeWidth: obj.strokeWidth * scale,
          strokeStyle: obj.strokeStyle,
        });
        break;
      }

      case 'line':
      case 'arrow': {
        const sx = x + obj.start.x * w;
        const sy = y + obj.start.y * h;
        const ex = x + obj.end.x * w;
        const ey = y + obj.end.y * h;
        ctx.strokeStyle = obj.strokeColor;
        ctx.fillStyle = obj.strokeColor;
        ctx.lineWidth = obj.strokeWidth * scale;
        ctx.lineCap = 'round';
        if (obj.strokeStyle === 'dashed') {
          const dash = Math.max(4, obj.strokeWidth * 3) * scale;
          const gap = Math.max(3, obj.strokeWidth * 2) * scale;
          ctx.setLineDash([dash, gap]);
        }
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.setLineDash([]);

        if (obj.type === 'arrow') {
          const angle = Math.atan2(ey - sy, ex - sx);
          const headLen = Math.max(10, obj.strokeWidth * 4) * scale;
          ctx.beginPath();
          ctx.moveTo(ex, ey);
          ctx.lineTo(
            ex - headLen * Math.cos(angle - Math.PI / 6),
            ey - headLen * Math.sin(angle - Math.PI / 6)
          );
          ctx.lineTo(
            ex - headLen * Math.cos(angle + Math.PI / 6),
            ey - headLen * Math.sin(angle + Math.PI / 6)
          );
          ctx.closePath();
          ctx.fill();
        }
        break;
      }

      case 'image':
      case 'signature': {
        try {
          const embedded = await loadImageElement(obj.dataUrl);
          ctx.drawImage(embedded, x, y, w, h);
        } catch {
          // ignore
        }
        break;
      }

      case 'redact': {
        ctx.globalAlpha = 1;
        ctx.fillStyle = obj.fillColor || '#000000';
        ctx.fillRect(x, y, w, h);
        break;
      }
    }

    ctx.restore();
  }

  return { width: outW, height: outH };
}

export type ImageExportFormat = 'image/png' | 'image/jpeg' | 'image/webp' | 'application/pdf';

export async function canvasToBlob(
  canvas: HTMLCanvasElement,
  format: 'image/png' | 'image/jpeg' | 'image/webp',
  quality: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode image'));
      },
      format,
      format === 'image/png' ? undefined : Math.max(0.1, Math.min(1, quality))
    );
  });
}

export async function exportImageComposite(
  sourceImg: HTMLImageElement,
  transform: ImageTransformState,
  adjustments: ImageAdjustments,
  objects: ImageStudioObject[],
  options: {
    format: ImageExportFormat;
    quality: number; // 0.1..1
    scaleMultiplier?: number;
  }
): Promise<Blob> {
  const mult = options.scaleMultiplier ?? 1;
  const scaledTransform: ImageTransformState = {
    ...transform,
    targetWidth: Math.max(1, Math.round(transform.targetWidth * mult)),
    targetHeight: Math.max(1, Math.round(transform.targetHeight * mult)),
  };

  // Scale objects proportionally if scaleMultiplier !== 1
  const scaledObjects: ImageStudioObject[] =
    mult === 1
      ? objects
      : objects.map((obj) => ({
          ...obj,
          x: obj.x * mult,
          y: obj.y * mult,
          width: obj.width * mult,
          height: obj.height * mult,
          ...('fontSize' in obj ? { fontSize: obj.fontSize * mult } : {}),
          ...('strokeWidth' in obj ? { strokeWidth: obj.strokeWidth * mult } : {}),
        })) as ImageStudioObject[];

  const canvas = document.createElement('canvas');
  await renderFullImageComposite(
    sourceImg,
    canvas,
    scaledTransform,
    adjustments,
    scaledObjects
  );

  // Fill white background for JPEG (no alpha channel)
  if (options.format === 'image/jpeg') {
    const opaque = document.createElement('canvas');
    opaque.width = canvas.width;
    opaque.height = canvas.height;
    const ctx = opaque.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, opaque.width, opaque.height);
      ctx.drawImage(canvas, 0, 0);
    }
    return canvasToBlob(opaque, 'image/jpeg', options.quality);
  }

  if (options.format === 'application/pdf') {
    const pdfBytes = await buildPdfFromImageDataUrls(
      [
        {
          dataUrl: canvas.toDataURL('image/jpeg', Math.max(0.85, options.quality)),
          width: canvas.width,
          height: canvas.height,
        },
      ],
      { pageSize: 'fit', marginPt: 0, layout: 'single' }
    );
    const copy = new Uint8Array(pdfBytes.byteLength);
    copy.set(pdfBytes);
    return new Blob([copy.buffer], { type: 'application/pdf' });
  }

  return canvasToBlob(canvas, options.format, options.quality);
}

export interface ImagesToPdfOptions {
  pageSize: 'fit' | 'a4' | 'letter';
  marginPt: number;
  layout: 'single' | 'id-2up';
  orientation?: 'auto' | 'portrait' | 'landscape';
}

export async function buildPdfFromImageDataUrls(
  images: Array<{ dataUrl: string; width: number; height: number }>,
  options: ImagesToPdfOptions
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();

  const embedNormalized = async (dataUrl: string) => {
    const isPng = dataUrl.startsWith('data:image/png');
    const isJpg =
      dataUrl.startsWith('data:image/jpeg') ||
      dataUrl.startsWith('data:image/jpg');
    let finalUrl = dataUrl;
    let usePng = isPng;

    if (!isPng && !isJpg) {
      const img = await loadImageElement(dataUrl);
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || 1;
      c.height = img.naturalHeight || 1;
      c.getContext('2d')?.drawImage(img, 0, 0);
      finalUrl = c.toDataURL('image/png');
      usePng = true;
    }

    const base64 = finalUrl.split(',')[1] || '';
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return usePng ? pdfDoc.embedPng(bytes) : pdfDoc.embedJpg(bytes);
  };

  if (options.layout === 'id-2up') {
    // 2 images per printable A4 portrait page (e.g. front & back ID / cards)
    const pageW = 595.28;
    const pageH = 841.89;
    const margin = Math.max(24, options.marginPt);
    const slotGap = 24;
    const slotW = pageW - margin * 2;
    const slotH = (pageH - margin * 2 - slotGap) / 2;

    for (let i = 0; i < images.length; i += 2) {
      const page = pdfDoc.addPage([pageW, pageH]);
      const pair = images.slice(i, i + 2);
      for (let slot = 0; slot < pair.length; slot++) {
        const embedded = await embedNormalized(pair[slot].dataUrl);
        const scale = Math.min(slotW / embedded.width, slotH / embedded.height);
        const drawW = embedded.width * scale;
        const drawH = embedded.height * scale;
        const slotTopY =
          slot === 0 ? pageH - margin - slotH : margin;
        const drawX = (pageW - drawW) / 2;
        const drawY = slotTopY + (slotH - drawH) / 2;
        page.drawImage(embedded, {
          x: drawX,
          y: drawY,
          width: drawW,
          height: drawH,
        });
      }
    }
    return pdfDoc.save();
  }

  for (const item of images) {
    const embedded = await embedNormalized(item.dataUrl);
    const imgW = embedded.width;
    const imgH = embedded.height;

    if (options.pageSize === 'fit') {
      // Scale pixel dims comfortably to PDF points (~72-96dpi)
      const ptW = Math.min(1200, Math.max(144, imgW * 0.75));
      const ptH = (ptW * imgH) / Math.max(1, imgW);
      const margin = options.marginPt;
      const page = pdfDoc.addPage([ptW + margin * 2, ptH + margin * 2]);
      page.drawImage(embedded, {
        x: margin,
        y: margin,
        width: ptW,
        height: ptH,
      });
    } else {
      const baseW = options.pageSize === 'a4' ? 595.28 : 612;
      const baseH = options.pageSize === 'a4' ? 841.89 : 792;
      const isLandscape =
        options.orientation === 'landscape' ||
        (options.orientation !== 'portrait' && imgW > imgH);
      const pageW = isLandscape ? baseH : baseW;
      const pageH = isLandscape ? baseW : baseH;
      const margin = options.marginPt;
      const availW = Math.max(40, pageW - margin * 2);
      const availH = Math.max(40, pageH - margin * 2);
      const scale = Math.min(availW / imgW, availH / imgH);
      const drawW = imgW * scale;
      const drawH = imgH * scale;
      const page = pdfDoc.addPage([pageW, pageH]);
      page.drawImage(embedded, {
        x: (pageW - drawW) / 2,
        y: (pageH - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    }
  }

  return pdfDoc.save();
}

export async function stitchImagesToCanvas(
  items: Array<{ dataUrl: string }>,
  options: {
    direction: 'vertical' | 'horizontal';
    gap: number;
    padding: number;
    backgroundColor: string;
    matchSize: boolean;
  }
): Promise<HTMLCanvasElement> {
  const imgs = await Promise.all(items.map((it) => loadImageElement(it.dataUrl)));
  if (imgs.length === 0) {
    const empty = document.createElement('canvas');
    empty.width = 1;
    empty.height = 1;
    return empty;
  }

  const gap = Math.max(0, options.gap);
  const pad = Math.max(0, options.padding);

  let drawRects: Array<{ img: HTMLImageElement; x: number; y: number; w: number; h: number }> = [];
  let totalW = 0;
  let totalH = 0;

  if (options.direction === 'vertical') {
    const targetW = options.matchSize
      ? Math.max(...imgs.map((im) => im.naturalWidth))
      : 0;
    let cursorY = pad;
    let maxW = 0;

    drawRects = imgs.map((img) => {
      const w = options.matchSize ? targetW : img.naturalWidth;
      const h = options.matchSize
        ? Math.round((img.naturalHeight * targetW) / Math.max(1, img.naturalWidth))
        : img.naturalHeight;
      maxW = Math.max(maxW, w);
      const rect = { img, x: pad, y: cursorY, w, h };
      cursorY += h + gap;
      return rect;
    });

    totalW = maxW + pad * 2;
    totalH = cursorY - gap + pad;

    // Center narrower images when matchSize is false
    if (!options.matchSize) {
      drawRects = drawRects.map((r) => ({
        ...r,
        x: Math.round((totalW - r.w) / 2),
      }));
    }
  } else {
    const targetH = options.matchSize
      ? Math.max(...imgs.map((im) => im.naturalHeight))
      : 0;
    let cursorX = pad;
    let maxH = 0;

    drawRects = imgs.map((img) => {
      const h = options.matchSize ? targetH : img.naturalHeight;
      const w = options.matchSize
        ? Math.round((img.naturalWidth * targetH) / Math.max(1, img.naturalHeight))
        : img.naturalWidth;
      maxH = Math.max(maxH, h);
      const rect = { img, x: cursorX, y: pad, w, h };
      cursorX += w + gap;
      return rect;
    });

    totalW = cursorX - gap + pad;
    totalH = maxH + pad * 2;

    if (!options.matchSize) {
      drawRects = drawRects.map((r) => ({
        ...r,
        y: Math.round((totalH - r.h) / 2),
      }));
    }
  }

  // Cap canvas dimensions safely for browser limits
  const maxDim = 8192;
  const scale =
    totalW > maxDim || totalH > maxDim
      ? Math.min(maxDim / totalW, maxDim / totalH)
      : 1;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(totalW * scale));
  canvas.height = Math.max(1, Math.round(totalH * scale));
  const ctx = canvas.getContext('2d');
  if (ctx) {
    if (options.backgroundColor && options.backgroundColor !== 'transparent') {
      ctx.fillStyle = options.backgroundColor;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    for (const r of drawRects) {
      ctx.drawImage(
        r.img,
        r.x * scale,
        r.y * scale,
        r.w * scale,
        r.h * scale
      );
    }
  }

  return canvas;
}
