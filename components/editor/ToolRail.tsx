'use client';

import {
  ArrowUpRight,
  Circle,
  Diamond,
  EyeOff,
  Highlighter,
  ImagePlus,
  Keyboard,
  Minus,
  MousePointer2,
  PanelLeft,
  PenLine,
  PenTool,
  QrCode,
  RectangleHorizontal,
  Square,
  Star,
  TextCursorInput,
  Triangle,
  Type,
} from 'lucide-react';
import type { ShapeToolType, ToolType } from '@/store/types';
import { useEditorStore } from '@/store/editorStore';
import { isShapeToolType } from '@/lib/shapes';
import { Tooltip } from '@/components/ui/Tooltip';

interface ToolRailProps {
  onTriggerImageUpload: () => void;
  onOpenQrStudio: () => void;
}

const SHAPE_ICONS: Record<ShapeToolType, typeof Square> = {
  rect: Square,
  'rounded-rect': RectangleHorizontal,
  ellipse: Circle,
  triangle: Triangle,
  diamond: Diamond,
  star: Star,
  line: Minus,
  arrow: ArrowUpRight,
};

export function ToolRail({
  onTriggerImageUpload,
  onOpenQrStudio,
}: ToolRailProps) {
  const activeTool = useEditorStore((s) => s.activeTool);
  const lastShapeTool = useEditorStore((s) => s.lastShapeTool);
  const sidebarOpen = useEditorStore((s) => s.sidebarOpen);
  const savedSignatures = useEditorStore((s) => s.savedSignatures);

  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const setSidebarOpen = useEditorStore((s) => s.setSidebarOpen);
  const setSignatureModalOpen = useEditorStore((s) => s.setSignatureModalOpen);
  const setShortcutsOpen = useEditorStore((s) => s.setShortcutsOpen);

  const isShapeActive = isShapeToolType(activeTool);

  const ActiveShapeIcon = SHAPE_ICONS[lastShapeTool] ?? Square;

  const handleSelectTool = (tool: ToolType) => {
    if (tool === 'image') {
      setActiveTool('image');
      onTriggerImageUpload();
      return;
    }
    if (tool === 'signature') {
      setActiveTool('signature');
      if (savedSignatures.length === 0) {
        setSignatureModalOpen(true);
      }
      return;
    }
    setActiveTool(tool);
  };

  return (
    <aside
      aria-label="Editing tools"
      className="z-20 flex w-12 shrink-0 flex-col items-center justify-between border-r border-[var(--border)] bg-[var(--surface)] py-2"
    >
      <div className="flex flex-col items-center gap-1">
        <RailButton
          label="Select"
          shortcut="V"
          active={activeTool === 'select'}
          onClick={() => handleSelectTool('select')}
        >
          <MousePointer2 size={17} strokeWidth={1.6} />
        </RailButton>

        <div className="my-1 h-[1px] w-6 bg-[var(--border)]" />

        <RailButton
          label="Text"
          shortcut="T"
          active={activeTool === 'text'}
          onClick={() => handleSelectTool('text')}
        >
          <Type size={17} strokeWidth={1.6} />
        </RailButton>

        <RailButton
          label="Pen"
          shortcut="P"
          active={activeTool === 'pen'}
          onClick={() => handleSelectTool('pen')}
        >
          <PenTool size={17} strokeWidth={1.6} />
        </RailButton>

        <RailButton
          label="Highlighter"
          shortcut="H"
          active={activeTool === 'highlighter'}
          onClick={() => handleSelectTool('highlighter')}
        >
          <Highlighter size={17} strokeWidth={1.6} />
        </RailButton>

        <RailButton
          label="Shapes"
          shortcut="R / O / L / A"
          active={isShapeActive}
          onClick={() => handleSelectTool(lastShapeTool)}
        >
          <ActiveShapeIcon size={17} strokeWidth={1.6} />
        </RailButton>

        <div className="my-1 h-[1px] w-6 bg-[var(--border)]" />

        <RailButton
          label="Insert image"
          shortcut="I"
          active={activeTool === 'image'}
          onClick={() => handleSelectTool('image')}
        >
          <ImagePlus size={17} strokeWidth={1.6} />
        </RailButton>

        <RailButton
          label="Signature"
          shortcut="S"
          active={activeTool === 'signature'}
          onClick={() => handleSelectTool('signature')}
        >
          <PenLine size={17} strokeWidth={1.6} />
        </RailButton>

        <RailButton
          label="QR Code stamp"
          active={false}
          onClick={onOpenQrStudio}
        >
          <QrCode size={17} strokeWidth={1.6} />
        </RailButton>

        <RailButton
          label="Redact"
          shortcut="X"
          active={activeTool === 'redact'}
          onClick={() => handleSelectTool('redact')}
        >
          <EyeOff size={17} strokeWidth={1.6} />
        </RailButton>

        <RailButton
          label="Form fill"
          shortcut="F"
          active={activeTool === 'form'}
          onClick={() => handleSelectTool('form')}
        >
          <TextCursorInput size={17} strokeWidth={1.6} />
        </RailButton>
      </div>

      {/* Bottom utility toggles */}
      <div className="flex flex-col items-center gap-1">
        <RailButton
          label={sidebarOpen ? 'Hide thumbnails' : 'Show thumbnails'}
          active={sidebarOpen}
          onClick={() => setSidebarOpen(!sidebarOpen)}
        >
          <PanelLeft size={17} strokeWidth={1.6} />
        </RailButton>

        <RailButton
          label="Keyboard shortcuts"
          shortcut="?"
          active={false}
          onClick={() => setShortcutsOpen(true)}
        >
          <Keyboard size={17} strokeWidth={1.6} />
        </RailButton>
      </div>
    </aside>
  );
}

function RailButton({
  label,
  shortcut,
  active,
  onClick,
  children,
}: {
  label: string;
  shortcut?: string;
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip label={label} shortcut={shortcut} side="right">
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        onClick={onClick}
        className={`flex h-8 w-8 items-center justify-center rounded-[6px] transition-colors duration-150 ${
          active
            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
            : 'text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]'
        }`}
      >
        {children}
      </button>
    </Tooltip>
  );
}
