'use client';

import { create } from 'zustand';
import type {
  Annotation,
  DocumentSnapshot,
  FormField,
  PageModel,
  SavedSignature,
  ShapeToolType,
  ToolDefaults,
  ToolType,
  ZoomMode,
} from '@/store/types';
import {
  generateId,
  getVisualPageSize,
  normalizeRotation,
  rotateAnnotationWithPage,
  rotateFormFieldWithPage,
} from '@/lib/coordinates';
import {
  loadSavedSignatures,
  persistSavedSignatures,
} from '@/lib/signatures';
import { isShapeToolType } from '@/lib/shapes';
import { disposeAllPdfSources } from '@/lib/pdfDocumentManager';

const MAX_HISTORY = 60;

export interface PendingImagePlacement {
  dataUrl: string;
  mimeType: 'image/png' | 'image/jpeg';
  naturalWidth: number;
  naturalHeight: number;
}

export interface PendingSignaturePlacement {
  dataUrl: string;
  label?: string;
  inkColor?: string;
  naturalWidth: number;
  naturalHeight: number;
}

interface EditorState {
  // Document state
  isLoaded: boolean;
  docSessionId: number;
  fileName: string;
  fileSizeBytes: number;
  notice: string | null;

  pages: PageModel[];
  annotations: Annotation[];
  formFields: FormField[];
  formValues: Record<string, string | boolean>;

  // Selection & tools
  activeTool: ToolType;
  lastShapeTool: ShapeToolType;
  selectedAnnotationId: string | null;
  editingTextId: string | null;
  selectedPageIds: string[];
  currentPageIndex: number;

  // Pending click-to-place assets
  pendingImage: PendingImagePlacement | null;
  pendingSignature: PendingSignaturePlacement | null;

  // Viewport
  zoom: number;
  zoomMode: ZoomMode;
  sidebarOpen: boolean;

  // Style defaults
  toolDefaults: ToolDefaults;

  // Saved signatures (localStorage)
  savedSignatures: SavedSignature[];

  // Clipboard & history
  clipboard: Annotation | null;
  past: DocumentSnapshot[];
  future: DocumentSnapshot[];

  // Modals
  settingsOpen: boolean;
  signatureModalOpen: boolean;
  exportModalOpen: boolean;
  shortcutsOpen: boolean;

  // Actions — Document lifecycle
  loadDocument: (params: {
    fileName: string;
    fileSizeBytes: number;
    pages: PageModel[];
    formFields: FormField[];
    initialFormValues: Record<string, string | boolean>;
    notice?: string | null;
  }) => void;
  closeDocument: () => void;
  setFileName: (name: string) => void;
  setNotice: (notice: string | null) => void;

  // Actions — Tool & viewport
  setActiveTool: (tool: ToolType) => void;
  selectAnnotation: (id: string | null) => void;
  setEditingTextId: (id: string | null) => void;
  setCurrentPageIndex: (index: number) => void;
  setZoom: (zoom: number, mode?: ZoomMode) => void;
  setZoomMode: (mode: ZoomMode) => void;
  setSidebarOpen: (open: boolean) => void;
  togglePageSelection: (pageId: string) => void;
  selectAllPages: () => void;
  clearPageSelection: () => void;
  setPendingImage: (img: PendingImagePlacement | null) => void;
  setPendingSignature: (sig: PendingSignaturePlacement | null) => void;

  // Actions — Style defaults
  updateToolDefaults: <K extends keyof ToolDefaults>(
    category: K,
    patch: Partial<ToolDefaults[K]>
  ) => void;

  // Actions — Annotations
  addAnnotation: (ann: Annotation, recordHistory?: boolean) => void;
  updateAnnotation: (
    id: string,
    patch: Partial<Annotation>,
    recordHistory?: boolean
  ) => void;
  deleteAnnotation: (id: string) => void;
  bringForward: (id: string) => void;
  sendBackward: (id: string) => void;
  copySelected: () => void;
  pasteClipboard: () => void;
  duplicateSelected: () => void;

