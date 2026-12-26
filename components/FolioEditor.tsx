'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import { AlertCircle, FileUp, Info, X } from 'lucide-react';
import { useEditorStore } from '@/store/editorStore';
import { useImageStore } from '@/store/imageStore';
import { generateId } from '@/lib/coordinates';
import {
  PdfLoadError,
  disposeAllPdfSources,
  loadPdfSource,
} from '@/lib/pdfDocumentManager';
import { inspectImageMetadata } from '@/lib/exif';
import { loadImageElement } from '@/lib/imageEngine';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { EmptyState, type UtilityWorkspace } from '@/components/editor/EmptyState';
import { TopBar } from '@/components/editor/TopBar';
import { ToolRail } from '@/components/editor/ToolRail';
import { ThumbnailSidebar } from '@/components/editor/ThumbnailSidebar';
import { DocumentViewer } from '@/components/editor/DocumentViewer';
import { PropertiesPanel } from '@/components/editor/PropertiesPanel';
import { SignatureDialog } from '@/components/dialogs/SignatureDialog';
import { ExportDialog } from '@/components/dialogs/ExportDialog';
import { SettingsDialog } from '@/components/dialogs/SettingsDialog';
import { PasswordDialog } from '@/components/dialogs/PasswordDialog';
import { ShortcutsDialog } from '@/components/dialogs/ShortcutsDialog';
import { QrStudioDialog } from '@/components/dialogs/QrStudioDialog';
import { ImageStudio } from '@/components/image-studio/ImageStudio';
import { BatchImageStudio } from '@/components/utilities/BatchImageStudio';
import { StitchAndPdfStudio } from '@/components/utilities/StitchAndPdfStudio';
import { VisualCompareStudio } from '@/components/utilities/VisualCompareStudio';

const LARGE_FILE_BYTES = 40 * 1024 * 1024; // 40 MB
const LARGE_PAGE_COUNT = 120;

interface PendingPasswordRequest {
  mode: 'open' | 'merge';
  bytes: Uint8Array;
  fileName: string;
  fileSizeBytes: number;
  errorMessage: string | null;
}

function isPdfFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) return true;
  if (file.type === 'application/pdf') return true;
  return false;
}

function isImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|avif|bmp|gif|svg)$/i.test(file.name);
}

