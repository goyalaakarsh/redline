import {
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFName,
  PDFNumber,
  PDFRadioGroup,
  PDFTextField,
  StandardFonts,
  concatTransformationMatrix,
  degrees,
  drawEllipse,
  drawLinesOfText,
  drawRectangle,
  setLineCap,
  setLineJoin,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setFillingRgbColor,
  setGraphicsState,
  setLineWidth,
  setStrokingRgbColor,
  setDashPattern,
  stroke,
  fill,
  fillAndStroke,
  closePath,
  appendBezierCurve,
  LineCapStyle,
  LineJoinStyle,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';
import type {
  Annotation,
  FormField,
  ImageAnnotation,
  LineAnnotation,
  PageModel,
  PathAnnotation,
  ShapeAnnotation,
  SignatureAnnotation,
  TextAnnotation,
  TextFontFamily,
} from '@/store/types';
import {
  getPdfLibVisualTransformMatrix,
  getTotalRotation,
  getVisualPageSize,
  hexToRgb01,
} from '@/lib/coordinates';
import {
  getPdfSourceEntry,
  renderPageOffscreen,
} from '@/lib/pdfDocumentManager';
import {
  drawBoxShapeOnCanvas,
  getPolygonVertices,
  isShapeAnnotation,
} from '@/lib/shapes';

import JSZip from 'jszip';

export interface PdfWatermarkOptions {
  enabled: boolean;
  text: string;
  opacity: number;
  fontSize: number;
  color: string;
  angle: number;
}

export interface PdfPageNumbersOptions {
  enabled: boolean;
  position: 'bottom-center' | 'bottom-right' | 'top-right';
  format: 'n' | 'n-of-total';
  startAt: number;
}

export interface PdfMetadataOptions {
  stripAll?: boolean;
  title?: string;
  author?: string;
  subject?: string;
}

export interface PdfCompressionOptions {
  enabled: boolean;
  dpiScale: number; // e.g. 1.25..2.5
  jpegQuality: number; // 0.4..0.95
}

export interface ExportOptions {
  pages: PageModel[];
  annotations: Annotation[];
  formFields: FormField[];
  formValues: Record<string, string | boolean>;
  flattenAll?: boolean;
  grayscale?: boolean;
  compress?: PdfCompressionOptions;
  watermark?: PdfWatermarkOptions;
  pageNumbers?: PdfPageNumbersOptions;
  metadata?: PdfMetadataOptions;
  pageIdsSubset?: string[];
  onProgress?: (current: number, total: number) => void;
}

function getStandardFontKey(
  family: TextFontFamily,
  bold: boolean,
  italic: boolean
): StandardFonts {
  if (family === 'Times') {
    if (bold && italic) return StandardFonts.TimesRomanBoldItalic;
    if (bold) return StandardFonts.TimesRomanBold;
    if (italic) return StandardFonts.TimesRomanItalic;
    return StandardFonts.TimesRoman;
  }
  if (family === 'Courier') {
    if (bold && italic) return StandardFonts.CourierBoldOblique;
    if (bold) return StandardFonts.CourierBold;
    if (italic) return StandardFonts.CourierOblique;
    return StandardFonts.Courier;
  }
  if (bold && italic) return StandardFonts.HelveticaBoldOblique;
  if (bold) return StandardFonts.HelveticaBold;
  if (italic) return StandardFonts.HelveticaOblique;
  return StandardFonts.Helvetica;
}

function sanitizePdfText(text: string): string {
  // Standard PDF WinAnsi encoding supports basic Latin + common punctuation.
  // Replace unsupported control chars or smart quotes gracefully so pdf-lib never throws.
  return text
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201C|\u201D/g, '"')
    .replace(/\u2013|\u2014/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '?');
}

function wrapTextLines(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const safeMax = Math.max(24, maxWidth);
  const paragraphs = sanitizePdfText(text).split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    const words = para.split(' ');
    let currentLine = '';

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      const width = font.widthOfTextAtSize(candidate, fontSize);
      if (width <= safeMax || !currentLine) {
        currentLine = candidate;
      } else {
        lines.push(currentLine);
        currentLine = word;
      }
    }
    if (currentLine) lines.push(currentLine);
  }

  return lines.length > 0 ? lines : [''];
}

function registerExtGState(
  pdfDoc: PDFDocument,
  page: PDFPage,
  opacity: number,
  blendMode?: 'Multiply'
): string {
  const gsDict = pdfDoc.context.obj({
    Type: PDFName.of('ExtGState'),
    ca: PDFNumber.of(Math.max(0, Math.min(1, opacity))),
    CA: PDFNumber.of(Math.max(0, Math.min(1, opacity))),
    ...(blendMode ? { BM: PDFName.of(blendMode) } : {}),
  });
  const gsRef = pdfDoc.context.register(gsDict);
  const name = `FolioGS_${Math.random().toString(36).slice(2, 9)}`;
  page.node.setExtGState(PDFName.of(name), gsRef);
  return name;
}