  // Actions — Form fields
  setFormValue: (fieldName: string, value: string | boolean) => void;

  // Actions — Page management
  reorderPages: (fromIndex: number, toIndex: number) => void;
  rotatePage: (pageId: string, direction: 'cw' | 'ccw') => void;
  rotateSelectedPages: (direction: 'cw' | 'ccw') => void;
  duplicatePage: (pageId: string) => void;
  deletePage: (pageId: string) => void;
  deleteSelectedPages: () => void;
  insertBlankPage: (afterIndex?: number) => void;
  appendMergedPages: (params: {
    pages: PageModel[];
    formFields: FormField[];
    initialFormValues: Record<string, string | boolean>;
  }) => void;

  // Actions — History
  captureSnapshot: () => DocumentSnapshot;
  pushSnapshot: (snapshot: DocumentSnapshot) => void;
  undo: () => void;
  redo: () => void;

  // Actions — Signatures library
  hydrateSavedSignatures: () => void;
  addSavedSignature: (sig: SavedSignature) => void;
  removeSavedSignature: (id: string) => void;

  // Actions — Modals
  setSettingsOpen: (open: boolean) => void;
  setSignatureModalOpen: (open: boolean) => void;
  setExportModalOpen: (open: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;
}

const DEFAULT_TOOL_DEFAULTS: ToolDefaults = {
  text: {
    fontFamily: 'Helvetica',
    fontSize: 16,
    color: '#141416',
    bold: false,
    italic: false,
    align: 'left',
    opacity: 1,
  },
  pen: {
    color: '#141416',
    strokeWidth: 2.5,
    opacity: 1,
  },
  highlighter: {
    color: '#FACC15',
    strokeWidth: 18,
    opacity: 0.4,
  },
  shape: {
    strokeColor: '#141416',
    fillColor: 'transparent',
    strokeWidth: 2,
    strokeStyle: 'solid',
    opacity: 1,
  },
  redact: {
    fillColor: '#000000',
  },
};

function makeSnapshot(state: EditorState): DocumentSnapshot {
  return {
    pages: structuredClone(state.pages),
    annotations: structuredClone(state.annotations),
    formFields: structuredClone(state.formFields),
    formValues: { ...state.formValues },
  };
}

function pushToPast(
  past: DocumentSnapshot[],
  snap: DocumentSnapshot
): DocumentSnapshot[] {
  const next = [...past, snap];
  if (next.length > MAX_HISTORY) {
    return next.slice(next.length - MAX_HISTORY);
  }
  return next;
}

export const useEditorStore = create<EditorState>((set, get) => ({
  isLoaded: false,
  docSessionId: 0,
  fileName: '',
  fileSizeBytes: 0,
  notice: null,

  pages: [],
  annotations: [],
  formFields: [],
  formValues: {},

  activeTool: 'select',
  lastShapeTool: 'rect',
  selectedAnnotationId: null,
  editingTextId: null,
  selectedPageIds: [],
  currentPageIndex: 0,

  pendingImage: null,
  pendingSignature: null,

  zoom: 1,
  zoomMode: 'fit-page',
  sidebarOpen: true,

  toolDefaults: DEFAULT_TOOL_DEFAULTS,
  savedSignatures: [],

  clipboard: null,
  past: [],
  future: [],

  settingsOpen: false,
  signatureModalOpen: false,
  exportModalOpen: false,
  shortcutsOpen: false,

  loadDocument: ({
    fileName,
    fileSizeBytes,
    pages,
    formFields,
    initialFormValues,
    notice = null,
  }) => {
    set((state) => ({
      isLoaded: true,
      docSessionId: state.docSessionId + 1,
      fileName,
      fileSizeBytes,
      notice,
      pages,
      annotations: [],
      formFields,
      formValues: initialFormValues,
      activeTool: 'select',
      selectedAnnotationId: null,
      editingTextId: null,
      selectedPageIds: [],
      currentPageIndex: 0,
      pendingImage: null,
      pendingSignature: null,
      zoomMode: 'fit-page',
      past: [],
      future: [],
    }));
  },

  closeDocument: () => {
    disposeAllPdfSources();
    set({
      isLoaded: false,
      fileName: '',
      fileSizeBytes: 0,
      notice: null,
      pages: [],
      annotations: [],
      formFields: [],
      formValues: {},
      activeTool: 'select',
      selectedAnnotationId: null,
      editingTextId: null,
      selectedPageIds: [],
      currentPageIndex: 0,
      pendingImage: null,
      pendingSignature: null,
      past: [],
      future: [],
    });
  },

  setFileName: (fileName) => set({ fileName }),
  setNotice: (notice) => set({ notice }),

  setActiveTool: (tool) => {
    const isShape = isShapeToolType(tool);
    set((state) => ({
      activeTool: tool,
      lastShapeTool: isShape ? tool : state.lastShapeTool,
      editingTextId: null,
      selectedAnnotationId:
        tool === 'select' ? state.selectedAnnotationId : null,
      pendingImage: tool === 'image' ? state.pendingImage : null,
      pendingSignature: tool === 'signature' ? state.pendingSignature : null,
    }));
  },

  selectAnnotation: (id) =>
    set((state) => ({
      selectedAnnotationId: id,
      editingTextId: id === state.editingTextId ? state.editingTextId : null,
    })),

  setEditingTextId: (id) =>
    set((state) => ({
      editingTextId: id,
      selectedAnnotationId: id !== null ? id : state.selectedAnnotationId,
    })),

  setCurrentPageIndex: (index) =>
    set((state) => {
      const next = Math.max(0, Math.min(index, Math.max(0, state.pages.length - 1)));
      if (next === state.currentPageIndex) return state;
      return { currentPageIndex: next };
    }),

  setZoom: (zoom, mode = 'custom') =>
    set({
      zoom: Math.max(0.25, Math.min(4, Number(zoom.toFixed(3)))),
      zoomMode: mode,
    }),

  setZoomMode: (zoomMode) => set({ zoomMode }),

  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),

  togglePageSelection: (pageId) =>
    set((state) => {
      const exists = state.selectedPageIds.includes(pageId);
      return {
        selectedPageIds: exists
          ? state.selectedPageIds.filter((id) => id !== pageId)
          : [...state.selectedPageIds, pageId],
      };
    }),

  selectAllPages: () =>
    set((state) => ({
      selectedPageIds: state.pages.map((p) => p.id),
    })),

  clearPageSelection: () => set({ selectedPageIds: [] }),

  setPendingImage: (pendingImage) => set({ pendingImage }),
  setPendingSignature: (pendingSignature) => set({ pendingSignature }),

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

  addAnnotation: (ann, recordHistory = true) => {
    set((state) => ({
      past: recordHistory ? pushToPast(state.past, makeSnapshot(state)) : state.past,
      future: recordHistory ? [] : state.future,
      annotations: [...state.annotations, ann],
    }));
  },

  updateAnnotation: (id, patch, recordHistory = false) => {
    set((state) => ({
      past: recordHistory ? pushToPast(state.past, makeSnapshot(state)) : state.past,
      future: recordHistory ? [] : state.future,
      annotations: state.annotations.map((ann) =>
        ann.id === id ? ({ ...ann, ...patch } as Annotation) : ann
      ),
    }));
  },

  deleteAnnotation: (id) => {
    set((state) => {
      if (!state.annotations.some((a) => a.id === id)) return state;
      return {
        past: pushToPast(state.past, makeSnapshot(state)),
        future: [],
        annotations: state.annotations.filter((a) => a.id !== id),
        selectedAnnotationId:
          state.selectedAnnotationId === id ? null : state.selectedAnnotationId,
        editingTextId: state.editingTextId === id ? null : state.editingTextId,
      };
    });
  },

  bringForward: (id) => {
    set((state) => {
      const idx = state.annotations.findIndex((a) => a.id === id);
      if (idx === -1 || idx === state.annotations.length - 1) return state;
      const next = [...state.annotations];
      const [item] = next.splice(idx, 1);
      next.splice(idx + 1, 0, item);
      return {
        past: pushToPast(state.past, makeSnapshot(state)),
        future: [],
        annotations: next,
      };
    });
  },

  sendBackward: (id) => {
    set((state) => {
      const idx = state.annotations.findIndex((a) => a.id === id);
      if (idx <= 0) return state;
      const next = [...state.annotations];
      const [item] = next.splice(idx, 1);
      next.splice(idx - 1, 0, item);
      return {
        past: pushToPast(state.past, makeSnapshot(state)),
        future: [],
        annotations: next,
      };
    });
  },

  copySelected: () => {
    const state = get();
    if (!state.selectedAnnotationId) return;
    const found = state.annotations.find(
      (a) => a.id === state.selectedAnnotationId
    );
    if (found) {
      set({ clipboard: structuredClone(found) });
    }
  },

  pasteClipboard: () => {
    const state = get();
    if (!state.clipboard || state.pages.length === 0) return;
    const targetPage =
      state.pages[state.currentPageIndex] ?? state.pages[0];
    const { width: pageW, height: pageH } = getVisualPageSize(targetPage);

    const cloned: Annotation = {
      ...structuredClone(state.clipboard),
      id: generateId(),
      pageId: targetPage.id,
      x: Math.min(pageW - 20, Math.max(8, state.clipboard.x + 18)),
      y: Math.min(pageH - 20, Math.max(8, state.clipboard.y + 18)),
    };

    set({
      past: pushToPast(state.past, makeSnapshot(state)),
      future: [],
      annotations: [...state.annotations, cloned],
      selectedAnnotationId: cloned.id,
      activeTool: 'select',
      clipboard: cloned,
    });
  },

  duplicateSelected: () => {
    const state = get();
    if (!state.selectedAnnotationId) return;
    const found = state.annotations.find(
      (a) => a.id === state.selectedAnnotationId
    );
    if (!found) return;

    const targetPage = state.pages.find((p) => p.id === found.pageId);
    const maxW = targetPage ? getVisualPageSize(targetPage).width : 612;
    const maxH = targetPage ? getVisualPageSize(targetPage).height : 792;

    const cloned: Annotation = {
      ...structuredClone(found),
      id: generateId(),
      x: Math.min(maxW - 20, found.x + 16),
      y: Math.min(maxH - 20, found.y + 16),
    };

    set({
      past: pushToPast(state.past, makeSnapshot(state)),
      future: [],
      annotations: [...state.annotations, cloned],
      selectedAnnotationId: cloned.id,
      activeTool: 'select',
    });
  },

  setFormValue: (fieldName, value) => {
    set((state) => {
      if (state.formValues[fieldName] === value) return state;
      return {
        past: pushToPast(state.past, makeSnapshot(state)),
        future: [],
        formValues: {
          ...state.formValues,
          [fieldName]: value,
        },
      };
    });
  },

  reorderPages: (fromIndex, toIndex) => {
    set((state) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= state.pages.length ||
        toIndex >= state.pages.length
      ) {
        return state;
      }
      const next = [...state.pages];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return {
        past: pushToPast(state.past, makeSnapshot(state)),
        future: [],
        pages: next,
        currentPageIndex: toIndex,
      };
    });
  },

