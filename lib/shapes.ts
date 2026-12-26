import type { BoxShapeType, ShapeToolType } from '@/store/types';

export function isBoxShapeType(t: string): t is BoxShapeType {
  return (
    t === 'rect' ||
    t === 'rounded-rect' ||
    t === 'ellipse' ||
    t === 'triangle' ||
    t === 'diamond' ||
    t === 'star'
  );
}

export function isShapeToolType(t: string): t is ShapeToolType {
  return isBoxShapeType(t) || t === 'line' || t === 'arrow';
}

export function isShapeAnnotation<T extends { type: string }>(
  obj: T
): obj is Extract<T, { type: BoxShapeType }> {
  return isBoxShapeType(obj.type);
}

/**
 * Returns normalized polygon vertices (0..1 in top-down screen space)
 * for polygon-based shapes (`triangle`, `diamond`, `star`).
 */
export function getPolygonVertices(
  type: 'triangle' | 'diamond' | 'star'
): Array<{ x: number; y: number }> {
  if (type === 'triangle') {
    return [
      { x: 0.5, y: 0.04 },
      { x: 0.96, y: 0.95 },
      { x: 0.04, y: 0.95 },
    ];
  }
  if (type === 'diamond') {
    return [
      { x: 0.5, y: 0.03 },
      { x: 0.97, y: 0.5 },
      { x: 0.5, y: 0.97 },
      { x: 0.03, y: 0.5 },
    ];
  }
  // 5-point star centered at (0.5, 0.52) so visual weight feels balanced
  const pts: Array<{ x: number; y: number }> = [];
  const cx = 0.5;
  const cy = 0.52;
  const outerR = 0.47;
  const innerR = 0.2;
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? outerR : innerR;
    pts.push({
      x: cx + Math.cos(angle) * r,
      y: cy + Math.sin(angle) * r,
    });
  }
  return pts;
}

/**
 * Draws any BoxShapeType cleanly onto a 2D canvas context.
 */
export function drawBoxShapeOnCanvas(
  ctx: CanvasRenderingContext2D,
  type: BoxShapeType,
  x: number,
  y: number,
  w: number,
  h: number,
  options: {
    fillColor: string;
    strokeColor: string;
    strokeWidth: number;
    strokeStyle?: 'solid' | 'dashed';
  }
): void {
  const { fillColor, strokeColor, strokeWidth, strokeStyle = 'solid' } = options;
  const hasFill = Boolean(fillColor && fillColor !== 'transparent');
  const hasStroke = Boolean(
    strokeWidth > 0 && strokeColor && strokeColor !== 'transparent'
  );

  ctx.beginPath();
  if (type === 'rect') {
    ctx.rect(x, y, w, h);
  } else if (type === 'rounded-rect') {
    const r = Math.min(w, h) * 0.16;
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, r);
    } else {
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    }
  } else if (type === 'ellipse') {
    ctx.ellipse(
      x + w / 2,
      y + h / 2,
      Math.max(1, w / 2),
      Math.max(1, h / 2),
      0,
      0,
      Math.PI * 2
    );
  } else {
    const verts = getPolygonVertices(type);
    verts.forEach((v, idx) => {
      const px = x + v.x * w;
      const py = y + v.y * h;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
  }

  if (hasFill) {
    ctx.fillStyle = fillColor;
    ctx.fill();
  }
  if (hasStroke) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = strokeWidth;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (strokeStyle === 'dashed') {
      ctx.setLineDash([Math.max(4, strokeWidth * 3), Math.max(3, strokeWidth * 2)]);
    } else {
      ctx.setLineDash([]);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }
}
