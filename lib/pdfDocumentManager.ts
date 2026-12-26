import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import type { FormField, PageModel, PageRotation } from '@/store/types';
import {
  generateId,
  getTotalRotation,
  normalizeRotation,
} from '@/lib/coordinates';

export type PdfLoadErrorCode =
  | 'PASSWORD_REQUIRED'
  | 'INCORRECT_PASSWORD'
  | 'CORRUPT_FILE'
  | 'EMPTY_FILE'
  | 'UNKNOWN';

export class PdfLoadError extends Error {
  code: PdfLoadErrorCode;

  constructor(code: PdfLoadErrorCode, message: string) {
    super(message);
    this.name = 'PdfLoadError';
    this.code = code;
  }
}

interface PdfSourceEntry {
  id: string;
  fileName: string;
  bytes: Uint8Array;
  password?: string;
  doc: PDFDocumentProxy;
  destroy: () => Promise<void> | void;
}

interface CanvasRenderControl {
  token: number;
  activeTask: RenderTask | null;
}

const sources = new Map<string, PdfSourceEntry>();
const canvasControls = new WeakMap<HTMLCanvasElement, CanvasRenderControl>();

let pdfjsLibPromise: Promise<typeof import('pdfjs-dist')> | null = null;

async function getPdfJs() {
  if (!pdfjsLibPromise) {
    pdfjsLibPromise = import('pdfjs-dist').then((pdfjs) => {
      if (
        typeof window !== 'undefined' &&
        !pdfjs.GlobalWorkerOptions.workerSrc
      ) {
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/build/pdf.worker.min.mjs',
          import.meta.url
        ).toString();
      }
      return pdfjs;
    });
  }
  return pdfjsLibPromise;
}

export interface LoadedPdfResult {
  sourceId: string;
  pages: PageModel[];
  formFields: FormField[];
  initialFormValues: Record<string, string | boolean>;
  pageCount: number;
}

