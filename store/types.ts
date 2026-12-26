export type ToolType =
  | 'select'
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
  | 'image'
  | 'signature'
  | 'redact'
  | 'form';

export type ShapeToolType =
  | 'rect'
  | 'rounded-rect'
  | 'ellipse'
  | 'triangle'
  | 'diamond'
  | 'star'
  | 'line'
  | 'arrow';

export type BoxShapeType =
  | 'rect'
  | 'rounded-rect'
  | 'ellipse'
  | 'triangle'
  | 'diamond'
  | 'star';

export type StrokeStyle = 'solid' | 'dashed';

export type ZoomMode = 'custom' | 'fit-width' | 'fit-page';

export type PageRotation = 0 | 90 | 180 | 270;

export type TextFontFamily = 'Helvetica' | 'Times' | 'Courier';

export type TextAlign = 'left' | 'center' | 'right';

export interface PageModel {
  id: string;
  kind: 'pdf' | 'blank';
  sourceId?: string;
  sourcePageIndex?: number;
  /** Unrotated raw PDF page width in points (72 DPI) */
  rawWidth: number;
  /** Unrotated raw PDF page height in points (72 DPI) */
  rawHeight: number;
  /** Original /Rotate metadata from source PDF */
  baseRotation: PageRotation;
  /** Additional user-applied clockwise rotation */
  rotation: PageRotation;
}

export interface BaseAnnotation {
  id: string;
  pageId: string;
  /** Top-left X in current visual PDF points */
  x: number;
  /** Top-left Y in current visual PDF points */
  y: number;
  /** Width in PDF points */
  width: number;
  /** Height in PDF points */
  height: number;
  /** Clockwise rotation in degrees around center */
  rotation: number;
  opacity: number;
}

export interface TextAnnotation extends BaseAnnotation {
  type: 'text';
  text: string;
  fontFamily: TextFontFamily;
  fontSize: number;
  color: string;
  bold: boolean;
  italic: boolean;
  align: TextAlign;
}

export interface NormalizedPoint {
  /** 0..1 relative to annotation width */
  x: number;
  /** 0..1 relative to annotation height */
  y: number;
}

export interface PathAnnotation extends BaseAnnotation {
  type: 'pen' | 'highlighter';
  points: NormalizedPoint[];
  color: string;
  strokeWidth: number;
}

export interface ShapeAnnotation extends BaseAnnotation {
  type: BoxShapeType;
  strokeColor: string;
  strokeWidth: number;
  fillColor: string; // 'transparent' or hex
  strokeStyle?: StrokeStyle;
}

export interface LineAnnotation extends BaseAnnotation {
  type: 'line' | 'arrow';
  /** Start endpoint normalized 0..1 inside bounding box */
  start: NormalizedPoint;
  /** End endpoint normalized 0..1 inside bounding box */
  end: NormalizedPoint;
  strokeColor: string;
  strokeWidth: number;
  strokeStyle?: StrokeStyle;
}

export interface ImageAnnotation extends BaseAnnotation {
  type: 'image';
  dataUrl: string;
  mimeType: 'image/png' | 'image/jpeg';
  naturalWidth: number;
  naturalHeight: number;
}

export interface SignatureAnnotation extends BaseAnnotation {
  type: 'signature';
  dataUrl: string;
  label?: string;
  inkColor?: string;
  naturalWidth: number;
  naturalHeight: number;
}

export interface RedactAnnotation extends BaseAnnotation {
  type: 'redact';
  fillColor: string;
}

export type Annotation =
  | TextAnnotation
  | PathAnnotation
  | ShapeAnnotation
  | LineAnnotation
  | ImageAnnotation
  | SignatureAnnotation
  | RedactAnnotation;

export interface FormField {
  id: string;
  pageId: string;
  fieldName: string;
  fieldType: 'text' | 'checkbox' | 'radio' | 'select';
  /** Top-left visual PDF points */
  x: number;
  y: number;
  width: number;
  height: number;
  multiLine?: boolean;
  options?: string[];
  exportValue?: string;
  defaultValue?: string | boolean;
  readOnly?: boolean;
}

export interface SavedSignature {
  id: string;
  name: string;
  dataUrl: string;
  inkColor?: string;
  width: number;
  height: number;
  createdAt: number;
}

export interface ToolDefaults {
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
  redact: {
    fillColor: string;
  };
}

export interface DocumentSnapshot {
  pages: PageModel[];
  annotations: Annotation[];
  formFields: FormField[];
  formValues: Record<string, string | boolean>;
}