  rotatePage: (pageId, direction) => {
    set((state) => {
      const page = state.pages.find((p) => p.id === pageId);
      if (!page) return state;
      const oldSize = getVisualPageSize(page);
      const delta = direction === 'cw' ? 90 : 270;
      const stepsCW: 1 | 3 = direction === 'cw' ? 1 : 3;

      const nextPages = state.pages.map((p) =>
        p.id === pageId
          ? { ...p, rotation: normalizeRotation(p.rotation + delta) }
          : p
      );

      const nextAnnotations = state.annotations.map((ann) =>
        ann.pageId === pageId
          ? rotateAnnotationWithPage(ann, oldSize.width, oldSize.height, stepsCW)
          : ann
      );

      const nextFields = state.formFields.map((field) =>
        field.pageId === pageId
          ? rotateFormFieldWithPage(field, oldSize.width, oldSize.height, stepsCW)
          : field
      );

      return {
        past: pushToPast(state.past, makeSnapshot(state)),
        future: [],
        pages: nextPages,
        annotations: nextAnnotations,
        formFields: nextFields,
      };
    });
  },

  rotateSelectedPages: (direction) => {
    set((state) => {
      if (state.selectedPageIds.length === 0) return state;
      const targetSet = new Set(state.selectedPageIds);
      const delta = direction === 'cw' ? 90 : 270;
      const stepsCW: 1 | 3 = direction === 'cw' ? 1 : 3;

      const sizeMap = new Map<string, { width: number; height: number }>();
      for (const p of state.pages) {
        if (targetSet.has(p.id)) {
          sizeMap.set(p.id, getVisualPageSize(p));
        }
      }

      const nextPages = state.pages.map((p) =>
        targetSet.has(p.id)
          ? { ...p, rotation: normalizeRotation(p.rotation + delta) }
          : p
      );

      const nextAnnotations = state.annotations.map((ann) => {
        const oldSize = sizeMap.get(ann.pageId);
        return oldSize
          ? rotateAnnotationWithPage(ann, oldSize.width, oldSize.height, stepsCW)
          : ann;
      });

      const nextFields = state.formFields.map((field) => {
        const oldSize = sizeMap.get(field.pageId);
        return oldSize
          ? rotateFormFieldWithPage(field, oldSize.width, oldSize.height, stepsCW)
          : field;
      });

      return {
        past: pushToPast(state.past, makeSnapshot(state)),
        future: [],
        pages: nextPages,
        annotations: nextAnnotations,
        formFields: nextFields,
      };
    });
  },