export async function loadPdfSource(
  rawBytes: Uint8Array,
  fileName: string,
  password?: string
): Promise<LoadedPdfResult> {
  if (!rawBytes || rawBytes.byteLength === 0) {
    throw new PdfLoadError('EMPTY_FILE', 'This file appears to be empty.');
  }

  const pdfjs = await getPdfJs();
  // Keep an intact copy of bytes in memory because pdf.js transfers its buffer to the worker
  const preservedBytes = rawBytes.slice();
  const workerBytes = rawBytes.slice();

  let doc: PDFDocumentProxy;
  let destroyFn: () => Promise<void> | void;
  try {
    const loadingTask = pdfjs.getDocument({
      data: workerBytes,
      password,
      useSystemFonts: true,
    });
    doc = await loadingTask.promise;
    destroyFn = () => loadingTask.destroy();
  } catch (err: unknown) {
    const error = err as { name?: string; code?: number; message?: string };
    if (error?.name === 'PasswordException') {
      if (error.code === 2) {
        throw new PdfLoadError(
          'INCORRECT_PASSWORD',
          'Incorrect password. Please try again.'
        );
      }
      throw new PdfLoadError(
        'PASSWORD_REQUIRED',
        'This PDF is password-protected.'
      );
    }
    throw new PdfLoadError(
      'CORRUPT_FILE',
      'Unable to read this PDF. The file may be damaged or unsupported.'
    );
  }

  const sourceId = generateId();
  sources.set(sourceId, {
    id: sourceId,
    fileName,
    bytes: preservedBytes,
    password,
    doc,
    destroy: destroyFn,
  });

  const pages: PageModel[] = [];
  const formFields: FormField[] = [];
  const initialFormValues: Record<string, string | boolean> = {};

  for (let i = 0; i < doc.numPages; i++) {
    const pdfPage = await doc.getPage(i + 1);
    const baseRotation = normalizeRotation(pdfPage.rotate || 0) as PageRotation;
    const unrotatedViewport = pdfPage.getViewport({ scale: 1, rotation: 0 });
    const visualViewport = pdfPage.getViewport({
      scale: 1,
      rotation: baseRotation,
    });

    const pageId = generateId();
    pages.push({
      id: pageId,
      kind: 'pdf',
      sourceId,
      sourcePageIndex: i,
      rawWidth: unrotatedViewport.width,
      rawHeight: unrotatedViewport.height,
      baseRotation,
      rotation: 0,
    });

    // Detect AcroForm widgets on this page
    try {
      const annots = await pdfPage.getAnnotations();
      for (const annot of annots) {
        if (annot.subtype !== 'Widget' || !annot.rect || !annot.fieldName) {
          continue;
        }
        const p1 = visualViewport.convertToViewportPoint(
          annot.rect[0],
          annot.rect[1]
        );
        const p2 = visualViewport.convertToViewportPoint(
          annot.rect[2],
          annot.rect[3]
        );
        const minX = Math.min(p1[0], p2[0]);
        const maxX = Math.max(p1[0], p2[0]);
        const minY = Math.min(p1[1], p2[1]);
        const maxY = Math.max(p1[1], p2[1]);
        const width = maxX - minX;
        const height = maxY - minY;
        if (width < 4 || height < 4) continue;

        let fieldType: FormField['fieldType'] | null = null;
        let defaultValue: string | boolean = '';
        let options: string[] | undefined;
        let exportValue: string | undefined;

        if (annot.fieldType === 'Tx') {
          fieldType = 'text';
          defaultValue =
            typeof annot.fieldValue === 'string' ? annot.fieldValue : '';
        } else if (annot.fieldType === 'Btn') {
          if (annot.pushButton) continue;
          if (annot.radioButton) {
            fieldType = 'radio';
            exportValue =
              typeof annot.buttonValue === 'string'
                ? annot.buttonValue
                : 'On';
            defaultValue =
              typeof annot.fieldValue === 'string' ? annot.fieldValue : '';
          } else {
            fieldType = 'checkbox';
            const val = annot.fieldValue;
            defaultValue = Boolean(val && val !== 'Off');
          }
        } else if (annot.fieldType === 'Ch') {
          fieldType = 'select';
          if (Array.isArray(annot.options)) {
            options = annot.options.map(
              (opt: { exportValue?: string; displayValue?: string } | string) =>
                typeof opt === 'string'
                  ? opt
                  : opt.displayValue ?? opt.exportValue ?? ''
            );
          }
          defaultValue = Array.isArray(annot.fieldValue)
            ? String(annot.fieldValue[0] ?? '')
            : typeof annot.fieldValue === 'string'
              ? annot.fieldValue
              : '';
        }

        if (!fieldType) continue;

        const fieldId = `${pageId}::${annot.fieldName}::${annot.id ?? generateId()}`;
        formFields.push({
          id: fieldId,
          pageId,
          fieldName: annot.fieldName,
          fieldType,
          x: minX,
          y: minY,
          width,
          height,
          multiLine: Boolean(annot.multiLine),
          options,
          exportValue,
          defaultValue,
          readOnly: Boolean(annot.readOnly),
        });

        if (!(annot.fieldName in initialFormValues)) {
          initialFormValues[annot.fieldName] = defaultValue;
        }
      }
    } catch {
      // Non-fatal: some PDFs have malformed annotation dictionaries
    }
  }

  return {
    sourceId,
    pages,
    formFields,
    initialFormValues,
    pageCount: doc.numPages,
  };
}

export function getPdfSourceEntry(sourceId: string): PdfSourceEntry | undefined {
  return sources.get(sourceId);
}

export function disposeAllPdfSources(keepSourceIds?: Set<string>): void {
  for (const [id, entry] of sources.entries()) {
    if (keepSourceIds?.has(id)) continue;
    try {
      void entry.destroy();
    } catch {
      // ignore cleanup error
    }
    sources.delete(id);
  }
}

function getCanvasControl(canvas: HTMLCanvasElement): CanvasRenderControl {
  let ctrl = canvasControls.get(canvas);
  if (!ctrl) {
    ctrl = { token: 0, activeTask: null };
    canvasControls.set(canvas, ctrl);
  }
  return ctrl;
}

export function cancelCanvasRender(canvas: HTMLCanvasElement): void {
  const ctrl = canvasControls.get(canvas);
  if (!ctrl) return;
  ctrl.token += 1;
  if (ctrl.activeTask) {
    try {
      ctrl.activeTask.cancel();
    } catch {
      // ignore
    }
    ctrl.activeTask = null;
  }
}

