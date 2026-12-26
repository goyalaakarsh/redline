'use client';

import { create } from 'zustand';
import type { ExifMetadata } from '@/lib/exif';
import {
  DEFAULT_IMAGE_ADJUSTMENTS,
  IMAGE_PRESETS,
  getRotatedBaseDimensions,
  type ImageAdjustments,
  type ImageCropRect,
  type ImageStudioObject,
  type ImageTransformState,
  type PrivacyMode,
} from '@/lib/imageEngine';
import type {
  ShapeToolType,
  StrokeStyle,
  TextAlign,
  TextFontFamily,
} from '@/store/types';
import { generateId } from '@/lib/coordinates';
import { isShapeToolType } from '@/lib/shapes';

export type ImageStudioTool =
  | 'select'
  | 'crop'
  | 'adjust'
  | 'transform'
  | 'text'
  | 'pen'
  | 'highlighter'
  | 'rect'
  | 'rounded-rect'
  | 'ellipse'
  | 'triangle'
  | 'diamond'
  | 'star'
  | 'line'
  | 'arrow'
  | 'privacy'
  | 'signature'
  | 'qr';

interface ImageSnapshot {
  adjustments: ImageAdjustments;
  transform: ImageTransformState;
  objects: ImageStudioObject[];
}

export interface ImageToolDefaults {
  text: {
    fontFamily: TextFontFamily;
    fontSize: number;
    color: string;
    bold: boolean;
    italic: boolean;
    align: TextAlign;
    opacity: number;
  };
  pen: {
    color: string;
    strokeWidth: number;
    opacity: number;
  };
  highlighter: {
    color: string;
    strokeWidth: number;
    opacity: number;
  };
  shape: {
    strokeColor: string;
    fillColor: string;
    strokeWidth: number;
    strokeStyle: StrokeStyle;
    opacity: number;
  };
  privacy: {
    mode: PrivacyMode;
    intensity: number;
    fillColor: string;
  };
}

export interface PendingImageStamp {
  dataUrl: string;
  label?: string;
  naturalWidth: number;
  naturalHeight: number;
  kind: 'signature' | 'image';
  inkColor?: string;
}

const MAX_HISTORY = 50;

const DEFAULT_DEFAULTS: ImageToolDefaults = {
  text: {
    fontFamily: 'Helvetica',
    fontSize: 28,
    color: '#141416',
    bold: false,
    italic: false,
    align: 'left',
    opacity: 1,
  },
  pen: {
    color: '#EF4444',
    strokeWidth: 4,
    opacity: 1,
  },
  highlighter: {
    color: '#FACC15',
    strokeWidth: 26,
    opacity: 0.42,
  },
  shape: {
    strokeColor: '#EF4444',
    fillColor: 'transparent',
    strokeWidth: 3,
    strokeStyle: 'solid',
    opacity: 1,
  },
  privacy: {
    mode: 'pixelate',
    intensity: 14,
    fillColor: '#000000',
  },
};

interface ImageStoreState {
  isLoaded: boolean;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  sourceDataUrl: string;
  naturalWidth: number;
  naturalHeight: number;
  exif: ExifMetadata | null;

  adjustments: ImageAdjustments;
  transform: ImageTransformState;
  objects: ImageStudioObject[];

  activeTool: ImageStudioTool;
  lastShapeTool: ShapeToolType;
  selectedObjectId: string | null;
  editingTextId: string | null;
  pendingStamp: PendingImageStamp | null;

  // Draft crop state while crop tool is open
  draftCrop: ImageCropRect | null;
  cropAspect: number | null; // null = free

  zoom: number;
  zoomMode: 'fit' | 'custom';
  compareOriginal: boolean;
  exportOpen: boolean;

  toolDefaults: ImageToolDefaults;
  past: ImageSnapshot[];
  future: ImageSnapshot[];

  // Actions
  loadImage: (params: {
    fileName: string;
    fileSizeBytes: number;
    mimeType: string;
    dataUrl: string;
    naturalWidth: number;
    naturalHeight: number;
    exif: ExifMetadata;
  }) => void;
  closeImage: () => void;
  setFileName: (name: string) => void;
  setActiveTool: (tool: ImageStudioTool) => void;
  selectObject: (id: string | null) => void;
  setEditingTextId: (id: string | null) => void;
  setPendingStamp: (stamp: PendingImageStamp | null) => void;
  setZoom: (zoom: number, mode?: 'fit' | 'custom') => void;
  setZoomMode: (mode: 'fit' | 'custom') => void;
  setCompareOriginal: (val: boolean) => void;
  setExportOpen: (open: boolean) => void;