  duplicatePage: (pageId) => {
    set((state) => {
      const idx = state.pages.findIndex((p) => p.id === pageId);
      if (idx === -1) return state;
      const sourcePage = state.pages[idx];
      const newPageId = generateId();
      const clonedPage: PageModel = {
        ...structuredClone(sourcePage),
        id: newPageId,
      };
      const clonedAnnots = state.annotations
        .filter((a) => a.pageId === pageId)
        .map((a) => ({
          ...structuredClone(a),
          id: generateId(),
          pageId: newPageId,
        }));
      const clonedFields = state.formFields
        .filter((f) => f.pageId === pageId)
        .map((f) => ({
          ...structuredClone(f),
          id: `${newPageId}::${f.fieldName}::${generateId()}`,
          pageId: newPageId,
        }));

      const nextPages = [...state.pages];
      nextPages.splice(idx + 1, 0, clonedPage);

      return {
        past: pushToPast(state.past, makeSnapshot(state)),
        future: [],
        pages: nextPages,
        annotations: [...state.annotations, ...clonedAnnots],
        formFields: [...state.formFields, ...clonedFields],
        currentPageIndex: idx + 1,
      };
    });
  },

  deletePage: (pageId) => {
    set((state) => {
      if (state.pages.length <= 1) return state;
      const idx = state.pages.findIndex((p) => p.id === pageId);
      if (idx === -1) return state;
      const nextPages = state.pages.filter((p) => p.id !== pageId);
      const nextAnnotations = state.annotations.filter(
        (a) => a.pageId !== pageId
      );
      const nextFields = state.formFields.filter((f) => f.pageId !== pageId);
      const nextSelectedPageIds = state.selectedPageIds.filter(
        (id) => id !== pageId
      );

      return {
        past: pushToPast(state.past, makeSnapshot(state)),
        future: [],
        pages: nextPages,
        annotations: nextAnnotations,
        formFields: nextFields,
        selectedPageIds: nextSelectedPageIds,
        currentPageIndex: Math.min(state.currentPageIndex, nextPages.length - 1),
        selectedAnnotationId: nextAnnotations.some(
          (a) => a.id === state.selectedAnnotationId
        )
          ? state.selectedAnnotationId
          : null,
      };
    });
  },