/**
 * Renders a PageModel onto a target <canvas> at devicePixelRatio using double-buffering.
 * Double-buffering prevents concurrent pdf.js render() collisions on the same canvas
 * and eliminates white flicker during zoom/resize/rotation.
 */
export async function renderPageToCanvas(
  page: PageModel,
  canvas: HTMLCanvasElement,
  scale: number,
  options?: { maxDpr?: number; forceDpr?: number }
): Promise<boolean> {
  const ctrl = getCanvasControl(canvas);
  ctrl.token += 1;
  const myToken = ctrl.token;

  if (ctrl.activeTask) {
    try {
      ctrl.activeTask.cancel();
    } catch {
      // ignore
    }
    ctrl.activeTask = null;
  }

  const dpr =
    options?.forceDpr ??
    Math.min(
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      options?.maxDpr ?? 2.5
    );

  const totalRotation = getTotalRotation(page.baseRotation, page.rotation);

  // Blank page path
  if (
    page.kind === 'blank' ||
    !page.sourceId ||
    page.sourcePageIndex === undefined
  ) {
    const visualW =
      totalRotation === 90 || totalRotation === 270
        ? page.rawHeight
        : page.rawWidth;
    const visualH =
      totalRotation === 90 || totalRotation === 270
        ? page.rawWidth
        : page.rawHeight;

    canvas.width = Math.max(1, Math.floor(visualW * scale * dpr));
    canvas.height = Math.max(1, Math.floor(visualH * scale * dpr));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    return true;
  }

  const entry = sources.get(page.sourceId);
  if (!entry) return false;

  const pdfPage = await entry.doc.getPage(page.sourcePageIndex + 1);
  if (ctrl.token !== myToken) return false;

  let effectiveViewport = pdfPage.getViewport({
    scale: scale * dpr,
    rotation: totalRotation,
  });

  // Cap max backing canvas dimension so 400% zoom stays within browser GPU texture limits
  const maxDim = 4096;
  if (effectiveViewport.width > maxDim || effectiveViewport.height > maxDim) {
    const ratio = Math.min(
      maxDim / effectiveViewport.width,
      maxDim / effectiveViewport.height
    );
    effectiveViewport = pdfPage.getViewport({
      scale: scale * dpr * ratio,
      rotation: totalRotation,
    });
  }

  const targetW = Math.max(1, Math.floor(effectiveViewport.width));
  const targetH = Math.max(1, Math.floor(effectiveViewport.height));

  // Render onto a dedicated offscreen buffer canvas so pdf.js NEVER collides on the visible canvas
  const bufferCanvas = document.createElement('canvas');
  bufferCanvas.width = targetW;
  bufferCanvas.height = targetH;
  const bufferCtx = bufferCanvas.getContext('2d', { alpha: false });
  if (bufferCtx) {
    bufferCtx.fillStyle = '#FFFFFF';
    bufferCtx.fillRect(0, 0, targetW, targetH);
  }

  const renderTask = pdfPage.render({
    canvas: bufferCanvas,
    viewport: effectiveViewport,
  });
  ctrl.activeTask = renderTask;

  try {
    await renderTask.promise;
  } catch (err: unknown) {
    const error = err as { name?: string };
    if (error?.name === 'RenderingCancelledException') {
      return false;
    }
    throw err;
  } finally {
    if (ctrl.activeTask === renderTask) {
      ctrl.activeTask = null;
    }
  }

  // Only blit if this render is still the latest requested for this canvas
  if (ctrl.token !== myToken) {
    return false;
  }

  canvas.width = targetW;
  canvas.height = targetH;

  const displayCtx = canvas.getContext('2d', { alpha: false });
  if (displayCtx) {
    displayCtx.fillStyle = '#FFFFFF';
    displayCtx.fillRect(0, 0, targetW, targetH);
    displayCtx.drawImage(bufferCanvas, 0, 0);
  }

  return true;
}

/**
 * Renders a PageModel to a standalone high-DPI offscreen canvas
 * (used for destructive redaction flattening and optional full export flattening).
 */
export async function renderPageOffscreen(
  page: PageModel,
  dpiScale = 2.5
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  await renderPageToCanvas(page, canvas, dpiScale, { forceDpr: 1 });
  return canvas;
}