  // Adjustments
  updateAdjustments: (
    patch: Partial<ImageAdjustments>,
    recordHistory?: boolean
  ) => void;
  applyPreset: (presetId: string) => void;
  resetAdjustments: () => void;

  // Transform & Crop
  rotate90: (dir: 'cw' | 'ccw') => void;
  flip: (axis: 'h' | 'v') => void;
  setStraighten: (deg: number, recordHistory?: boolean) => void;
  resizeTarget: (width: number, height: number) => void;
  setDraftCrop: (crop: ImageCropRect | null) => void;
  setCropAspect: (aspect: number | null) => void;
  commitCrop: () => void;
  resetCrop: () => void;

  // Objects
  updateToolDefaults: <K extends keyof ImageToolDefaults>(
    category: K,
    patch: Partial<ImageToolDefaults[K]>
  ) => void;
  addObject: (obj: ImageStudioObject, recordHistory?: boolean) => void;
  updateObject: (
    id: string,
    patch: Partial<ImageStudioObject>,
    recordHistory?: boolean
  ) => void;
  deleteObject: (id: string) => void;
  duplicateSelected: () => void;
  bringForward: (id: string) => void;
  sendBackward: (id: string) => void;

  // History
  captureSnapshot: () => ImageSnapshot;
  pushSnapshot: (snap: ImageSnapshot) => void;
  undo: () => void;
  redo: () => void;
}

function makeSnapshot(s: ImageStoreState): ImageSnapshot {
  return {
    adjustments: { ...s.adjustments },
    transform: structuredClone(s.transform),
    objects: structuredClone(s.objects),
  };
}

function pushPast(past: ImageSnapshot[], snap: ImageSnapshot): ImageSnapshot[] {
  const next = [...past, snap];
  return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
}