export default function FolioEditor() {
  const isPdfLoaded = useEditorStore((s) => s.isLoaded);
  const pdfFileName = useEditorStore((s) => s.fileName);
  const notice = useEditorStore((s) => s.notice);
  const loadDocument = useEditorStore((s) => s.loadDocument);
  const closeDocument = useEditorStore((s) => s.closeDocument);
  const appendMergedPages = useEditorStore((s) => s.appendMergedPages);
  const setNotice = useEditorStore((s) => s.setNotice);
  const setZoom = useEditorStore((s) => s.setZoom);
  const setZoomMode = useEditorStore((s) => s.setZoomMode);
  const setPendingImage = useEditorStore((s) => s.setPendingImage);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const hydrateSavedSignatures = useEditorStore(
    (s) => s.hydrateSavedSignatures
  );

  const isImageLoaded = useImageStore((s) => s.isLoaded);
  const imageFileName = useImageStore((s) => s.fileName);
  const loadImage = useImageStore((s) => s.loadImage);
  const closeImage = useImageStore((s) => s.closeImage);
  const setImagePendingStamp = useImageStore((s) => s.setPendingStamp);
  const setImageActiveTool = useImageStore((s) => s.setActiveTool);

  const openFileInputRef = useRef<HTMLInputElement>(null);
  const mergeFileInputRef = useRef<HTMLInputElement>(null);
  const imageFileInputRef = useRef<HTMLInputElement>(null);
  const scrollToPageRef = useRef<((index: number) => void) | null>(null);
  const dragDepthRef = useRef(0);

  const [workspaceView, setWorkspaceView] = useState<
    'editor' | 'batch' | 'compare' | 'stitch'
  >('editor');
  const [batchInitialFiles, setBatchInitialFiles] = useState<File[] | undefined>(
    undefined
  );
  const [qrOpen, setQrOpen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [globalFileDrag, setGlobalFileDrag] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [passwordReq, setPasswordReq] =
    useState<PendingPasswordRequest | null>(null);

  useEffect(() => {
    hydrateSavedSignatures();
    return () => {
      disposeAllPdfSources();
    };
  }, [hydrateSavedSignatures]);

  const processPdfBytes = useCallback(
    async (
      bytes: Uint8Array,
      fileName: string,
      fileSizeBytes: number,
      mode: 'open' | 'merge',
      password?: string
    ) => {
      setLoading(true);
      setErrorMessage(null);
      try {
        const result = await loadPdfSource(bytes, fileName, password);

        const sizeMb = (fileSizeBytes / (1024 * 1024)).toFixed(1);
        const largeNotice =
          fileSizeBytes >= LARGE_FILE_BYTES ||
          result.pageCount >= LARGE_PAGE_COUNT
            ? `Large document loaded (${sizeMb} MB, ${result.pageCount} pages). Pages render lazily on scroll to keep memory low.`
            : null;

        if (mode === 'open') {
          closeImage();
          setWorkspaceView('editor');
          disposeAllPdfSources(new Set([result.sourceId]));
          loadDocument({
            fileName,
            fileSizeBytes,
            pages: result.pages,
            formFields: result.formFields,
            initialFormValues: result.initialFormValues,
            notice: largeNotice,
          });
        } else {
          appendMergedPages({
            pages: result.pages,
            formFields: result.formFields,
            initialFormValues: result.initialFormValues,
          });
          setNotice(
            `Merged ${result.pageCount} ${result.pageCount === 1 ? 'page' : 'pages'} from ${fileName}.`
          );
        }

        setPasswordReq(null);
      } catch (err: unknown) {
        if (err instanceof PdfLoadError) {
          if (
            err.code === 'PASSWORD_REQUIRED' ||
            err.code === 'INCORRECT_PASSWORD'
          ) {
            setPasswordReq({
              mode,
              bytes,
              fileName,
              fileSizeBytes,
              errorMessage:
                err.code === 'INCORRECT_PASSWORD' ? err.message : null,
            });
            return;
          }
          setErrorMessage(err.message);
        } else {
          setErrorMessage('Could not open this file. Please select a valid PDF.');
        }
      } finally {
        setLoading(false);
      }
    },
    [loadDocument, appendMergedPages, setNotice, closeImage]
  );

  const handleOpenImageFile = useCallback(
    async (file: File) => {
      if (file.size > 100 * 1024 * 1024) {
        setErrorMessage('This image exceeds 100 MB. Try a smaller image.');
        return;
      }
      setLoading(true);
      setErrorMessage(null);
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Could not read file'));
          reader.readAsDataURL(file);
        });
        const img = await loadImageElement(dataUrl);
        const exif = await inspectImageMetadata(file);

        // Close any open PDF before opening Image Studio
        disposeAllPdfSources();
        closeDocument();
        setWorkspaceView('editor');

        loadImage({
          fileName: file.name,
          mimeType: file.type || 'image/png',
          fileSizeBytes: file.size,
          dataUrl,
          naturalWidth: img.naturalWidth || 1,
          naturalHeight: img.naturalHeight || 1,
          exif,
        });
      } catch {
        setErrorMessage(
          'Could not read that image. Please select a PNG, JPG, WebP, AVIF, BMP, or SVG.'
        );
      } finally {
        setLoading(false);
      }
    },
    [closeDocument, loadImage]
  );

  const handleOpenPdfFile = useCallback(
    async (file: File) => {
      if (file.size > 200 * 1024 * 1024) {
        setErrorMessage(
          'This file exceeds 200 MB and may exhaust browser memory. Try splitting it first.'
        );
        return;
      }
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        await processPdfBytes(bytes, file.name, file.size, 'open');
      } catch {
        setErrorMessage('Could not read the selected file.');
      }
    },
    [processPdfBytes]
  );

  const handleOpenFiles = useCallback(
    async (files: File[]) => {
      if (!files.length) return;

      // Multiple images dropped -> open Batch Image Processor preloaded with them
      if (files.length > 1) {
        const imagesOnly = files.filter(isImageFile);
        if (imagesOnly.length > 1) {
          setErrorMessage(null);
          setBatchInitialFiles(imagesOnly);
          setWorkspaceView('batch');
          return;
        }
      }

      const file = files[0];
      if (isPdfFile(file)) {
        await handleOpenPdfFile(file);
      } else if (isImageFile(file)) {
        await handleOpenImageFile(file);
      } else {
        setErrorMessage(
          'Unsupported file type. Open a PDF or an image (PNG, JPG, WebP, AVIF, SVG).'
        );
      }
    },
    [handleOpenPdfFile, handleOpenImageFile]
  );

  const handleMergePdfFile = useCallback(
    async (file: File) => {
      if (!isPdfFile(file)) {
        setNotice('Please select a PDF file to merge.');
        return;
      }
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        await processPdfBytes(bytes, file.name, file.size, 'merge');
      } catch {
        setNotice('Could not read the selected PDF file.');
      }
    },
    [processPdfBytes, setNotice]
  );

  const handleCreateBlankDocument = useCallback(() => {
    setErrorMessage(null);
    closeImage();
    setWorkspaceView('editor');
    disposeAllPdfSources();
    loadDocument({
      fileName: 'Untitled.pdf',
      fileSizeBytes: 0,
      pages: [
        {
          id: generateId(),
          kind: 'blank',
          rawWidth: 612,
          rawHeight: 792,
          baseRotation: 0,
          rotation: 0,
        },
      ],
      formFields: [],
      initialFormValues: {},
    });
  }, [loadDocument, closeImage]);

  const handleOpenWorkspace = useCallback((workspace: UtilityWorkspace) => {
    if (workspace === 'qr') {
      setQrOpen(true);
      return;
    }
    if (workspace === 'batch') {
      setBatchInitialFiles(undefined);
    }
    setWorkspaceView(workspace);
  }, []);

  const handleImageFilePicked = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) {
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth || 240;
        const h = img.naturalHeight || 160;
        const isNativeJpeg = file.type === 'image/jpeg';
        const isNativePng = file.type === 'image/png';

        if (isNativeJpeg || isNativePng) {
          setPendingImage({
            dataUrl: rawDataUrl,
            mimeType: isNativeJpeg ? 'image/jpeg' : 'image/png',
            naturalWidth: w,
            naturalHeight: h,
          });
          setActiveTool('image');
          return;
        }

        // Convert WebP / GIF / other browser-decodable formats to PNG so pdf-lib embeds cleanly
        try {
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(img, 0, 0, w, h);
          const pngDataUrl = canvas.toDataURL('image/png');
          setPendingImage({
            dataUrl: pngDataUrl,
            mimeType: 'image/png',
            naturalWidth: w,
            naturalHeight: h,
          });
          setActiveTool('image');
        } catch {
          setNotice('Could not process that image format. Try a PNG or JPG.');
        }
      };
      img.onerror = () => {
        setNotice('Could not read that image file.');
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  // Global file drag-and-drop while a document or image is open in the editor view
  const isExternalFileDrag = (e: DragEvent<HTMLDivElement>) => {
    const types = Array.from(e.dataTransfer.types);
    if (types.includes('application/x-folio-signature')) return false;
    return types.includes('Files');
  };

  const canAcceptGlobalDrop =
    workspaceView === 'editor' && (isPdfLoaded || isImageLoaded);

  const handleWindowDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!canAcceptGlobalDrop || !isExternalFileDrag(e)) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setGlobalFileDrag(true);
  };

  const handleWindowDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!canAcceptGlobalDrop || !isExternalFileDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleWindowDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!canAcceptGlobalDrop || !isExternalFileDrag(e)) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setGlobalFileDrag(false);
    }
  };

  const handleWindowDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!canAcceptGlobalDrop || !isExternalFileDrag(e)) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setGlobalFileDrag(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) {
      void handleOpenFiles(files);
    }
  };

  const handleZoomIn = useCallback(() => {
    const curr = useEditorStore.getState().zoom;
    setZoom(Math.min(4, curr * 1.15), 'custom');
  }, [setZoom]);

  const handleZoomOut = useCallback(() => {
    const curr = useEditorStore.getState().zoom;
    setZoom(Math.max(0.25, curr / 1.15), 'custom');
  }, [setZoom]);

  const handleZoomReset = useCallback(() => {
    setZoomMode('fit-page');
  }, [setZoomMode]);

  const triggerImageUpload = useCallback(() => {
    imageFileInputRef.current?.click();
  }, []);

  useKeyboardShortcuts({
    enabled: workspaceView === 'editor' && isPdfLoaded && !isImageLoaded && !qrOpen,
    onZoomIn: handleZoomIn,
    onZoomOut: handleZoomOut,
    onZoomReset: handleZoomReset,
    onTriggerImageUpload: triggerImageUpload,
  });

  const handleJumpToPage = useCallback((index: number) => {
    scrollToPageRef.current?.(index);
  }, []);

  const handleStampQrOnActiveDocument = useCallback(
    ({ dataUrl, label, size }: { dataUrl: string; label: string; size: number }) => {
      if (isImageLoaded) {
        setWorkspaceView('editor');
        setImagePendingStamp({
          dataUrl,
          label,
          naturalWidth: size,
          naturalHeight: size,
          kind: 'image',
        });
        setImageActiveTool('qr');
        return;
      }
      if (isPdfLoaded) {
        setWorkspaceView('editor');
        setPendingImage({
          dataUrl,
          mimeType: 'image/png',
          naturalWidth: size,
          naturalHeight: size,
        });
        setActiveTool('image');
      }
    },
    [
      isImageLoaded,
      isPdfLoaded,
      setImagePendingStamp,
      setImageActiveTool,
      setPendingImage,
      setActiveTool,
    ]
  );

  const activeDocLabel = isImageLoaded
    ? imageFileName
    : isPdfLoaded
      ? pdfFileName
      : undefined;

  return (
    <div
      onDragEnter={handleWindowDragEnter}
      onDragOver={handleWindowDragOver}
      onDragLeave={handleWindowDragLeave}
      onDrop={handleWindowDrop}
      className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--bg)] text-[var(--text)]"
    >
      {/* Hidden native file inputs */}
      <input
        ref={openFileInputRef}
        type="file"
        multiple
        accept="application/pdf,.pdf,image/*"
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          if (files.length > 0) void handleOpenFiles(files);
        }}
      />

      <input
        ref={mergeFileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void handleMergePdfFile(f);
        }}
      />

      <input
        ref={imageFileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={handleImageFilePicked}
      />

      {/* Primary Workspace Router */}
      {workspaceView === 'batch' ? (
        <BatchImageStudio
          initialFiles={batchInitialFiles}
          onBack={() => {
            setBatchInitialFiles(undefined);
            setWorkspaceView('editor');
          }}
        />
      ) : workspaceView === 'compare' ? (
        <VisualCompareStudio onBack={() => setWorkspaceView('editor')} />
      ) : workspaceView === 'stitch' ? (
        <StitchAndPdfStudio
          onBack={() => setWorkspaceView('editor')}
          onOpenPdfBytesInEditor={async (bytes, fileName) => {
            await processPdfBytes(bytes, fileName, bytes.byteLength, 'open');
          }}
          onOpenImageInStudio={async (file) => {
            await handleOpenImageFile(file);
          }}
        />
      ) : isImageLoaded ? (
        <ImageStudio
          onOpenNewFile={() => openFileInputRef.current?.click()}
          onOpenQrStudio={() => setQrOpen(true)}
          onOpenWorkspace={handleOpenWorkspace}
          onCloseToHome={() => closeImage()}
        />
      ) : !isPdfLoaded ? (
        <EmptyState
          onFilesSelected={(files) => void handleOpenFiles(files)}
          onCreateBlank={handleCreateBlankDocument}
          onChooseFileClick={() => openFileInputRef.current?.click()}
          onOpenWorkspace={handleOpenWorkspace}
          loading={loading}
          errorMessage={errorMessage}
          onClearError={() => setErrorMessage(null)}
        />
      ) : (
        <>
          <TopBar
            onOpenNewFile={() => openFileInputRef.current?.click()}
            onJumpToPage={handleJumpToPage}
            onZoomIn={handleZoomIn}
            onZoomOut={handleZoomOut}
            onOpenWorkspace={handleOpenWorkspace}
          />

          {/* Non-blocking document notice / error banner */}
          {(notice || errorMessage) && (
            <div
              role={errorMessage ? 'alert' : 'status'}
              className={`flex shrink-0 items-center justify-between border-b border-[var(--border)] px-4 py-1.5 text-[12px] ${
                errorMessage
                  ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                  : 'bg-[var(--surface-subtle)] text-[var(--text-muted)]'
              }`}
            >
              <div className="flex items-center gap-2">
                {errorMessage ? (
                  <AlertCircle size={14} strokeWidth={1.6} />
                ) : (
                  <Info size={14} strokeWidth={1.6} />
                )}
                <span>{errorMessage || notice}</span>
              </div>
              <button
                type="button"
                aria-label="Dismiss message"
                onClick={() => {
                  setNotice(null);
                  setErrorMessage(null);
                }}
                className="flex h-5 w-5 items-center justify-center rounded hover:bg-[var(--surface-hover)]"
              >
                <X size={13} strokeWidth={1.6} />
              </button>
            </div>
          )}

          {/* Workspace body */}
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <ToolRail
              onTriggerImageUpload={triggerImageUpload}
              onOpenQrStudio={() => setQrOpen(true)}
            />

            <ThumbnailSidebar
              onSelectPage={handleJumpToPage}
              onMergePdf={() => mergeFileInputRef.current?.click()}
            />

            <DocumentViewer scrollToPageRef={scrollToPageRef} />

            <PropertiesPanel onTriggerImageUpload={triggerImageUpload} />
          </div>
        </>
      )}

      {/* Global drag-to-open file overlay */}
      {globalFileDrag && (
        <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-black/35 p-6">
          <div className="flex flex-col items-center gap-2 rounded-[10px] border border-[var(--accent)] bg-[var(--surface-elevated)] px-8 py-6 text-center">
            <FileUp
              size={22}
              strokeWidth={1.6}
              className="text-[var(--accent)]"
            />
            <p className="text-[14px] font-medium text-[var(--text)]">
              Drop PDF or image to open
            </p>
            <p className="text-[12px] text-[var(--text-muted)]">
              Drop multiple images to launch Batch Processor
            </p>
          </div>
        </div>
      )}

      {/* Global Dialogs */}
      <SettingsDialog />
      <SignatureDialog />
      <ExportDialog />
      <ShortcutsDialog />
      <QrStudioDialog
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        canStampOnActiveDocument={isPdfLoaded || isImageLoaded}
        activeDocumentLabel={activeDocLabel}
        onStampOnDocument={handleStampQrOnActiveDocument}
      />
      <PasswordDialog
        open={Boolean(passwordReq)}
        fileName={passwordReq?.fileName ?? ''}
        errorMessage={passwordReq?.errorMessage ?? null}
        onSubmit={(password) => {
          if (!passwordReq) return;
          void processPdfBytes(
            passwordReq.bytes,
            passwordReq.fileName,
            passwordReq.fileSizeBytes,
            passwordReq.mode,
            password
          );
        }}
        onCancel={() => setPasswordReq(null)}
      />
    </div>
  );
}
