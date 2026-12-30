export type EditorTool = 'crop' | 'draw' | 'text' | 'sticker';

export type BrushKind = 'marker' | 'arrow' | 'neon' | 'eraser';

export type TextBgStyle = 'plain' | 'stroke' | 'pill';

export type TextAlignMode = 'left' | 'center' | 'right';

export type TextFontId = 'sans' | 'serif' | 'mono' | 'display';

export interface Point2D {
  x: number;
  y: number;
}

export interface PaintStroke {
  id: string;
  kind: BrushKind;
  color: string;
  /** Logical brush width relative to a 400px reference dimension */
  width: number;
  /** 0.1..1 opacity (ignored for eraser & neon core) */
  opacity: number;
  /** Points in normalized uncropped image world coordinates [0..1] x [0..1] */
  points: Point2D[];
}

export interface CropRect {
  /** Normalized inside the 90°-rotated frame [0..1] */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TransformState {
  /** Discrete rotation: 0 | 90 | 180 | 270 */
  rotation: number;
  /** Horizontal flip */
  flipX: boolean;
  /** Fine straighten angle in degrees: -45..+45 */
  straighten: number;
  /** Crop rectangle normalized inside the 90°-rotated base frame */
  crop: CropRect;
  /** Selected preset id for UI highlight */
  aspectId: AspectPresetId;
}

export type AspectPresetId = 'original' | 'free' | '1:1' | '4:3' | '16:9' | '3:2';

export interface TextEntity {
  id: string;
  kind: 'text';
  text: string;
  color: string;
  bgStyle: TextBgStyle;
  align: TextAlignMode;
  font: TextFontId;
  /** Normalized uncropped image world coordinates [0..1] */
  x: number;
  y: number;
  /** Scale multiplier (1 = default font size ~6% of base min side) */
  scale: number;
  /** Extra entity rotation in degrees (relative to upright screen orientation) */
  rotation: number;
  flipX: boolean;
}

export interface StickerEntity {
  id: string;
  kind: 'sticker' | 'emoji';
  /** For emoji fallback text or alt label */
  emoji?: string;
  /** Image/data URL for rasterized sticker or static frame */
  imageUrl?: string;
  /** Normalized uncropped image world coordinates [0..1] */
  x: number;
  y: number;
  /** Scale multiplier (1 = ~22% of base min side for sticker, ~12% for emoji) */
  scale: number;
  rotation: number;
  flipX: boolean;
  aspectRatio: number; // w / h
}

export type EditorEntity = TextEntity | StickerEntity;

export interface EditorSnapshot {
  transform: TransformState;
  strokes: PaintStroke[];
  entities: EditorEntity[];
}

export const TG_PALETTE = [
  '#FFFFFF',
  '#000000',
  '#EF4444',
  '#F97316',
  '#FACC15',
  '#22C55E',
  '#06B6D4',
  '#3B82F6',
  '#A855F7',
  '#EC4899',
];

export const ASPECT_PRESETS: Array<{
  id: AspectPresetId;
  label: string;
  ratio: number | null;
}> = [
  {id: 'original', label: 'Оригинал', ratio: -1},
  {id: 'free', label: 'Свободно', ratio: null},
  {id: '1:1', label: '1:1', ratio: 1},
  {id: '4:3', label: '4:3', ratio: 4 / 3},
  {id: '16:9', label: '16:9', ratio: 16 / 9},
  {id: '3:2', label: '3:2', ratio: 3 / 2},
];

export const TEXT_FONTS: Array<{
  id: TextFontId;
  label: string;
  family: string;
  weight: string;
  uppercase?: boolean;
}> = [
  {
    id: 'sans',
    label: 'Sans',
    family: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, system-ui, sans-serif',
    weight: '700',
  },
  {
    id: 'serif',
    label: 'Serif',
    family: 'Georgia, "Times New Roman", serif',
    weight: '700',
  },
  {
    id: 'mono',
    label: 'Mono',
    family: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
    weight: '700',
  },
  {
    id: 'display',
    label: 'Акцент',
    family: '"Plus Jakarta Sans", Impact, system-ui, sans-serif',
    weight: '900',
    uppercase: true,
  },
];

export const MIN_CROP_SIZE = 0.14;
export const DEFAULT_TRANSFORM: TransformState = {
  rotation: 0,
  flipX: false,
  straighten: 0,
  crop: {x: 0, y: 0, w: 1, h: 1},
  aspectId: 'free',
};

export function createEntityId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function getRotatedBaseSize(
  imgW: number,
  imgH: number,
  rotation: number
): {baseW: number; baseH: number} {
  const norm = ((rotation % 360) + 360) % 360;
  if (norm === 90 || norm === 270) {
    return {baseW: imgH, baseH: imgW};
  }
  return {baseW: imgW, baseH: imgH};
}

/**
 * Exact minimum scale factor required so a rectangle of size (w, h) rotated by
 * `angleDeg` still completely covers an axis-aligned rectangle of size (w, h)
 * with zero empty black corners.
 */
export function computeStraightenZoom(
  w: number,
  h: number,
  angleDeg: number
): number {
  if (!angleDeg || w <= 0 || h <= 0) return 1;
  const rad = (Math.abs(angleDeg) * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const zx = (w * c + h * s) / w;
  const zy = (w * s + h * c) / h;
  return Math.max(1, zx, zy);
}

/**
 * Applies the unified photo transform matrix (centered at baseW/2, baseH/2)
 * mapping uncropped source-image coordinates (-imgW/2..imgW/2, -imgH/2..imgH/2)
 * into the 90°-rotated base canvas (0..baseW, 0..baseH).
 */
export function applyPhotoTransformToCtx(
  ctx: CanvasRenderingContext2D,
  imgW: number,
  imgH: number,
  transform: TransformState
): void {
  const {baseW, baseH} = getRotatedBaseSize(imgW, imgH, transform.rotation);
  const zoom = computeStraightenZoom(baseW, baseH, transform.straighten);
  const totalRad = ((transform.rotation + transform.straighten) * Math.PI) / 180;

  ctx.translate(baseW / 2, baseH / 2);
  ctx.rotate(totalRad);
  ctx.scale(zoom * (transform.flipX ? -1 : 1), zoom);
  ctx.translate(-imgW / 2, -imgH / 2);
}

/**
 * Converts a point in 90°-rotated base canvas coordinates [0..baseW, 0..baseH]
 * back into normalized uncropped source-image world coordinates [0..1, 0..1].
 */
export function basePointToWorldNorm(
  bx: number,
  by: number,
  imgW: number,
  imgH: number,
  transform: TransformState
): Point2D {
  const {baseW, baseH} = getRotatedBaseSize(imgW, imgH, transform.rotation);
  const zoom = computeStraightenZoom(baseW, baseH, transform.straighten);
  const totalRad = -((transform.rotation + transform.straighten) * Math.PI) / 180;

  const dx = bx - baseW / 2;
  const dy = by - baseH / 2;
  const c = Math.cos(totalRad);
  const s = Math.sin(totalRad);

  let rx = dx * c - dy * s;
  let ry = dx * s + dy * c;

  rx = rx / (zoom * (transform.flipX ? -1 : 1));
  ry = ry / zoom;

  return {
    x: (rx + imgW / 2) / imgW,
    y: (ry + imgH / 2) / imgH,
  };
}

/**
 * Converts normalized uncropped source-image world coordinates [0..1, 0..1]
 * forward into 90°-rotated base canvas coordinates [0..baseW, 0..baseH].
 */
export function worldNormToBasePoint(
  wx: number,
  wy: number,
  imgW: number,
  imgH: number,
  transform: TransformState
): Point2D {
  const {baseW, baseH} = getRotatedBaseSize(imgW, imgH, transform.rotation);
  const zoom = computeStraightenZoom(baseW, baseH, transform.straighten);
  const totalRad = ((transform.rotation + transform.straighten) * Math.PI) / 180;

  const lx = (wx - 0.5) * imgW * zoom * (transform.flipX ? -1 : 1);
  const ly = (wy - 0.5) * imgH * zoom;
  const c = Math.cos(totalRad);
  const s = Math.sin(totalRad);

  return {
    x: baseW / 2 + lx * c - ly * s,
    y: baseH / 2 + lx * s + ly * c,
  };
}

export function isLightColor(hex: string): boolean {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return true;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150;
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return `rgba(255,255,255,${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/**
 * Traces a smooth quadratic Bézier path through point midpoints.
 */
function traceSmoothPath(
  ctx: CanvasRenderingContext2D,
  pts: Point2D[],
  w: number,
  h: number
): void {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x * w, pts[0].y * h);
  if (pts.length === 1) {
    ctx.lineTo(pts[0].x * w + 0.01, pts[0].y * h + 0.01);
    return;
  }
  if (pts.length === 2) {
    ctx.lineTo(pts[1].x * w, pts[1].y * h);
    return;
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = ((pts[i].x + pts[i + 1].x) / 2) * w;
    const my = ((pts[i].y + pts[i + 1].y) / 2) * h;
    ctx.quadraticCurveTo(pts[i].x * w, pts[i].y * h, mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x * w, last.y * h);
}

/**
 * Draws a single paint stroke onto a paint-layer canvas sized (imgW, imgH).
 */
export function drawStrokeToLayer(
  ctx: CanvasRenderingContext2D,
  stroke: PaintStroke,
  imgW: number,
  imgH: number
): void {
  const pts = stroke.points;
  if (pts.length === 0) return;

  const minSide = Math.min(imgW, imgH);
  const pxWidth = Math.max(1.5, stroke.width * (minSide / 320));

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stroke.kind === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.lineWidth = pxWidth * 1.65;
    traceSmoothPath(ctx, pts, imgW, imgH);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (stroke.kind === 'neon') {
    // Outer soft colored glow + crisp white inner core
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = hexToRgba(stroke.color, 0.36);
    ctx.lineWidth = pxWidth * 2.7;
    ctx.shadowColor = stroke.color;
    ctx.shadowBlur = pxWidth * 2.4;
    traceSmoothPath(ctx, pts, imgW, imgH);
    ctx.stroke();

    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = pxWidth * 1.35;
    ctx.shadowBlur = pxWidth * 1.3;
    traceSmoothPath(ctx, pts, imgW, imgH);
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = Math.max(1.5, pxWidth * 0.56);
    traceSmoothPath(ctx, pts, imgW, imgH);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Marker / Arrow base stroke
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = Math.max(0.1, Math.min(1, stroke.opacity));
  ctx.strokeStyle = stroke.color;
  ctx.lineWidth = pxWidth;
  traceSmoothPath(ctx, pts, imgW, imgH);
  ctx.stroke();

  if (stroke.kind === 'arrow' && pts.length >= 2) {
    const end = pts[pts.length - 1];
    // Find an earlier point far enough away for a stable arrowhead tangent
    let prev = pts[pts.length - 2];
    const ex = end.x * imgW;
    const ey = end.y * imgH;
    const minDist = pxWidth * 1.5;
    for (let i = pts.length - 2; i >= 0; i--) {
      const dx = ex - pts[i].x * imgW;
      const dy = ey - pts[i].y * imgH;
      prev = pts[i];
      if (Math.hypot(dx, dy) >= minDist) break;
    }
    const angle = Math.atan2(ey - prev.y * imgH, ex - prev.x * imgW);
    const headLen = Math.max(12, pxWidth * 3.6);
    const spread = Math.PI / 5.5;

    ctx.beginPath();
    ctx.moveTo(
      ex - headLen * Math.cos(angle - spread),
      ey - headLen * Math.sin(angle - spread)
    );
    ctx.lineTo(ex, ey);
    ctx.lineTo(
      ex - headLen * Math.cos(angle + spread),
      ey - headLen * Math.sin(angle + spread)
    );
    ctx.stroke();
  }

  ctx.restore();
}

export function getTextEntityMetrics(
  ctx: CanvasRenderingContext2D,
  entity: TextEntity,
  minSide: number
): {
  fontSize: number;
  lineHeight: number;
  lines: string[];
  width: number;
  height: number;
  padX: number;
  padY: number;
  fontCss: string;
} {
  const fontMeta = TEXT_FONTS.find((f) => f.id === entity.font) ?? TEXT_FONTS[0];
  const fontSize = Math.max(14, Math.round(minSide * 0.068 * entity.scale));
  const lineHeight = fontSize * 1.24;
  const fontCss = `${fontMeta.weight} ${fontSize}px ${fontMeta.family}`;
  ctx.font = fontCss;

  const rawText = fontMeta.uppercase ? entity.text.toUpperCase() : entity.text;
  const lines = rawText.split('\n');
  let maxW = 0;
  for (const line of lines) {
    maxW = Math.max(maxW, ctx.measureText(line || ' ').width);
  }
  const padX = fontSize * 0.42;
  const padY = fontSize * 0.24;
  return {
    fontSize,
    lineHeight,
    lines,
    width: maxW + padX * 2,
    height: lines.length * lineHeight + padY * 2,
    padX,
    padY,
    fontCss,
  };
}

export function drawTextEntityToCtx(
  ctx: CanvasRenderingContext2D,
  entity: TextEntity,
  centerX: number,
  centerY: number,
  minSide: number
): {width: number; height: number} {
  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.rotate((entity.rotation * Math.PI) / 180);
  if (entity.flipX) ctx.scale(-1, 1);

  const m = getTextEntityMetrics(ctx, entity, minSide);
  ctx.font = m.fontCss;
  ctx.textBaseline = 'middle';
  ctx.textAlign = entity.align;

  const totalTextH = m.lines.length * m.lineHeight;
  const startY = -totalTextH / 2 + m.lineHeight / 2;

  const textX =
    entity.align === 'left'
      ? -m.width / 2 + m.padX
      : entity.align === 'right'
        ? m.width / 2 - m.padX
        : 0;

  if (entity.bgStyle === 'pill') {
    const bgColor = isLightColor(entity.color)
      ? 'rgba(0,0,0,0.82)'
      : 'rgba(255,255,255,0.92)';
    const radius = m.fontSize * 0.3;
    ctx.fillStyle = bgColor;
    for (let i = 0; i < m.lines.length; i++) {
      const line = m.lines[i] || ' ';
      const lw = ctx.measureText(line).width;
      const ly = startY + i * m.lineHeight;
      const rw = lw + m.padX * 1.9;
      const rh = m.lineHeight * 1.04;
      let rx = -rw / 2;
      if (entity.align === 'left') rx = -m.width / 2 + m.padX - m.padX * 0.95;
      else if (entity.align === 'right') rx = m.width / 2 - m.padX - lw - m.padX * 0.95;
      const ry = ly - rh / 2;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(rx, ry, rw, rh, radius);
      } else {
        ctx.rect(rx, ry, rw, rh);
      }
      ctx.fill();
    }
  }

  for (let i = 0; i < m.lines.length; i++) {
    const line = m.lines[i];
    const ly = startY + i * m.lineHeight;
    if (entity.bgStyle === 'stroke') {
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(3, m.fontSize * 0.16);
      ctx.strokeStyle = isLightColor(entity.color) ? '#000000' : '#FFFFFF';
      ctx.strokeText(line, textX, ly);
    } else if (entity.bgStyle === 'plain') {
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = Math.max(4, m.fontSize * 0.18);
      ctx.shadowOffsetY = 1;
    }
    ctx.fillStyle = entity.color;
    ctx.fillText(line, textX, ly);
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
  }

  ctx.restore();
  return {width: m.width, height: m.height};
}

export function getStickerEntitySize(
  entity: StickerEntity,
  minSide: number
): {width: number; height: number} {
  const baseFrac = entity.kind === 'emoji' ? 0.16 : 0.28;
  const side = Math.max(28, minSide * baseFrac * entity.scale);
  const ratio = entity.aspectRatio > 0 ? entity.aspectRatio : 1;
  if (ratio >= 1) {
    return {width: side, height: side / ratio};
  }
  return {width: side * ratio, height: side};
}

export function drawStickerEntityToCtx(
  ctx: CanvasRenderingContext2D,
  entity: StickerEntity,
  centerX: number,
  centerY: number,
  minSide: number,
  imageCache: Map<string, HTMLImageElement>
): {width: number; height: number} {
  const {width, height} = getStickerEntitySize(entity, minSide);
  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.rotate((entity.rotation * Math.PI) / 180);
  if (entity.flipX) ctx.scale(-1, 1);

  if (entity.imageUrl) {
    const img = imageCache.get(entity.imageUrl);
    if (img && img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, -width / 2, -height / 2, width, height);
    } else if (entity.emoji) {
      ctx.font = `${Math.round(Math.min(width, height) * 0.82)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(entity.emoji, 0, 2);
    }
  } else if (entity.emoji) {
    ctx.font = `${Math.round(Math.min(width, height) * 0.86)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(entity.emoji, 0, 2);
  }

  ctx.restore();
  return {width, height};
}

export function snapAngleDeg(angleDeg: number): {angle: number; snapped: boolean} {
  const norm = ((angleDeg % 360) + 360) % 360;
  const targets = [0, 90, 180, 270, 360];
  const threshold = 4.5;
  for (const t of targets) {
    if (Math.abs(norm - t) <= threshold) {
      const snapped = t === 360 ? 0 : t;
      return {angle: snapped, snapped: true};
    }
  }
  return {angle: angleDeg, snapped: false};
}