export const useImageStore = create<ImageStoreState>((set, get) => ({
  isLoaded: false,
  fileName: '',
  fileSizeBytes: 0,
  mimeType: 'image/png',
  sourceDataUrl: '',
  naturalWidth: 0,
  naturalHeight: 0,
  exif: null,

  adjustments: { ...DEFAULT_IMAGE_ADJUSTMENTS },
  transform: {
    rotation: 0,
    flipH: false,
    flipV: false,
    straightenDeg: 0,
    crop: null,
    targetWidth: 1,
    targetHeight: 1,
  },
  objects: [],

  activeTool: 'select',
  lastShapeTool: 'rect',
  selectedObjectId: null,
  editingTextId: null,
  pendingStamp: null,

  draftCrop: null,
  cropAspect: null,

  zoom: 1,
  zoomMode: 'fit',
  compareOriginal: false,
  exportOpen: false,

  toolDefaults: DEFAULT_DEFAULTS,
  past: [],
  future: [],

  loadImage: ({
    fileName,
    fileSizeBytes,
    mimeType,
    dataUrl,
    naturalWidth,
    naturalHeight,
    exif,
  }) => {
    set({
      isLoaded: true,
      fileName,
      fileSizeBytes,
      mimeType,
      sourceDataUrl: dataUrl,
      naturalWidth,
      naturalHeight,
      exif,
      adjustments: { ...DEFAULT_IMAGE_ADJUSTMENTS },
      transform: {
        rotation: 0,
        flipH: false,
        flipV: false,
        straightenDeg: 0,
        crop: null,
        targetWidth: naturalWidth,
        targetHeight: naturalHeight,
      },
      objects: [],
      activeTool: 'adjust',
      selectedObjectId: null,
      editingTextId: null,
      pendingStamp: null,
      draftCrop: null,
      cropAspect: null,
      zoomMode: 'fit',
      compareOriginal: false,
      exportOpen: false,
      past: [],
      future: [],
    });
  },

  closeImage: () => {
    set({
      isLoaded: false,
      fileName: '',
      fileSizeBytes: 0,
      sourceDataUrl: '',
      naturalWidth: 0,
      naturalHeight: 0,
      exif: null,
      objects: [],
      selectedObjectId: null,
      editingTextId: null,
      pendingStamp: null,
      draftCrop: null,
      past: [],
      future: [],
    });
  },

  setFileName: (fileName) => set({ fileName }),

  setActiveTool: (tool) => {
    set((state) => ({
      activeTool: tool,
      lastShapeTool: isShapeToolType(tool) ? tool : state.lastShapeTool,
      editingTextId: null,
      selectedObjectId: tool === 'select' ? state.selectedObjectId : null,
      pendingStamp:
        tool === 'signature' || tool === 'qr' ? state.pendingStamp : null,
      draftCrop:
        tool === 'crop'
          ? state.transform.crop ?? { x: 0.06, y: 0.06, width: 0.88, height: 0.88 }
          : null,
    }));
  },

  selectObject: (id) =>
    set((state) => ({
      selectedObjectId: id,
      editingTextId: id === state.editingTextId ? state.editingTextId : null,
    })),

  setEditingTextId: (id) =>
    set((state) => ({
      editingTextId: id,
      selectedObjectId: id !== null ? id : state.selectedObjectId,
    })),

  setPendingStamp: (pendingStamp) => set({ pendingStamp }),

  setZoom: (zoom, mode = 'custom') =>
    set({
      zoom: Math.max(0.1, Math.min(5, Number(zoom.toFixed(3)))),
      zoomMode: mode,
    }),

  setZoomMode: (zoomMode) => set({ zoomMode }),
  setCompareOriginal: (compareOriginal) => set({ compareOriginal }),
  setExportOpen: (exportOpen) => set({ exportOpen }),

  updateAdjustments: (patch, recordHistory = false) =>
    set((state) => ({
      past: recordHistory ? pushPast(state.past, makeSnapshot(state)) : state.past,
      future: recordHistory ? [] : state.future,
      adjustments: {
        ...state.adjustments,
        ...patch,
        presetId: patch.presetId ?? 'custom',
      },
    })),

  applyPreset: (presetId) => {
    const preset = IMAGE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    set((state) => ({
      past: pushPast(state.past, makeSnapshot(state)),
      future: [],
      adjustments: {
        ...DEFAULT_IMAGE_ADJUSTMENTS,
        ...preset.values,
        presetId,
      },
    }));
  },

  resetAdjustments: () =>
    set((state) => ({
      past: pushPast(state.past, makeSnapshot(state)),
      future: [],
      adjustments: { ...DEFAULT_IMAGE_ADJUSTMENTS },
    })),

  rotate90: (dir) =>
    set((state) => {
      const delta = dir === 'cw' ? 90 : 270;
      const nextRot = ((state.transform.rotation + delta) % 360) as
        | 0
        | 90
        | 180
        | 270;
      const oldW = Math.max(1, state.transform.targetWidth);
      const oldH = Math.max(1, state.transform.targetHeight);
      const nextBase = getRotatedBaseDimensions(
        state.naturalWidth,
        state.naturalHeight,
        nextRot
      );
      const nextW = nextBase.width;
      const nextH = nextBase.height;
      const scale = Math.min(nextW / oldH, nextH / oldW);

      const rotatedObjects = state.objects.map((obj) => {
        const cx = obj.x + obj.width / 2;
        const cy = obj.y + obj.height / 2;
        const u = cx / oldW;
        const v = cy / oldH;
        const nextCx = (dir === 'cw' ? 1 - v : v) * nextW;
        const nextCy = (dir === 'cw' ? u : 1 - u) * nextH;
        const nextObjW = obj.width * scale;
        const nextObjH = obj.height * scale;
        return {
          ...obj,
          x: nextCx - nextObjW / 2,
          y: nextCy - nextObjH / 2,
          width: nextObjW,
          height: nextObjH,
          rotation: ((obj.rotation || 0) + delta) % 360,
          ...('fontSize' in obj ? { fontSize: obj.fontSize * scale } : {}),
          ...('strokeWidth' in obj
            ? { strokeWidth: obj.strokeWidth * scale }
            : {}),
        };
      }) as ImageStudioObject[];

      return {
        past: pushPast(state.past, makeSnapshot(state)),
        future: [],
        transform: {
          ...state.transform,
          rotation: nextRot,
          crop: null,
          targetWidth: nextW,
          targetHeight: nextH,
        },
        objects: rotatedObjects,
        draftCrop: null,
      };
    }),

  flip: (axis) =>
    set((state) => {
      const w = Math.max(1, state.transform.targetWidth);
      const h = Math.max(1, state.transform.targetHeight);
      const flippedObjects = state.objects.map((obj) => {
        const nextX = axis === 'h' ? w - (obj.x + obj.width) : obj.x;
        const nextY = axis === 'v' ? h - (obj.y + obj.height) : obj.y;
        const nextRot = (360 - (obj.rotation || 0)) % 360;
        if (obj.type === 'pen' || obj.type === 'highlighter') {
          return {
            ...obj,
            x: nextX,
            y: nextY,
            rotation: nextRot,
            points: obj.points.map((p) => ({
              x: axis === 'h' ? 1 - p.x : p.x,
              y: axis === 'v' ? 1 - p.y : p.y,
            })),
          };
        }
        if (obj.type === 'line' || obj.type === 'arrow') {
          return {
            ...obj,
            x: nextX,
            y: nextY,
            rotation: nextRot,
            start: {
              x: axis === 'h' ? 1 - obj.start.x : obj.start.x,
              y: axis === 'v' ? 1 - obj.start.y : obj.start.y,
            },
            end: {
              x: axis === 'h' ? 1 - obj.end.x : obj.end.x,
              y: axis === 'v' ? 1 - obj.end.y : obj.end.y,
            },
          };
        }
        return {
          ...obj,
          x: nextX,
          y: nextY,
          rotation: nextRot,
        };
      }) as ImageStudioObject[];

      return {
        past: pushPast(state.past, makeSnapshot(state)),
        future: [],
        transform: {
          ...state.transform,
          flipH: axis === 'h' ? !state.transform.flipH : state.transform.flipH,
          flipV: axis === 'v' ? !state.transform.flipV : state.transform.flipV,
        },
        objects: flippedObjects,
      };
    }),

  setStraighten: (deg, recordHistory = false) =>
    set((state) => ({
      past: recordHistory ? pushPast(state.past, makeSnapshot(state)) : state.past,
      future: recordHistory ? [] : state.future,
      transform: {
        ...state.transform,
        straightenDeg: Math.max(-45, Math.min(45, deg)),
      },
    })),

  resizeTarget: (width, height) =>
    set((state) => {
      const nextW = Math.max(16, Math.min(8000, Math.round(width)));
      const nextH = Math.max(16, Math.min(8000, Math.round(height)));
      const rx = nextW / Math.max(1, state.transform.targetWidth);
      const ry = nextH / Math.max(1, state.transform.targetHeight);
      const avg = (rx + ry) / 2;

      const scaledObjects = state.objects.map((obj) => ({
        ...obj,
        x: obj.x * rx,
        y: obj.y * ry,
        width: obj.width * rx,
        height: obj.height * ry,
        ...('fontSize' in obj ? { fontSize: obj.fontSize * avg } : {}),
        ...('strokeWidth' in obj ? { strokeWidth: obj.strokeWidth * avg } : {}),
      })) as ImageStudioObject[];

      return {
        past: pushPast(state.past, makeSnapshot(state)),
        future: [],
        transform: {
          ...state.transform,
          targetWidth: nextW,
          targetHeight: nextH,
        },
        objects: scaledObjects,
      };
    }),

  setDraftCrop: (draftCrop) => set({ draftCrop }),
  setCropAspect: (cropAspect) => set({ cropAspect }),

  commitCrop: () =>
    set((state) => {
      if (!state.draftCrop) return state;
      const base = getRotatedBaseDimensions(
        state.naturalWidth,
        state.naturalHeight,
        state.transform.rotation
      );
      const c = state.draftCrop;
      const clamped: ImageCropRect = {
        x: Math.max(0, Math.min(0.95, c.x)),
        y: Math.max(0, Math.min(0.95, c.y)),
        width: Math.max(0.05, Math.min(1 - Math.max(0, c.x), c.width)),
        height: Math.max(0.05, Math.min(1 - Math.max(0, c.y), c.height)),
      };
      const nextW = Math.max(16, Math.round(base.width * clamped.width));
      const nextH = Math.max(16, Math.round(base.height * clamped.height));
      return {
        past: pushPast(state.past, makeSnapshot(state)),
        future: [],
        transform: {
          ...state.transform,
          crop: clamped,
          targetWidth: nextW,
          targetHeight: nextH,
        },
        draftCrop: null,
        activeTool: 'select',
      };
    }),

  resetCrop: () =>
    set((state) => {
      const base = getRotatedBaseDimensions(
        state.naturalWidth,
        state.naturalHeight,
        state.transform.rotation
      );
      return {
        past: pushPast(state.past, makeSnapshot(state)),
        future: [],
        transform: {
          ...state.transform,
          crop: null,
          targetWidth: base.width,
          targetHeight: base.height,
        },
        draftCrop: { x: 0, y: 0, width: 1, height: 1 },
      };
    }),

  updateToolDefaults: (category, patch) =>
    set((state) => ({
      toolDefaults: {
        ...state.toolDefaults,
        [category]: {
          ...state.toolDefaults[category],
          ...patch,
        },
      },
    })),

  addObject: (obj, recordHistory = true) =>
    set((state) => ({
      past: recordHistory ? pushPast(state.past, makeSnapshot(state)) : state.past,
      future: recordHistory ? [] : state.future,
      objects: [...state.objects, obj],
    })),

  updateObject: (id, patch, recordHistory = false) =>
    set((state) => ({
      past: recordHistory ? pushPast(state.past, makeSnapshot(state)) : state.past,
      future: recordHistory ? [] : state.future,
      objects: state.objects.map((o) =>
        o.id === id ? ({ ...o, ...patch } as ImageStudioObject) : o
      ),
    })),

  deleteObject: (id) =>
    set((state) => {
      if (!state.objects.some((o) => o.id === id)) return state;
      return {
        past: pushPast(state.past, makeSnapshot(state)),
        future: [],
        objects: state.objects.filter((o) => o.id !== id),
        selectedObjectId:
          state.selectedObjectId === id ? null : state.selectedObjectId,
        editingTextId: state.editingTextId === id ? null : state.editingTextId,
      };
    }),

  duplicateSelected: () => {
    const s = get();
    if (!s.selectedObjectId) return;
    const found = s.objects.find((o) => o.id === s.selectedObjectId);
    if (!found) return;
    const cloned = {
      ...structuredClone(found),
      id: generateId(),
      x: Math.min(s.transform.targetWidth - 20, found.x + 24),
      y: Math.min(s.transform.targetHeight - 20, found.y + 24),
    } as ImageStudioObject;
    set({
      past: pushPast(s.past, makeSnapshot(s)),
      future: [],
      objects: [...s.objects, cloned],
      selectedObjectId: cloned.id,
      activeTool: 'select',
    });
  },

  bringForward: (id) =>
    set((state) => {
      const idx = state.objects.findIndex((o) => o.id === id);
      if (idx === -1 || idx === state.objects.length - 1) return state;
      const next = [...state.objects];
      const [item] = next.splice(idx, 1);
      next.splice(idx + 1, 0, item);
      return {
        past: pushPast(state.past, makeSnapshot(state)),
        future: [],
        objects: next,
      };
    }),

  sendBackward: (id) =>
    set((state) => {
      const idx = state.objects.findIndex((o) => o.id === id);
      if (idx <= 0) return state;
      const next = [...state.objects];
      const [item] = next.splice(idx, 1);
      next.splice(idx - 1, 0, item);
      return {
        past: pushPast(state.past, makeSnapshot(state)),
        future: [],
        objects: next,
      };
    }),

  captureSnapshot: () => makeSnapshot(get()),

  pushSnapshot: (snap) =>
    set((state) => ({
      past: pushPast(state.past, snap),
      future: [],
    })),

  undo: () =>
    set((state) => {
      if (state.past.length === 0) return state;
      const prev = state.past[state.past.length - 1];
      const curr = makeSnapshot(state);
      return {
        adjustments: prev.adjustments,
        transform: prev.transform,
        objects: prev.objects,
        past: state.past.slice(0, -1),
        future: [curr, ...state.future].slice(0, MAX_HISTORY),
        selectedObjectId: null,
        editingTextId: null,
        draftCrop: null,
      };
    }),

  redo: () =>
    set((state) => {
      if (state.future.length === 0) return state;
      const next = state.future[0];
      const curr = makeSnapshot(state);
      return {
        adjustments: next.adjustments,
        transform: next.transform,
        objects: next.objects,
        past: pushPast(state.past, curr),
        future: state.future.slice(1),
        selectedObjectId: null,
        editingTextId: null,
        draftCrop: null,
      };
    }),
}));