  deleteSelectedPages: () => {
    set((state) => {
      if (state.selectedPageIds.length === 0) return state;
      const remaining = state.pages.filter(
        (p) => !state.selectedPageIds.includes(p.id)
      );
      if (remaining.length === 0) return state;
      const removedSet = new Set(state.selectedPageIds);
      const nextAnnotations = state.annotations.filter(
        (a) => !removedSet.has(a.pageId)
      );
      const nextFields = state.formFields.filter(
        (f) => !removedSet.has(f.pageId)
      );
      return {
        past: pushToPast(state.past, makeSnapshot(state)),
        future: [],
        pages: remaining,
        annotations: nextAnnotations,
        formFields: nextFields,
        selectedPageIds: [],
        currentPageIndex: Math.min(state.currentPageIndex, remaining.length - 1),
        selectedAnnotationId: null,
      };
    });
  },

  insertBlankPage: (afterIndex) => {
    set((state) => {
      const insertAt =
        afterIndex !== undefined
          ? Math.max(0, Math.min(afterIndex + 1, state.pages.length))
          : state.pages.length;
      const refPage =
        state.pages[Math.max(0, insertAt - 1)] ?? state.pages[0];
      const refSize = refPage
        ? getVisualPageSize(refPage)
        : { width: 612, height: 792 };

      const blankPage: PageModel = {
        id: generateId(),
        kind: 'blank',
        rawWidth: refSize.width,
        rawHeight: refSize.height,
        baseRotation: 0,
        rotation: 0,
      };

      const nextPages = [...state.pages];
      nextPages.splice(insertAt, 0, blankPage);

      return {
        past: pushToPast(state.past, makeSnapshot(state)),
        future: [],
        pages: nextPages,
        currentPageIndex: insertAt,
      };
    });
  },