function pushObjectRotationMatrix(
  page: PDFPage,
  cx: number,
  cy: number,
  rotationDegCW: number
) {
  if (!rotationDegCW || Math.abs(rotationDegCW % 360) < 0.01) return;
  // In PDF bottom-left Y-up space, clockwise rotation is negative angle
  const rad = (-rotationDegCW * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  // Translate(cx, cy) * Rotate(rad) * Translate(-cx, -cy)
  const e = cx - cos * cx + sin * cy;
  const f = cy - sin * cx - cos * cy;
  page.pushOperators(concatTransformationMatrix(cos, sin, -sin, cos, e, f));
}

async function dataUrlToBytes(
  dataUrl: string
): Promise<{ bytes: Uint8Array; isPng: boolean }> {
  const isPng = dataUrl.startsWith('data:image/png');
  const isJpg =
    dataUrl.startsWith('data:image/jpeg') ||
    dataUrl.startsWith('data:image/jpg');

  if (isPng || isJpg) {
    const base64 = dataUrl.split(',')[1] || '';
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { bytes, isPng };
  }

  // Fallback: normalize to PNG via offscreen canvas
  const img = await loadHtmlImage(dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || 1;
  canvas.height = img.naturalHeight || 1;
  const ctx = canvas.getContext('2d');
  ctx?.drawImage(img, 0, 0);
  const pngUrl = canvas.toDataURL('image/png');
  return dataUrlToBytes(pngUrl);
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

/**
 * Draws all annotations and filled form values onto a 2D HTML canvas
 * (used for destructive redaction flattening and optional full flatten).
 */
async function drawAnnotationsToCanvas(
  ctx: CanvasRenderingContext2D,
  scale: number,
  annotations: Annotation[],
  formFields: FormField[],
  formValues: Record<string, string | boolean>
): Promise<void> {
  // Draw filled form values first so annotations render on top
  for (const field of formFields) {
    const val = formValues[field.fieldName];
    if (val === undefined || val === '' || val === false) continue;

    ctx.save();
    const x = field.x * scale;
    const y = field.y * scale;
    const w = field.width * scale;
    const h = field.height * scale;

    if (field.fieldType === 'checkbox' && val === true) {
      ctx.strokeStyle = '#14171F';
      ctx.lineWidth = Math.max(1.5, Math.min(w, h) * 0.14);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(x + w * 0.22, y + h * 0.52);
      ctx.lineTo(x + w * 0.42, y + h * 0.74);
      ctx.lineTo(x + w * 0.78, y + h * 0.28);
      ctx.stroke();
    } else if (field.fieldType === 'radio' && val === field.exportValue) {
      ctx.fillStyle = '#14171F';
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h / 2, Math.min(w, h) * 0.28, 0, Math.PI * 2);
      ctx.fill();
    } else if (typeof val === 'string' && val.trim()) {
      const fontSize = Math.max(9, Math.min(13, field.height * 0.65)) * scale;
      ctx.fillStyle = '#14171F';
      ctx.font = `400 ${fontSize}px Helvetica, Arial, sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.fillText(val, x + 3 * scale, y + h / 2, Math.max(10, w - 6 * scale));
    }
    ctx.restore();
  }

  for (const ann of annotations) {
    ctx.save();
    const x = ann.x * scale;
    const y = ann.y * scale;
    const w = ann.width * scale;
    const h = ann.height * scale;
    const cx = x + w / 2;
    const cy = y + h / 2;

    if (ann.rotation) {
      ctx.translate(cx, cy);
      ctx.rotate((ann.rotation * Math.PI) / 180);
      ctx.translate(-cx, -cy);
    }

    ctx.globalAlpha = Math.max(0, Math.min(1, ann.opacity));

    switch (ann.type) {
      case 'text': {
        const fontMap: Record<TextFontFamily, string> = {
          Helvetica: 'Helvetica, Arial, sans-serif',
          Times: '"Times New Roman", Times, serif',
          Courier: '"Courier New", Courier, monospace',
        };
        const styleStr = `${ann.italic ? 'italic ' : ''}${ann.bold ? '700 ' : '400 '}${ann.fontSize * scale}px ${fontMap[ann.fontFamily]}`;
        ctx.font = styleStr;
        ctx.fillStyle = ann.color;
        ctx.textBaseline = 'top';

        const padX = 4 * scale;
        const padY = 2 * scale;
        const maxW = Math.max(20, w - padX * 2);
        const lineHeight = ann.fontSize * 1.3 * scale;

        const paragraphs = ann.text.split('\n');
        const lines: string[] = [];
        for (const para of paragraphs) {
          if (!para) {
            lines.push('');
            continue;
          }
          const words = para.split(' ');
          let line = '';
          for (const word of words) {
            const test = line ? `${line} ${word}` : word;
            if (ctx.measureText(test).width <= maxW || !line) {
              line = test;
            } else {
              lines.push(line);
              line = word;
            }
          }
          if (line) lines.push(line);
        }

        ctx.textAlign = ann.align;
        const drawX =
          ann.align === 'center'
            ? x + w / 2
            : ann.align === 'right'
              ? x + w - padX
              : x + padX;

        lines.forEach((line, idx) => {
          ctx.fillText(line, drawX, y + padY + idx * lineHeight);
        });
        break;
      }

      case 'pen':
      case 'highlighter': {
        if (ann.points.length < 2) break;
        if (ann.type === 'highlighter') {
          ctx.globalCompositeOperation = 'multiply';
        }
        ctx.strokeStyle = ann.color;
        ctx.lineWidth = ann.strokeWidth * scale;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ann.points.forEach((pt, idx) => {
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
        drawBoxShapeOnCanvas(ctx, ann.type, x, y, w, h, {
          fillColor: ann.fillColor,
          strokeColor: ann.strokeColor,
          strokeWidth: ann.strokeWidth * scale,
          strokeStyle: ann.strokeStyle,
        });
        break;
      }

      case 'line':
      case 'arrow': {
        const sx = x + ann.start.x * w;
        const sy = y + ann.start.y * h;
        const ex = x + ann.end.x * w;
        const ey = y + ann.end.y * h;
        ctx.strokeStyle = ann.strokeColor;
        ctx.fillStyle = ann.strokeColor;
        ctx.lineWidth = ann.strokeWidth * scale;
        ctx.lineCap = 'round';
        if (ann.strokeStyle === 'dashed') {
          ctx.setLineDash([
            Math.max(4, ann.strokeWidth * scale * 3),
            Math.max(3, ann.strokeWidth * scale * 2),
          ]);
        }
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.setLineDash([]);

        if (ann.type === 'arrow') {
          const angle = Math.atan2(ey - sy, ex - sx);
          const headLen = Math.max(10, ann.strokeWidth * 4) * scale;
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
          const img = await loadHtmlImage(ann.dataUrl);
          ctx.drawImage(img, x, y, w, h);
        } catch {
          // ignore broken image data
        }
        break;
      }

      case 'redact': {
        ctx.globalAlpha = 1;
        ctx.fillStyle = ann.fillColor || '#000000';
        ctx.fillRect(x, y, w, h);
        break;
      }
    }

    ctx.restore();
  }
}

/**
 * Draws annotations natively into a pdf-lib page in vector/image form.
 */
async function drawAnnotationsToPdfPage(
  outputDoc: PDFDocument,
  pdfPage: PDFPage,
  pageModel: PageModel,
  annotations: Annotation[],
  fontCache: Map<StandardFonts, PDFFont>
): Promise<void> {
  if (annotations.length === 0) return;

  // Blank pages are created upright at [visualW, visualH] with rotation 0
  const effectiveRotation =
    pageModel.kind === 'blank'
      ? 0
      : getTotalRotation(pageModel.baseRotation, pageModel.rotation);
  const { width: visualW, height: visualH } = getVisualPageSize(pageModel);
  const box = pdfPage.getCropBox() ?? pdfPage.getMediaBox();

  const matrix = getPdfLibVisualTransformMatrix(
    box.x,
    box.y,
    box.width,
    box.height,
    effectiveRotation
  );

  // Transform into upright visual bottom-left coordinate system (0..visualW, 0..visualH)
  pdfPage.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(...matrix)
  );

  const getFont = async (key: StandardFonts): Promise<PDFFont> => {
    const cached = fontCache.get(key);
    if (cached) return cached;
    const embedded = await outputDoc.embedFont(key);
    fontCache.set(key, embedded);
    return embedded;
  };

  for (const ann of annotations) {
    // Convert top-left visual rect to bottom-left visual rect
    const bx = ann.x;
    const by = visualH - ann.y - ann.height;
    const bw = ann.width;
    const bh = ann.height;
    const cx = bx + bw / 2;
    const cy = by + bh / 2;

    pdfPage.pushOperators(pushGraphicsState());
    pushObjectRotationMatrix(pdfPage, cx, cy, ann.rotation);

    if (ann.type === 'text') {
      await drawTextAnnotationPdf(outputDoc, pdfPage, ann, bx, by, bw, bh, getFont);
    } else if (ann.type === 'pen' || ann.type === 'highlighter') {
      drawPathAnnotationPdf(outputDoc, pdfPage, ann, bx, by, bw, bh);
    } else if (isShapeAnnotation(ann)) {
      drawShapeAnnotationPdf(outputDoc, pdfPage, ann, bx, by, bw, bh);
    } else if (ann.type === 'line' || ann.type === 'arrow') {
      drawLineAnnotationPdf(outputDoc, pdfPage, ann, bx, by, bw, bh);
    } else if (ann.type === 'image' || ann.type === 'signature') {
      await drawImageAnnotationPdf(outputDoc, pdfPage, ann, bx, by, bw, bh);
    } else if (ann.type === 'redact') {
      const c = hexToRgb01(ann.fillColor || '#000000');
      pdfPage.drawRectangle({
        x: bx,
        y: by,
        width: bw,
        height: bh,
        color: rgb(c.r, c.g, c.b),
        opacity: 1,
      });
    }

    pdfPage.pushOperators(popGraphicsState());
  }

  pdfPage.pushOperators(popGraphicsState());
}

async function drawTextAnnotationPdf(
  outputDoc: PDFDocument,
  pdfPage: PDFPage,
  ann: TextAnnotation,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  getFont: (key: StandardFonts) => Promise<PDFFont>
) {
  if (!ann.text.trim()) return;
  const fontKey = getStandardFontKey(ann.fontFamily, ann.bold, ann.italic);
  const font = await getFont(fontKey);
  const padX = 4;
  const padY = 2;
  const lines = wrapTextLines(ann.text, font, ann.fontSize, bw - padX * 2);
  const lineHeight = ann.fontSize * 1.3;
  const c = hexToRgb01(ann.color);
  const gsName =
    ann.opacity < 0.99 ? registerExtGState(outputDoc, pdfPage, ann.opacity) : null;

  if (gsName) {
    pdfPage.pushOperators(setGraphicsState(gsName));
  }

  lines.forEach((line, idx) => {
    const lineW = font.widthOfTextAtSize(line, ann.fontSize);
    const drawX =
      ann.align === 'center'
        ? bx + (bw - lineW) / 2
        : ann.align === 'right'
          ? bx + bw - padX - lineW
          : bx + padX;
    // Baseline positioned from top of text box
    const baselineY = by + bh - padY - ann.fontSize * 0.88 - idx * lineHeight;

    pdfPage.drawText(line, {
      x: drawX,
      y: baselineY,
      size: ann.fontSize,
      font,
      color: rgb(c.r, c.g, c.b),
    });
  });

  // Avoid unused import lint on drawLinesOfText
  void drawLinesOfText;
}

function drawPathAnnotationPdf(
  outputDoc: PDFDocument,
  pdfPage: PDFPage,
  ann: PathAnnotation,
  bx: number,
  by: number,
  bw: number,
  bh: number
) {
  if (ann.points.length < 2) return;
  const c = hexToRgb01(ann.color);
  const gsName = registerExtGState(
    outputDoc,
    pdfPage,
    ann.opacity,
    ann.type === 'highlighter' ? 'Multiply' : undefined
  );

  const ops = [
    setGraphicsState(gsName),
    setStrokingRgbColor(c.r, c.g, c.b),
    setLineWidth(ann.strokeWidth),
    setLineCap(LineCapStyle.Round),
    setLineJoin(LineJoinStyle.Round),
  ];

  ann.points.forEach((pt, idx) => {
    const px = bx + pt.x * bw;
    // pt.y is top-down 0..1 -> invert for PDF bottom-up
    const py = by + (1 - pt.y) * bh;
    if (idx === 0) ops.push(moveTo(px, py));
    else ops.push(lineTo(px, py));
  });

  ops.push(stroke());
  pdfPage.pushOperators(...ops);
}

function drawShapeAnnotationPdf(
  outputDoc: PDFDocument,
  pdfPage: PDFPage,
  ann: ShapeAnnotation,
  bx: number,
  by: number,
  bw: number,
  bh: number
) {
  const hasFill = Boolean(ann.fillColor && ann.fillColor !== 'transparent');
  const hasStroke = Boolean(
    ann.strokeWidth > 0 && ann.strokeColor && ann.strokeColor !== 'transparent'
  );
  if (!hasFill && !hasStroke) return;

  const fillC = hasFill ? hexToRgb01(ann.fillColor) : null;
  const strokeC = hasStroke ? hexToRgb01(ann.strokeColor) : null;
  const isDashed = ann.strokeStyle === 'dashed';

  const gsName =
    ann.opacity < 0.99 ? registerExtGState(outputDoc, pdfPage, ann.opacity) : null;
  if (gsName) pdfPage.pushOperators(setGraphicsState(gsName));

  if (ann.type === 'rect' && !isDashed) {
    pdfPage.drawRectangle({
      x: bx,
      y: by,
      width: bw,
      height: bh,
      color: fillC ? rgb(fillC.r, fillC.g, fillC.b) : undefined,
      borderColor: strokeC ? rgb(strokeC.r, strokeC.g, strokeC.b) : undefined,
      borderWidth: hasStroke ? ann.strokeWidth : 0,
      opacity: ann.opacity,
      borderOpacity: ann.opacity,
    });
    return;
  }

  if (ann.type === 'ellipse' && !isDashed) {
    pdfPage.drawEllipse({
      x: bx + bw / 2,
      y: by + bh / 2,
      xScale: Math.max(0.5, bw / 2),
      yScale: Math.max(0.5, bh / 2),
      color: fillC ? rgb(fillC.r, fillC.g, fillC.b) : undefined,
      borderColor: strokeC ? rgb(strokeC.r, strokeC.g, strokeC.b) : undefined,
      borderWidth: hasStroke ? ann.strokeWidth : 0,
      opacity: ann.opacity,
      borderOpacity: ann.opacity,
    });
    return;
  }

  // Vector path operators for rounded-rect, triangle, diamond, star, and dashed rect/ellipse
  const ops = [];
  if (fillC) ops.push(setFillingRgbColor(fillC.r, fillC.g, fillC.b));
  if (strokeC) {
    ops.push(
      setStrokingRgbColor(strokeC.r, strokeC.g, strokeC.b),
      setLineWidth(ann.strokeWidth),
      setLineCap(LineCapStyle.Round),
      setLineJoin(LineJoinStyle.Round)
    );
    if (isDashed) {
      ops.push(
        setDashPattern(
          [Math.max(4, ann.strokeWidth * 3), Math.max(3, ann.strokeWidth * 2)],
          0
        )
      );
    }
  }

  if (ann.type === 'rect') {
    ops.push(
      moveTo(bx, by),
      lineTo(bx + bw, by),
      lineTo(bx + bw, by + bh),
      lineTo(bx, by + bh),
      closePath()
    );
  } else if (ann.type === 'rounded-rect') {
    const r = Math.min(bw, bh) * 0.16;
    const k = r * 0.55228475;
    ops.push(
      moveTo(bx + r, by),
      lineTo(bx + bw - r, by),
      appendBezierCurve(bx + bw - r + k, by, bx + bw, by + r - k, bx + bw, by + r),
      lineTo(bx + bw, by + bh - r),
      appendBezierCurve(bx + bw, by + bh - r + k, bx + bw - r + k, by + bh, bx + bw - r, by + bh),
      lineTo(bx + r, by + bh),
      appendBezierCurve(bx + r - k, by + bh, bx, by + bh - r + k, bx, by + bh - r),
      lineTo(bx, by + r),
      appendBezierCurve(bx, by + r - k, bx + r - k, by, bx + r, by),
      closePath()
    );
  } else if (ann.type === 'ellipse') {
    const rx = bw / 2;
    const ry = bh / 2;
    const cx = bx + rx;
    const cy = by + ry;
    const kx = rx * 0.55228475;
    const ky = ry * 0.55228475;
    ops.push(
      moveTo(cx + rx, cy),
      appendBezierCurve(cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry),
      appendBezierCurve(cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy),
      appendBezierCurve(cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry),
      appendBezierCurve(cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy),
      closePath()
    );
  } else {
    const verts = getPolygonVertices(ann.type);
    verts.forEach((v, idx) => {
      const px = bx + v.x * bw;
      const py = by + (1 - v.y) * bh;
      if (idx === 0) ops.push(moveTo(px, py));
      else ops.push(lineTo(px, py));
    });
    ops.push(closePath());
  }

  if (hasFill && hasStroke) ops.push(fillAndStroke());
  else if (hasFill) ops.push(fill());
  else if (hasStroke) ops.push(stroke());

  pdfPage.pushOperators(...ops);

  void drawRectangle;
  void drawEllipse;
}

function drawLineAnnotationPdf(
  outputDoc: PDFDocument,
  pdfPage: PDFPage,
  ann: LineAnnotation,
  bx: number,
  by: number,
  bw: number,
  bh: number
) {
  const c = hexToRgb01(ann.strokeColor);
  const sx = bx + ann.start.x * bw;
  const sy = by + (1 - ann.start.y) * bh;
  const ex = bx + ann.end.x * bw;
  const ey = by + (1 - ann.end.y) * bh;

  const gsName = registerExtGState(outputDoc, pdfPage, ann.opacity);
  const lineOps = [
    setGraphicsState(gsName),
    setStrokingRgbColor(c.r, c.g, c.b),
    setLineWidth(ann.strokeWidth),
    setLineCap(LineCapStyle.Round),
  ];
  if (ann.strokeStyle === 'dashed') {
    lineOps.push(
      setDashPattern(
        [Math.max(4, ann.strokeWidth * 3), Math.max(3, ann.strokeWidth * 2)],
        0
      )
    );
  }
  lineOps.push(moveTo(sx, sy), lineTo(ex, ey), stroke());
  pdfPage.pushOperators(...lineOps);

  if (ann.type === 'arrow') {
    const angle = Math.atan2(ey - sy, ex - sx);
    const headLen = Math.max(10, ann.strokeWidth * 4);
    const p1x = ex - headLen * Math.cos(angle - Math.PI / 6);
    const p1y = ey - headLen * Math.sin(angle - Math.PI / 6);
    const p2x = ex - headLen * Math.cos(angle + Math.PI / 6);
    const p2y = ey - headLen * Math.sin(angle + Math.PI / 6);

    pdfPage.pushOperators(
      setDashPattern([], 0),
      setFillingRgbColor(c.r, c.g, c.b),
      moveTo(ex, ey),
      lineTo(p1x, p1y),
      lineTo(p2x, p2y),
      closePath(),
      fill()
    );
  }
}

async function drawImageAnnotationPdf(
  outputDoc: PDFDocument,
  pdfPage: PDFPage,
  ann: ImageAnnotation | SignatureAnnotation,
  bx: number,
  by: number,
  bw: number,
  bh: number
) {
  try {
    const { bytes, isPng } = await dataUrlToBytes(ann.dataUrl);
    const embedded = isPng
      ? await outputDoc.embedPng(bytes)
      : await outputDoc.embedJpg(bytes);

    pdfPage.drawImage(embedded, {
      x: bx,
      y: by,
      width: bw,
      height: bh,
      opacity: Math.max(0, Math.min(1, ann.opacity)),
    });
  } catch {
    // Skip corrupted image gracefully
  }
}

function drawWatermarkOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scale: number,
  wm: PdfWatermarkOptions
) {
  if (!wm.enabled || !wm.text.trim()) return;
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.rotate((wm.angle * Math.PI) / 180);
  ctx.globalAlpha = Math.max(0.05, Math.min(1, wm.opacity));
  ctx.fillStyle = wm.color || '#64748B';
  ctx.font = `600 ${wm.fontSize * scale}px Helvetica, Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(wm.text.trim(), 0, 0);
  ctx.restore();
}

function drawPageNumberOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scale: number,
  pageIdx: number,
  total: number,
  pn: PdfPageNumbersOptions
) {
  if (!pn.enabled) return;
  const num = pn.startAt + pageIdx;
  const label =
    pn.format === 'n-of-total' ? `Page ${num} of ${total}` : `${num}`;
  const margin = 24 * scale;
  ctx.save();
  ctx.fillStyle = '#334155';
  ctx.font = `500 ${10 * scale}px Helvetica, Arial, sans-serif`;
  ctx.textBaseline = 'middle';
  if (pn.position === 'bottom-center') {
    ctx.textAlign = 'center';
    ctx.fillText(label, width / 2, height - margin);
  } else if (pn.position === 'bottom-right') {
    ctx.textAlign = 'right';
    ctx.fillText(label, width - margin, height - margin);
  } else {
    ctx.textAlign = 'right';
    ctx.fillText(label, width - margin, margin);
  }
  ctx.restore();
}

async function drawOverlaysOnPdfPage(
  outputDoc: PDFDocument,
  pdfPage: PDFPage,
  pageModel: PageModel,
  pageIdx: number,
  total: number,
  fontCache: Map<StandardFonts, PDFFont>,
  watermark?: PdfWatermarkOptions,
  pageNumbers?: PdfPageNumbersOptions
) {
  const hasWm = Boolean(watermark?.enabled && watermark.text.trim());
  const hasPn = Boolean(pageNumbers?.enabled);
  if (!hasWm && !hasPn) return;

  const effectiveRotation =
    pageModel.kind === 'blank'
      ? 0
      : getTotalRotation(pageModel.baseRotation, pageModel.rotation);
  const { width: visualW, height: visualH } = getVisualPageSize(pageModel);
  const box = pdfPage.getCropBox() ?? pdfPage.getMediaBox();
  const matrix = getPdfLibVisualTransformMatrix(
    box.x,
    box.y,
    box.width,
    box.height,
    effectiveRotation
  );

  const getFont = async (key: StandardFonts) => {
    const cached = fontCache.get(key);
    if (cached) return cached;
    const embedded = await outputDoc.embedFont(key);
    fontCache.set(key, embedded);
    return embedded;
  };

  pdfPage.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(...matrix)
  );

  if (hasWm && watermark) {
    const font = await getFont(StandardFonts.HelveticaBold);
    const text = sanitizePdfText(watermark.text.trim());
    const fontSize = watermark.fontSize;
    const textW = font.widthOfTextAtSize(text, fontSize);
    const c = hexToRgb01(watermark.color || '#64748B');
    const gsName = registerExtGState(outputDoc, pdfPage, watermark.opacity);

    pdfPage.pushOperators(pushGraphicsState(), setGraphicsState(gsName));
    pushObjectRotationMatrix(pdfPage, visualW / 2, visualH / 2, watermark.angle);
    pdfPage.drawText(text, {
      x: (visualW - textW) / 2,
      y: visualH / 2 - fontSize * 0.35,
      size: fontSize,
      font,
      color: rgb(c.r, c.g, c.b),
    });
    pdfPage.pushOperators(popGraphicsState());
  }

  if (hasPn && pageNumbers) {
    const font = await getFont(StandardFonts.Helvetica);
    const num = pageNumbers.startAt + pageIdx;
    const label =
      pageNumbers.format === 'n-of-total'
        ? `Page ${num} of ${total}`
        : `${num}`;
    const size = 10;
    const textW = font.widthOfTextAtSize(label, size);
    const margin = 24;
    const drawX =
      pageNumbers.position === 'bottom-center'
        ? (visualW - textW) / 2
        : visualW - margin - textW;
    const drawY =
      pageNumbers.position === 'top-right' ? visualH - margin : margin;

    pdfPage.drawText(label, {
      x: drawX,
      y: drawY,
      size,
      font,
      color: rgb(0.2, 0.25, 0.33),
    });
  }

  pdfPage.pushOperators(popGraphicsState());
}

function applyGrayscaleToCanvas(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = Math.round(d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114);
    d[i] = lum;
    d[i + 1] = lum;
    d[i + 2] = lum;
  }
  ctx.putImageData(imgData, 0, 0);
}

export async function exportEditedPdf(
  options: ExportOptions
): Promise<Uint8Array> {
  const {
    pages,
    annotations,
    formFields,
    formValues,
    flattenAll = false,
    grayscale = false,
    compress,
    watermark,
    pageNumbers,
    metadata,
    pageIdsSubset,
    onProgress,
  } = options;

  const targetPages = pageIdsSubset?.length
    ? pages.filter((p) => pageIdsSubset.includes(p.id))
    : pages;

  const outputDoc = await PDFDocument.create();
  const sourcePdfCache = new Map<string, PDFDocument>();
  const fontCache = new Map<StandardFonts, PDFFont>();

  const loadSourcePdfLibDoc = async (
    sourceId: string
  ): Promise<PDFDocument | null> => {
    const cached = sourcePdfCache.get(sourceId);
    if (cached) return cached;
    const entry = getPdfSourceEntry(sourceId);
    if (!entry) return null;
    try {
      const loaded = await PDFDocument.load(entry.bytes, {
        ignoreEncryption: true,
        updateMetadata: false,
      });
      sourcePdfCache.set(sourceId, loaded);
      return loaded;
    } catch {
      return null;
    }
  };

  for (let i = 0; i < targetPages.length; i++) {
    const pageModel = targetPages[i];
    onProgress?.(i + 1, targetPages.length);

    const pageAnnots = annotations.filter((a) => a.pageId === pageModel.id);
    const pageFields = formFields.filter((f) => f.pageId === pageModel.id);
    const hasRedaction = pageAnnots.some((a) => a.type === 'redact');
    const shouldRasterize =
      flattenAll || hasRedaction || grayscale || Boolean(compress?.enabled);

    const { width: visualW, height: visualH } = getVisualPageSize(pageModel);

    if (shouldRasterize) {
      const dpiScale = compress?.enabled ? compress.dpiScale : 2.5;
      const jpegQuality = compress?.enabled ? compress.jpegQuality : 0.92;
      const offscreen = await renderPageOffscreen(pageModel, dpiScale);
      const ctx = offscreen.getContext('2d');
      if (ctx) {
        const effectiveScale = offscreen.width / visualW;
        await drawAnnotationsToCanvas(
          ctx,
          effectiveScale,
          pageAnnots,
          pageFields,
          formValues
        );
        if (watermark?.enabled) {
          drawWatermarkOnCanvas(
            ctx,
            offscreen.width,
            offscreen.height,
            effectiveScale,
            watermark
          );
        }
        if (pageNumbers?.enabled) {
          drawPageNumberOnCanvas(
            ctx,
            offscreen.width,
            offscreen.height,
            effectiveScale,
            i,
            targetPages.length,
            pageNumbers
          );
        }
        if (grayscale) {
          applyGrayscaleToCanvas(offscreen);
        }
      }

      const jpegDataUrl = offscreen.toDataURL('image/jpeg', jpegQuality);
      const { bytes } = await dataUrlToBytes(jpegDataUrl);
      const embeddedImg = await outputDoc.embedJpg(bytes);
      const newPage = outputDoc.addPage([visualW, visualH]);
      newPage.drawImage(embeddedImg, {
        x: 0,
        y: 0,
        width: visualW,
        height: visualH,
      });
      continue;
    }

    // Non-flattened path: preserve vector PDF content & AcroForms
    let pdfPage: PDFPage;

    if (
      pageModel.kind === 'pdf' &&
      pageModel.sourceId &&
      pageModel.sourcePageIndex !== undefined
    ) {
      const srcDoc = await loadSourcePdfLibDoc(pageModel.sourceId);
      if (srcDoc) {
        try {
          const srcForm = srcDoc.getForm();
          for (const field of pageFields) {
            const val = formValues[field.fieldName];
            if (val === undefined) continue;
            try {
              const pdfField = srcForm.getField(field.fieldName);
              if (pdfField instanceof PDFTextField) {
                pdfField.setText(sanitizePdfText(String(val)));
              } else if (pdfField instanceof PDFCheckBox) {
                if (val) pdfField.check();
                else pdfField.uncheck();
              } else if (
                (pdfField instanceof PDFRadioGroup ||
                  pdfField instanceof PDFDropdown) &&
                typeof val === 'string' &&
                val
              ) {
                pdfField.select(val);
              }
            } catch {
              // Individual field may be unsupported or read-only
            }
          }
        } catch {
          // Document has no AcroForm dictionary
        }

        const [copied] = await outputDoc.copyPages(srcDoc, [
          pageModel.sourcePageIndex,
        ]);
        pdfPage = outputDoc.addPage(copied);
        const totalRot = getTotalRotation(
          pageModel.baseRotation,
          pageModel.rotation
        );
        pdfPage.setRotation(degrees(totalRot));
      } else {
        const offscreen = await renderPageOffscreen(pageModel, 2.5);
        const ctx = offscreen.getContext('2d');
        if (ctx) {
          const effectiveScale = offscreen.width / visualW;
          await drawAnnotationsToCanvas(
            ctx,
            effectiveScale,
            pageAnnots,
            pageFields,
            formValues
          );
          if (watermark?.enabled) {
            drawWatermarkOnCanvas(
              ctx,
              offscreen.width,
              offscreen.height,
              effectiveScale,
              watermark
            );
          }
          if (pageNumbers?.enabled) {
            drawPageNumberOnCanvas(
              ctx,
              offscreen.width,
              offscreen.height,
              effectiveScale,
              i,
              targetPages.length,
              pageNumbers
            );
          }
        }
        const jpegDataUrl = offscreen.toDataURL('image/jpeg', 0.92);
        const { bytes } = await dataUrlToBytes(jpegDataUrl);
        const embeddedImg = await outputDoc.embedJpg(bytes);
        const fallbackPage = outputDoc.addPage([visualW, visualH]);
        fallbackPage.drawImage(embeddedImg, {
          x: 0,
          y: 0,
          width: visualW,
          height: visualH,
        });
        continue;
      }
    } else {
      pdfPage = outputDoc.addPage([visualW, visualH]);
    }

    await drawAnnotationsToPdfPage(
      outputDoc,
      pdfPage,
      pageModel,
      pageAnnots,
      fontCache
    );

    await drawOverlaysOnPdfPage(
      outputDoc,
      pdfPage,
      pageModel,
      i,
      targetPages.length,
      fontCache,
      watermark,
      pageNumbers
    );
  }

  // Sync AcroForm values on outputDoc directly
  try {
    const outForm = outputDoc.getForm();
    const outFields = outForm.getFields();
    if (outFields.length > 0) {
      for (const [fieldName, val] of Object.entries(formValues)) {
        try {
          const pdfField = outForm.getField(fieldName);
          if (pdfField instanceof PDFTextField && typeof val === 'string') {
            pdfField.setText(sanitizePdfText(val));
          } else if (
            pdfField instanceof PDFCheckBox &&
            typeof val === 'boolean'
          ) {
            if (val) pdfField.check();
            else pdfField.uncheck();
          } else if (
            (pdfField instanceof PDFRadioGroup ||
              pdfField instanceof PDFDropdown) &&
            typeof val === 'string' &&
            val
          ) {
            pdfField.select(val);
          }
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // No form in output doc
  }

  // Apply or strip PDF document metadata
  if (metadata?.stripAll) {
    outputDoc.setTitle('');
    outputDoc.setAuthor('');
    outputDoc.setSubject('');
    outputDoc.setKeywords([]);
    outputDoc.setCreator('');
    outputDoc.setProducer('');
  } else if (metadata) {
    if (metadata.title !== undefined) outputDoc.setTitle(metadata.title);
    if (metadata.author !== undefined) outputDoc.setAuthor(metadata.author);
    if (metadata.subject !== undefined) outputDoc.setSubject(metadata.subject);
  }

  return outputDoc.save({ useObjectStreams: true });
}

export async function exportPdfPagesToImages(options: {
  pages: PageModel[];
  annotations: Annotation[];
  formFields: FormField[];
  formValues: Record<string, string | boolean>;
  pageIdsSubset?: string[];
  format: 'image/png' | 'image/jpeg' | 'image/webp';
  quality: number;
  dpiScale: number;
  baseFileName: string;
  onProgress?: (current: number, total: number) => void;
}): Promise<{ blob: Blob; downloadName: string }> {
  const {
    pages,
    annotations,
    formFields,
    formValues,
    pageIdsSubset,
    format,
    quality,
    dpiScale,
    baseFileName,
    onProgress,
  } = options;

  const targetPages = pageIdsSubset?.length
    ? pages.filter((p) => pageIdsSubset.includes(p.id))
    : pages;

  const ext =
    format === 'image/png' ? 'png' : format === 'image/webp' ? 'webp' : 'jpg';
  const cleanBase =
    baseFileName.replace(/\.pdf$/i, '').trim() || 'document';

  const renderPageBlob = async (pageModel: PageModel): Promise<Blob> => {
    const { width: visualW } = getVisualPageSize(pageModel);
    const offscreen = await renderPageOffscreen(pageModel, dpiScale);
    const ctx = offscreen.getContext('2d');
    if (ctx) {
      const pageAnnots = annotations.filter((a) => a.pageId === pageModel.id);
      const pageFields = formFields.filter((f) => f.pageId === pageModel.id);
      const effectiveScale = offscreen.width / visualW;
      await drawAnnotationsToCanvas(
        ctx,
        effectiveScale,
        pageAnnots,
        pageFields,
        formValues
      );
    }

    return new Promise<Blob>((resolve, reject) => {
      offscreen.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Image encode failed'));
        },
        format,
        format === 'image/png' ? undefined : quality
      );
    });
  };

  if (targetPages.length === 1) {
    onProgress?.(1, 1);
    const actualIdx = pages.findIndex((p) => p.id === targetPages[0].id);
    const pageLabelNum = actualIdx >= 0 ? actualIdx + 1 : 1;
    const blob = await renderPageBlob(targetPages[0]);
    return {
      blob,
      downloadName: `${cleanBase}-page-${pageLabelNum}.${ext}`,
    };
  }

  const zip = new JSZip();
  const padLen = String(pages.length).length;

  for (let i = 0; i < targetPages.length; i++) {
    onProgress?.(i + 1, targetPages.length);
    const blob = await renderPageBlob(targetPages[i]);
    const actualIdx = pages.findIndex((p) => p.id === targetPages[i].id);
    const pageNum = String(actualIdx >= 0 ? actualIdx + 1 : i + 1).padStart(
      padLen,
      '0'
    );
    zip.file(`${cleanBase}-page-${pageNum}.${ext}`, blob);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  return {
    blob: zipBlob,
    downloadName: `${cleanBase}-images.zip`,
  };
}

export function triggerPdfDownload(bytes: Uint8Array, fileName: string): void {
  const safeName = fileName.toLowerCase().endsWith('.pdf')
    ? fileName
    : `${fileName || 'document'}.pdf`;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