  appendMergedPages: ({ pages, formFields, initialFormValues }) => {
    set((state) => ({
      past: pushToPast(state.past, makeSnapshot(state)),
      future: [],
      pages: [...state.pages, ...pages],
      formFields: [...state.formFields, ...formFields],
      formValues: { ...initialFormValues, ...state.formValues },
    }));
  },

  captureSnapshot: () => makeSnapshot(get()),

  pushSnapshot: (snapshot) => {
    set((state) => ({
      past: pushToPast(state.past, snapshot),
      future: [],
    }));
  },

  undo: () => {
    set((state) => {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      const current = makeSnapshot(state);
      return {
        pages: previous.pages,
        annotations: previous.annotations,
        formFields: previous.formFields,
        formValues: previous.formValues,
        past: state.past.slice(0, -1),
        future: [current, ...state.future].slice(0, MAX_HISTORY),
        selectedAnnotationId: null,
        editingTextId: null,
        currentPageIndex: Math.min(
          state.currentPageIndex,
          Math.max(0, previous.pages.length - 1)
        ),
      };
    });
  },

  redo: () => {
    set((state) => {
      if (state.future.length === 0) return state;
      const next = state.future[0];
      const current = makeSnapshot(state);
      return {
        pages: next.pages,
        annotations: next.annotations,
        formFields: next.formFields,
        formValues: next.formValues,
        past: pushToPast(state.past, current),
        future: state.future.slice(1),
        selectedAnnotationId: null,
        editingTextId: null,
        currentPageIndex: Math.min(
          state.currentPageIndex,
          Math.max(0, next.pages.length - 1)
        ),
      };
    });
  },

  hydrateSavedSignatures: () => {
    set({ savedSignatures: loadSavedSignatures() });
  },

  addSavedSignature: (sig) => {
    set((state) => {
      const next = [sig, ...state.savedSignatures];
      persistSavedSignatures(next);
      return { savedSignatures: next };
    });
  },

  removeSavedSignature: (id) => {
    set((state) => {
      const next = state.savedSignatures.filter((s) => s.id !== id);
      persistSavedSignatures(next);
      return { savedSignatures: next };
    });
  },

  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setSignatureModalOpen: (signatureModalOpen) => set({ signatureModalOpen }),
  setExportModalOpen: (exportModalOpen) => set({ exportModalOpen }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
}));
