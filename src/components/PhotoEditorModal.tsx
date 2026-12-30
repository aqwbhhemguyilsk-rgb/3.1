import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import type {TelegramClient} from 'teleproto';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  Copy,
  Crop,
  Eraser,
  FlipHorizontal2,
  Loader2,
  MoveUpRight,
  PenLine,
  Pipette,
  Redo2,
  RotateCcw,
  RotateCw,
  Send,
  Sparkles,
  Sticker,
  Trash2,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {telegramService} from '../services/telegramClient';
import {hapticImpactLight, hapticSelection, pushBackHandler} from '../utils/native';
import {EditorStickerSheet} from './photo-editor/EditorStickerSheet';
import {
  ASPECT_PRESETS,
  DEFAULT_TRANSFORM,
  MIN_CROP_SIZE,
  TEXT_FONTS,
  TG_PALETTE,
  applyPhotoTransformToCtx,
  basePointToWorldNorm,
  createEntityId,
  drawStickerEntityToCtx,
  drawStrokeToLayer,
  drawTextEntityToCtx,
  getRotatedBaseSize,
  getStickerEntitySize,
  getTextEntityMetrics,
  isLightColor,
  rgbToHex,
  snapAngleDeg,
  worldNormToBasePoint,
  type AspectPresetId,
  type BrushKind,
  type CropRect,
  type EditorEntity,
  type EditorSnapshot,
  type EditorTool,
  type PaintStroke,
  type Point2D,
  type StickerEntity,
  type TextAlignMode,
  type TextBgStyle,
  type TextEntity,
  type TextFontId,
  type TransformState,
} from './photo-editor/types';

export interface PhotoEditorModalProps {
  file: File;
  client?: TelegramClient | null;
  confirmLabel?: string;
  confirmIcon?: 'check' | 'send';
  onSave: (editedFile: File) => void;
  onCancel: () => void;
}

type CropDragMode =
  | null
  | 'move'
  | 'nw'
  | 'ne'
  | 'sw'
  | 'se'
  | 'n'
  | 's'
  | 'e'
  | 'w';

interface LoadedSource {
  drawable: ImageBitmap | HTMLImageElement;
  width: number;
  height: number;
  isBitmap: boolean;
}

const MAX_UNDO_STEPS = 40;
const MAX_DECODE_DIM = 2560;
const PREVIEW_MAX_DIM = 1440;

function cloneSnapshot(s: EditorSnapshot): EditorSnapshot {
  return {
    transform: {...s.transform, crop: {...s.transform.crop}},
    strokes: s.strokes.map((st) => ({...st, points: st.points.map((p) => ({...p}))})),
    entities: s.entities.map((e) => ({...e})),
  };
}

async function decodeImageWithExif(file: File, maxDim = MAX_DECODE_DIM): Promise<LoadedSource> {
  if (typeof createImageBitmap === 'function') {
    try {
      const raw = await createImageBitmap(file, {imageOrientation: 'from-image'});
      const scale = Math.min(1, maxDim / Math.max(raw.width, raw.height));
      if (scale < 0.999) {
        const w = Math.max(1, Math.round(raw.width * scale));
        const h = Math.max(1, Math.round(raw.height * scale));
        const resized = await createImageBitmap(raw, {
          resizeWidth: w,
          resizeHeight: h,
          resizeQuality: 'high',
        });
        raw.close();
        return {drawable: resized, width: resized.width, height: resized.height, isBitmap: true};
      }
      return {drawable: raw, width: raw.width, height: raw.height, isBitmap: true};
    } catch {
      // Fallback to HTMLImageElement below
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('IMAGE_LOAD_FAILED'));
      el.src = url;
    });
    const w0 = img.naturalWidth || 1;
    const h0 = img.naturalHeight || 1;
    const scale = Math.min(1, maxDim / Math.max(w0, h0));
    if (scale < 0.999) {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w0 * scale));
      c.height = Math.max(1, Math.round(h0 * scale));
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, c.width, c.height);
        const bmp =
          typeof createImageBitmap === 'function' ? await createImageBitmap(c) : null;
        if (bmp) {
          c.width = 0;
          c.height = 0;
          return {drawable: bmp, width: bmp.width, height: bmp.height, isBitmap: true};
        }
      }
    }
    return {drawable: img, width: w0, height: h0, isBitmap: false};
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const PhotoEditorModal: React.FC<PhotoEditorModalProps> = ({
  file,
  client,
  confirmLabel = 'Готово',
  confirmIcon = 'check',
  onSave,
  onCancel,
}) => {
  const effectiveClient = useMemo(
    () => client ?? telegramService.getRawClient(),
    [client]
  );

  const [source, setSource] = useState<LoadedSource | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [activeTool, setActiveTool] = useState<EditorTool>('crop');
  const [saving, setSaving] = useState(false);
  const [exportMaxDim, setExportMaxDim] = useState<2560 | 1280>(2560);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  // Core editable document state
  const [transform, setTransform] = useState<TransformState>(() => ({
    ...DEFAULT_TRANSFORM,
    crop: {...DEFAULT_TRANSFORM.crop},
  }));
  const [strokes, setStrokes] = useState<PaintStroke[]>([]);
  const [entities, setEntities] = useState<EditorEntity[]>([]);
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);

  // Undo / Redo history
  const [undoStack, setUndoStack] = useState<EditorSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<EditorSnapshot[]>([]);
  const isDirty = undoStack.length > 0;

  // Viewport Zoom & Pan (1x..5x)
  const [viewZoom, setViewZoom] = useState(1);
  const [viewPan, setViewPan] = useState<{x: number; y: number}>({x: 0, y: 0});
  const [panMode, setPanMode] = useState(false);
  const viewZoomRef = useRef(1);
  viewZoomRef.current = viewZoom;
  const viewPanRef = useRef({x: 0, y: 0});
  viewPanRef.current = viewPan;
  const panModeRef = useRef(false);
  panModeRef.current = panMode;
  const lastTapRef = useRef<{time: number; x: number; y: number} | null>(null);
  const viewPinchRef = useRef<{
    startDist: number;
    startZoom: number;
    startMid: {x: number; y: number};
    startPan: {x: number; y: number};
  } | null>(null);
  const panDragRef = useRef<{
    startClient: {x: number; y: number};
    startPan: {x: number; y: number};
  } | null>(null);

  // Refs for latest state inside gesture handlers
  const transformRef = useRef(transform);
  transformRef.current = transform;
  const strokesRef = useRef(strokes);
  strokesRef.current = strokes;
  const entitiesRef = useRef(entities);
  entitiesRef.current = entities;
  const selectedEntityIdRef = useRef(selectedEntityId);
  selectedEntityIdRef.current = selectedEntityId;

  const undoStackRef = useRef<EditorSnapshot[]>([]);
  undoStackRef.current = undoStack;
  const redoStackRef = useRef<EditorSnapshot[]>([]);
  redoStackRef.current = redoStack;

  const pushUndoSnapshot = useCallback((custom?: EditorSnapshot) => {
    const snap = cloneSnapshot(
      custom ?? {
        transform: transformRef.current,
        strokes: strokesRef.current,
        entities: entitiesRef.current,
      }
    );
    setUndoStack((prev) => {
      const next = [...prev, snap];
      return next.length > MAX_UNDO_STEPS ? next.slice(next.length - MAX_UNDO_STEPS) : next;
    });
    setRedoStack([]);
  }, []);

  const handleUndo = useCallback(() => {
    const stack = undoStackRef.current;
    if (stack.length === 0) return;
    hapticSelection();
    const target = stack[stack.length - 1];
    const currentSnap = cloneSnapshot({
      transform: transformRef.current,
      strokes: strokesRef.current,
      entities: entitiesRef.current,
    });
    setUndoStack(stack.slice(0, -1));
    setRedoStack((r) => [...r, currentSnap]);
    setTransform({...target.transform, crop: {...target.transform.crop}});
    setStrokes(target.strokes);
    setEntities(target.entities);
    if (
      selectedEntityIdRef.current &&
      !target.entities.some((e) => e.id === selectedEntityIdRef.current)
    ) {
      setSelectedEntityId(null);
    }
  }, []);

  const handleRedo = useCallback(() => {
    const stack = redoStackRef.current;
    if (stack.length === 0) return;
    hapticSelection();
    const target = stack[stack.length - 1];
    const currentSnap = cloneSnapshot({
      transform: transformRef.current,
      strokes: strokesRef.current,
      entities: entitiesRef.current,
    });
    setRedoStack(stack.slice(0, -1));
    setUndoStack((u) => [...u, currentSnap]);
    setTransform({...target.transform, crop: {...target.transform.crop}});
    setStrokes(target.strokes);
    setEntities(target.entities);
  }, []);

  const clampPan = useCallback((px: number, py: number, zoom: number) => {
    if (zoom <= 1.001) return {x: 0, y: 0};
    const s = stageRef.current;
    const maxX = ((s?.clientWidth ?? 360) * (zoom - 1)) / 2 + 40;
    const maxY = ((s?.clientHeight ?? 480) * (zoom - 1)) / 2 + 40;
    return {
      x: Math.max(-maxX, Math.min(maxX, px)),
      y: Math.max(-maxY, Math.min(maxY, py)),
    };
  }, []);

  const setZoomClamped = useCallback(
    (nextZoom: number) => {
      const clamped = Math.max(1, Math.min(5, Number(nextZoom.toFixed(2))));
      setViewZoom(clamped);
      if (clamped <= 1.01) {
        setViewPan({x: 0, y: 0});
        setPanMode(false);
      } else {
        setViewPan((prev) => clampPan(prev.x, prev.y, clamped));
      }
    },
    [clampPan]
  );

  const resetViewportZoom = useCallback(() => {
    setViewZoom(1);
    setViewPan({x: 0, y: 0});
    setPanMode(false);
  }, []);

  // Brush / Paint state
  const [brushKind, setBrushKind] = useState<BrushKind>('marker');
  const [brushColor, setBrushColor] = useState('#EF4444');
  const [brushWidth, setBrushWidth] = useState(8);
  const [brushOpacity, setBrushOpacity] = useState(1);
  const [eyedropperActive, setEyedropperActive] = useState(false);
  const [eyedropperLoupe, setEyedropperLoupe] = useState<{
    x: number;
    y: number;
    color: string;
  } | null>(null);
  const [liveBrushPreview, setLiveBrushPreview] = useState(false);

  // Text editor overlay state
  const [textModalOpen, setTextModalOpen] = useState(false);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');
  const [draftColor, setDraftColor] = useState('#FFFFFF');
  const [draftBgStyle, setDraftBgStyle] = useState<TextBgStyle>('pill');
  const [draftAlign, setDraftAlign] = useState<TextAlignMode>('center');
  const [draftFont, setDraftFont] = useState<TextFontId>('sans');
  const textInputRef = useRef<HTMLTextAreaElement | null>(null);

  // Sticker sheet state
  const [stickerSheetOpen, setStickerSheetOpen] = useState(false);
  const stickerImgCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const [stickerCacheTick, setStickerCacheTick] = useState(0);

  // Entity drag / trash / snapping state
  const [draggingEntityActive, setDraggingEntityActive] = useState(false);
  const [overTrash, setOverTrash] = useState(false);
  const overTrashRef = useRef(false);
  const [snapGuideX, setSnapGuideX] = useState(false);
  const [snapGuideY, setSnapGuideY] = useState(false);
  const [selectedEntityScreenRect, setSelectedEntityScreenRect] = useState<{
    cx: number;
    cy: number;
    w: number;
    h: number;
    angle: number;
    stageLeft: number;
    stageTop: number;
  } | null>(null);
  const lastSnapStateRef = useRef({x: false, y: false, angle: false});
  const trashRef = useRef<HTMLDivElement | null>(null);

  // Canvases
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const paintLayerRef = useRef<HTMLCanvasElement | null>(null);
  const photoPickCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Active gesture refs
  const activeStrokeRef = useRef<PaintStroke | null>(null);
  const cropDragRef = useRef<{
    mode: CropDragMode;
    startPt: Point2D;
    origin: CropRect;
    snapshot: EditorSnapshot;
  } | null>(null);
  const straightenStartSnapRef = useRef<EditorSnapshot | null>(null);
  const activePointersRef = useRef<Map<number, {x: number; y: number}>>(new Map());
  const entityGestureRef = useRef<{
    entityId: string;
    mode: 'drag' | 'pinch' | 'handle';
    snapshot: EditorSnapshot;
    startCenterBase: Point2D;
    startPointerClient: {x: number; y: number};
    startScale: number;
    startRotation: number;
    startDist: number;
    startAngle: number;
    moved: boolean;
    wasAlreadySelected: boolean;
  } | null>(null);

  // Load EXIF-oriented source image
  useEffect(() => {
    let cancelled = false;
    let loaded: LoadedSource | null = null;
    setLoadError(false);
    void decodeImageWithExif(file, MAX_DECODE_DIM)
      .then((src) => {
        if (cancelled) {
          if (src.isBitmap && src.drawable instanceof ImageBitmap) src.drawable.close();
          return;
        }
        loaded = src;
        setSource(src);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
      if (loaded?.isBitmap && loaded.drawable instanceof ImageBitmap) {
        loaded.drawable.close();
      }
      if (paintLayerRef.current) {
        paintLayerRef.current.width = 0;
        paintLayerRef.current.height = 0;
      }
      if (photoPickCanvasRef.current) {
        photoPickCanvasRef.current.width = 0;
        photoPickCanvasRef.current.height = 0;
      }
    };
  }, [file]);

  // Preload sticker images into cache
  useEffect(() => {
    for (const ent of entities) {
      if (ent.kind !== 'text' && ent.imageUrl && !stickerImgCacheRef.current.has(ent.imageUrl)) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => setStickerCacheTick((t) => t + 1);
        img.src = ent.imageUrl;
        stickerImgCacheRef.current.set(ent.imageUrl, img);
      }
    }
  }, [entities]);

  // Request cancel with unsaved-changes confirmation
  const requestClose = useCallback(() => {
    if (textModalOpen) {
      setTextModalOpen(false);
      return;
    }
    if (stickerSheetOpen) {
      setStickerSheetOpen(false);
      return;
    }
    if (isDirty) {
      setConfirmDiscardOpen(true);
    } else {
      onCancel();
    }
  }, [isDirty, onCancel, stickerSheetOpen, textModalOpen]);

  // Hardware back / Escape handling
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDiscardOpen) setConfirmDiscardOpen(false);
        else requestClose();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !textModalOpen) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    const removeBack = pushBackHandler(() => {
      if (confirmDiscardOpen) {
        setConfirmDiscardOpen(false);
        return true;
      }
      requestClose();
      return true;
    });
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      removeBack();
    };
  }, [confirmDiscardOpen, handleRedo, handleUndo, requestClose, textModalOpen]);

  // Compute preview canvas dimensions (capped for 60–120 FPS interactive editing)
  const previewMetrics = useMemo(() => {
    if (!source) return null;
    const scale = Math.min(1, PREVIEW_MAX_DIM / Math.max(source.width, source.height));
    const workW = Math.max(1, Math.round(source.width * scale));
    const workH = Math.max(1, Math.round(source.height * scale));
    const {baseW, baseH} = getRotatedBaseSize(workW, workH, transform.rotation);
    const isCropMode = activeTool === 'crop';
    const cropX = Math.max(0, Math.min(baseW - 1, Math.round(transform.crop.x * baseW)));
    const cropY = Math.max(0, Math.min(baseH - 1, Math.round(transform.crop.y * baseH)));
    const canvasW = isCropMode
      ? baseW
      : Math.max(16, Math.min(baseW - cropX, Math.round(transform.crop.w * baseW)));
    const canvasH = isCropMode
      ? baseH
      : Math.max(16, Math.min(baseH - cropY, Math.round(transform.crop.h * baseH)));
    return {workW, workH, baseW, baseH, canvasW, canvasH, isCropMode};
  }, [source, transform.rotation, transform.crop, activeTool]);

  // Rebuild offscreen paint layer whenever strokes or preview dimensions change
  useEffect(() => {
    if (!previewMetrics) return;
    if (!paintLayerRef.current) {
      paintLayerRef.current = document.createElement('canvas');
    }
    const layer = paintLayerRef.current;
    if (layer.width !== previewMetrics.workW || layer.height !== previewMetrics.workH) {
      layer.width = previewMetrics.workW;
      layer.height = previewMetrics.workH;
    }
    const lCtx = layer.getContext('2d');
    if (!lCtx) return;
    lCtx.clearRect(0, 0, previewMetrics.workW, previewMetrics.workH);
    for (const s of strokes) {
      drawStrokeToLayer(lCtx, s, previewMetrics.workW, previewMetrics.workH);
    }
  }, [strokes, previewMetrics]);

  // Keep a helper canvas containing only the transformed photo for eyedropper sampling
  const ensurePhotoSampleCanvas = useCallback(() => {
    if (!source || !previewMetrics) return null;
    if (!photoPickCanvasRef.current) {
      photoPickCanvasRef.current = document.createElement('canvas');
    }
    const c = photoPickCanvasRef.current;
    c.width = previewMetrics.canvasW;
    c.height = previewMetrics.canvasH;
    const ctx = c.getContext('2d', {willReadFrequently: true});
    if (!ctx) return null;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.save();
    if (!previewMetrics.isCropMode) {
      ctx.translate(
        -transform.crop.x * previewMetrics.baseW,
        -transform.crop.y * previewMetrics.baseH
      );
    }
    applyPhotoTransformToCtx(ctx, previewMetrics.workW, previewMetrics.workH, transform);
    ctx.drawImage(source.drawable, 0, 0, previewMetrics.workW, previewMetrics.workH);
    ctx.restore();
    return c;
  }, [source, previewMetrics, transform]);

  // Core scene renderer (reused for live preview & final export)
  const renderScene = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      drawSource: ImageBitmap | HTMLImageElement,
      paintLayer: HTMLCanvasElement | null,
      workW: number,
      workH: number,
      tr: TransformState,
      entityList: EditorEntity[],
      includeCropOverlay: boolean,
      highlightEntityId: string | null,
      showSnapX: boolean,
      showSnapY: boolean
    ) => {
      const {baseW, baseH} = getRotatedBaseSize(workW, workH, tr.rotation);
      const cropX = includeCropOverlay
        ? 0
        : Math.max(0, Math.min(baseW - 1, Math.round(tr.crop.x * baseW)));
      const cropY = includeCropOverlay
        ? 0
        : Math.max(0, Math.min(baseH - 1, Math.round(tr.crop.y * baseH)));
      const outW = includeCropOverlay
        ? baseW
        : Math.max(16, Math.min(baseW - cropX, Math.round(tr.crop.w * baseW)));
      const outH = includeCropOverlay
        ? baseH
        : Math.max(16, Math.min(baseH - cropY, Math.round(tr.crop.h * baseH)));
      const offsetX = includeCropOverlay ? 0 : -cropX;
      const offsetY = includeCropOverlay ? 0 : -cropY;
      const minSide = Math.min(baseW, baseH);

      ctx.clearRect(0, 0, outW, outH);
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, outW, outH);

      // 1. Base photo with unified transform
      ctx.save();
      ctx.translate(offsetX, offsetY);
      applyPhotoTransformToCtx(ctx, workW, workH, tr);
      ctx.drawImage(drawSource, 0, 0, workW, workH);
      // 2. Rasterized brush/eraser layer inside the exact same transform
      if (paintLayer) {
        ctx.drawImage(paintLayer, 0, 0, workW, workH);
      }
      ctx.restore();

      // 3. Text & Sticker entities in Z-order
      let activeBox: {cx: number; cy: number; w: number; h: number; angle: number} | null = null;
      for (const ent of entityList) {
        const bp = worldNormToBasePoint(ent.x, ent.y, workW, workH, tr);
        const cx = bp.x + offsetX;
        const cy = bp.y + offsetY;
        let dims = {width: 0, height: 0};
        if (ent.kind === 'text') {
          dims = drawTextEntityToCtx(ctx, ent, cx, cy, minSide);
        } else {
          dims = drawStickerEntityToCtx(
            ctx,
            ent,
            cx,
            cy,
            minSide,
            stickerImgCacheRef.current
          );
        }
        if (highlightEntityId && ent.id === highlightEntityId) {
          activeBox = {cx, cy, w: dims.width, h: dims.height, angle: ent.rotation};
        }
      }

      // 4. Magnetic center snap guides (live editing only)
      if (showSnapX || showSnapY) {
        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
        ctx.lineWidth = Math.max(2, outW / 320);
        ctx.setLineDash([Math.max(8, outW / 90), Math.max(6, outW / 120)]);
        if (showSnapX) {
          ctx.beginPath();
          ctx.moveTo(outW / 2, 0);
          ctx.lineTo(outW / 2, outH);
          ctx.stroke();
        }
        if (showSnapY) {
          ctx.beginPath();
          ctx.moveTo(0, outH / 2);
          ctx.lineTo(outW, outH / 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 5. Selection frame around active entity (live only)
      if (activeBox && !includeCropOverlay) {
        const pad = Math.max(6, Math.min(outW, outH) * 0.012);
        const bw = activeBox.w + pad * 2;
        const bh = activeBox.h + pad * 2;
        ctx.save();
        ctx.translate(activeBox.cx, activeBox.cy);
        ctx.rotate((activeBox.angle * Math.PI) / 180);
        ctx.strokeStyle = 'rgba(255,255,255,0.92)';
        ctx.lineWidth = Math.max(2, Math.min(outW, outH) / 280);
        ctx.setLineDash([8, 6]);
        ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);
        ctx.setLineDash([]);
        // Corner scale/rotate handle on bottom-right
        const r = Math.max(10, Math.min(outW, outH) * 0.022);
        ctx.fillStyle = '#38BDF8';
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(2, r * 0.2);
        ctx.beginPath();
        ctx.arc(bw / 2, bh / 2, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // 6. Crop dim mask, 3x3 grid, edge bars & corner handles
      if (includeCropOverlay) {
        const cx = tr.crop.x * baseW;
        const cy = tr.crop.y * baseH;
        const cw = tr.crop.w * baseW;
        const ch = tr.crop.h * baseH;

        ctx.fillStyle = 'rgba(0,0,0,0.62)';
        ctx.fillRect(0, 0, baseW, cy);
        ctx.fillRect(0, cy + ch, baseW, baseH - (cy + ch));
        ctx.fillRect(0, cy, cx, ch);
        ctx.fillRect(cx + cw, cy, baseW - (cx + cw), ch);

        // Rule of thirds 3x3 grid
        ctx.strokeStyle = 'rgba(255,255,255,0.42)';
        ctx.lineWidth = Math.max(1, baseW / 600);
        for (let i = 1; i <= 2; i++) {
          ctx.beginPath();
          ctx.moveTo(cx + (cw * i) / 3, cy);
          ctx.lineTo(cx + (cw * i) / 3, cy + ch);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(cx, cy + (ch * i) / 3);
          ctx.lineTo(cx + cw, cy + (ch * i) / 3);
          ctx.stroke();
        }

        // Crisp white border
        ctx.strokeStyle = 'rgba(255,255,255,0.95)';
        ctx.lineWidth = Math.max(2, baseW / 320);
        ctx.strokeRect(cx, cy, cw, ch);

        // Thick corner brackets & side handles
        const handleLen = Math.max(20, Math.min(cw, ch) * 0.14);
        const handleThick = Math.max(5, baseW / 140);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = handleThick;
        ctx.lineCap = 'square';

        const drawCorner = (x: number, y: number, dx: number, dy: number) => {
          ctx.beginPath();
          ctx.moveTo(x + dx * handleLen, y);
          ctx.lineTo(x, y);
          ctx.lineTo(x, y + dy * handleLen);
          ctx.stroke();
        };
        drawCorner(cx, cy, 1, 1);
        drawCorner(cx + cw, cy, -1, 1);
        drawCorner(cx, cy + ch, 1, -1);
        drawCorner(cx + cw, cy + ch, -1, -1);

        // Side mid bars
        const midLen = Math.max(16, Math.min(cw, ch) * 0.11);
        ctx.beginPath();
        ctx.moveTo(cx + cw / 2 - midLen / 2, cy);
        ctx.lineTo(cx + cw / 2 + midLen / 2, cy);
        ctx.moveTo(cx + cw / 2 - midLen / 2, cy + ch);
        ctx.lineTo(cx + cw / 2 + midLen / 2, cy + ch);
        ctx.moveTo(cx, cy + ch / 2 - midLen / 2);
        ctx.lineTo(cx, cy + ch / 2 + midLen / 2);
        ctx.moveTo(cx + cw, cy + ch / 2 - midLen / 2);
        ctx.lineTo(cx + cw, cy + ch / 2 + midLen / 2);
        ctx.stroke();
      }
      return activeBox;
    },
    []
  );

  // Redraw preview canvas reactively
  useEffect(() => {
    if (!source || !previewMetrics || !canvasRef.current) return;
    const canvas = canvasRef.current;
    if (canvas.width !== previewMetrics.canvasW || canvas.height !== previewMetrics.canvasH) {
      canvas.width = previewMetrics.canvasW;
      canvas.height = previewMetrics.canvasH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const showSelection =
      activeTool !== 'crop' && activeTool !== 'draw' ? selectedEntityId : null;

    const activeBox = renderScene(
      ctx,
      source.drawable,
      paintLayerRef.current,
      previewMetrics.workW,
      previewMetrics.workH,
      transform,
      entities,
      previewMetrics.isCropMode,
      showSelection,
      snapGuideX,
      snapGuideY
    );

    // Update floating popup bar position for selected entity
    if (activeBox && stageRef.current) {
      const cRect = canvas.getBoundingClientRect();
      const sRect = stageRef.current.getBoundingClientRect();
      if (cRect.width > 0 && cRect.height > 0) {
        const sx = cRect.width / previewMetrics.canvasW;
        const sy = cRect.height / previewMetrics.canvasH;
        const nextRect = {
          cx: cRect.left - sRect.left + activeBox.cx * sx,
          cy: cRect.top - sRect.top + activeBox.cy * sy,
          w: activeBox.w * sx,
          h: activeBox.h * sy,
          angle: activeBox.angle,
          stageLeft: sRect.left,
          stageTop: sRect.top,
        };
        setSelectedEntityScreenRect((prev) => {
          if (
            prev &&
            Math.abs(prev.cx - nextRect.cx) < 0.5 &&
            Math.abs(prev.cy - nextRect.cy) < 0.5 &&
            Math.abs(prev.w - nextRect.w) < 0.5 &&
            Math.abs(prev.h - nextRect.h) < 0.5 &&
            Math.abs(prev.angle - nextRect.angle) < 0.5
          ) {
            return prev;
          }
          return nextRect;
        });
      }
    } else {
      setSelectedEntityScreenRect((prev) => (prev === null ? null : null));
    }
  }, [
    source,
    previewMetrics,
    transform,
    strokes,
    entities,
    activeTool,
    selectedEntityId,
    snapGuideX,
    snapGuideY,
    stickerCacheTick,
    viewZoom,
    viewPan,
    renderScene,
  ]);

  // Helper to convert pointer client coords to base canvas & world coords
  const pointerToCoords = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas || !previewMetrics) return null;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const cx = ((clientX - rect.left) / rect.width) * previewMetrics.canvasW;
      const cy = ((clientY - rect.top) / rect.height) * previewMetrics.canvasH;
      const bx = previewMetrics.isCropMode
        ? cx
        : transformRef.current.crop.x * previewMetrics.baseW + cx;
      const by = previewMetrics.isCropMode
        ? cy
        : transformRef.current.crop.y * previewMetrics.baseH + cy;
      const normCrop = {
        x: Math.max(0, Math.min(1, cx / previewMetrics.canvasW)),
        y: Math.max(0, Math.min(1, cy / previewMetrics.canvasH)),
      };
      const world = basePointToWorldNorm(
        bx,
        by,
        previewMetrics.workW,
        previewMetrics.workH,
        transformRef.current
      );
      return {cx, cy, bx, by, normCrop, world, rect};
    },
    [previewMetrics]
  );

  // Sample pixel color for Eyedropper
  const sampleColorAtClient = useCallback(
    (clientX: number, clientY: number) => {
      const info = pointerToCoords(clientX, clientY);
      const pickCanvas = photoPickCanvasRef.current;
      if (!info || !pickCanvas || !previewMetrics) return null;
      const px = Math.max(0, Math.min(pickCanvas.width - 1, Math.round(info.cx)));
      const py = Math.max(0, Math.min(pickCanvas.height - 1, Math.round(info.cy)));
      const pCtx = pickCanvas.getContext('2d', {willReadFrequently: true});
      if (!pCtx) return null;
      const data = pCtx.getImageData(px, py, 1, 1).data;
      const hex = rgbToHex(data[0], data[1], data[2]);
      return {hex, localX: clientX - (stageRef.current?.getBoundingClientRect().left ?? 0), localY: clientY - (stageRef.current?.getBoundingClientRect().top ?? 0)};
    },
    [pointerToCoords, previewMetrics]
  );

  // Detect crop frame drag handle
  const detectCropDragMode = useCallback((pt: Point2D): CropDragMode => {
    const r = transformRef.current.crop;
    const cornerHit = 0.085;
    const edgeHit = 0.055;
    if (Math.hypot(pt.x - r.x, pt.y - r.y) < cornerHit) return 'nw';
    if (Math.hypot(pt.x - (r.x + r.w), pt.y - r.y) < cornerHit) return 'ne';
    if (Math.hypot(pt.x - r.x, pt.y - (r.y + r.h)) < cornerHit) return 'sw';
    if (Math.hypot(pt.x - (r.x + r.w), pt.y - (r.y + r.h)) < cornerHit) return 'se';
    if (Math.abs(pt.y - r.y) < edgeHit && pt.x > r.x && pt.x < r.x + r.w) return 'n';
    if (Math.abs(pt.y - (r.y + r.h)) < edgeHit && pt.x > r.x && pt.x < r.x + r.w) return 's';
    if (Math.abs(pt.x - r.x) < edgeHit && pt.y > r.y && pt.y < r.y + r.h) return 'w';
    if (Math.abs(pt.x - (r.x + r.w)) < edgeHit && pt.y > r.y && pt.y < r.y + r.h) return 'e';
    if (pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h) return 'move';
    return null;
  }, []);

  // Hit-test entities in reverse Z-order (returns entity + whether the bottom-right handle was hit)
  const hitTestEntity = useCallback(
    (bx: number, by: number): {entity: EditorEntity; hitHandle: boolean} | null => {
      if (!previewMetrics || !canvasRef.current) return null;
      const ctx = canvasRef.current.getContext('2d');
      if (!ctx) return null;
      const minSide = Math.min(previewMetrics.baseW, previewMetrics.baseH);
      const pad = Math.max(10, minSide * 0.022);

      for (let i = entitiesRef.current.length - 1; i >= 0; i--) {
        const ent = entitiesRef.current[i];
        const bp = worldNormToBasePoint(
          ent.x,
          ent.y,
          previewMetrics.workW,
          previewMetrics.workH,
          transformRef.current
        );
        const dims =
          ent.kind === 'text'
            ? getTextEntityMetrics(ctx, ent, minSide)
            : getStickerEntitySize(ent, minSide);
        const rad = (-ent.rotation * Math.PI) / 180;
        const dx = bx - bp.x;
        const dy = by - bp.y;
        const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
        const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
        const hw = dims.width / 2 + pad;
        const hh = dims.height / 2 + pad;
        if (
          ent.id === selectedEntityIdRef.current &&
          Math.hypot(lx - hw, ly - hh) < Math.max(24, minSide * 0.055)
        ) {
          return {entity: ent, hitHandle: true};
        }
        if (Math.abs(lx) <= hw && Math.abs(ly) <= hh) {
          return {entity: ent, hitHandle: false};
        }
      }
      return null;
    },
    [previewMetrics]
  );

  // Open inline text editor for adding or editing a text entity
  const openTextEditor = useCallback((existing?: TextEntity) => {
    if (existing) {
      setEditingTextId(existing.id);
      setDraftText(existing.text);
      setDraftColor(existing.color);
      setDraftBgStyle(existing.bgStyle);
      setDraftAlign(existing.align);
      setDraftFont(existing.font);
    } else {
      setEditingTextId(null);
      setDraftText('');
      setDraftColor('#FFFFFF');
      setDraftBgStyle('pill');
      setDraftAlign('center');
      setDraftFont('sans');
    }
    setTextModalOpen(true);
    window.setTimeout(() => textInputRef.current?.focus(), 40);
  }, []);

  const handleConfirmText = useCallback(() => {
    const trimmed = draftText.trim();
    if (!trimmed) {
      setTextModalOpen(false);
      return;
    }
    pushUndoSnapshot();
    if (editingTextId) {
      setEntities((prev) =>
        prev.map((ent) =>
          ent.id === editingTextId && ent.kind === 'text'
            ? {
                ...ent,
                text: trimmed,
                color: draftColor,
                bgStyle: draftBgStyle,
                align: draftAlign,
                font: draftFont,
              }
            : ent
        )
      );
      setSelectedEntityId(editingTextId);
    } else {
      // Spawn at exact center of the current crop frame
      let cx = 0.5;
      let cy = 0.5;
      if (previewMetrics) {
        const bpX = (transform.crop.x + transform.crop.w / 2) * previewMetrics.baseW;
        const bpY = (transform.crop.y + transform.crop.h / 2) * previewMetrics.baseH;
        const wPt = basePointToWorldNorm(
          bpX,
          bpY,
          previewMetrics.workW,
          previewMetrics.workH,
          transform
        );
        cx = wPt.x;
        cy = wPt.y;
      }
      const id = createEntityId('txt');
      const newEnt: TextEntity = {
        id,
        kind: 'text',
        text: trimmed,
        color: draftColor,
        bgStyle: draftBgStyle,
        align: draftAlign,
        font: draftFont,
        x: cx,
        y: cy,
        scale: 1,
        rotation: 0,
        flipX: false,
      };
      setEntities((prev) => [...prev, newEnt]);
      setSelectedEntityId(id);
      setActiveTool('text');
    }
    hapticImpactLight();
    setTextModalOpen(false);
  }, [
    draftAlign,
    draftBgStyle,
    draftColor,
    draftFont,
    draftText,
    editingTextId,
    previewMetrics,
    pushUndoSnapshot,
    transform,
  ]);

  const handleAddSticker = useCallback(
    (payload: {
      imageUrl: string;
      aspectRatio: number;
      emoji?: string;
      kind: 'sticker' | 'emoji';
    }) => {
      pushUndoSnapshot();
      let cx = 0.5;
      let cy = 0.5;
      if (previewMetrics) {
        const bpX = (transform.crop.x + transform.crop.w / 2) * previewMetrics.baseW;
        const bpY = (transform.crop.y + transform.crop.h / 2) * previewMetrics.baseH;
        const wPt = basePointToWorldNorm(
          bpX,
          bpY,
          previewMetrics.workW,
          previewMetrics.workH,
          transform
        );
        cx = wPt.x;
        cy = wPt.y;
      }
      const id = createEntityId(payload.kind);
      const ent: StickerEntity = {
        id,
        kind: payload.kind,
        imageUrl: payload.imageUrl || undefined,
        emoji: payload.emoji,
        aspectRatio: payload.aspectRatio || 1,
        x: cx,
        y: cy,
        scale: 1,
        rotation: 0,
        flipX: false,
      };
      setEntities((prev) => [...prev, ent]);
      setSelectedEntityId(id);
      setActiveTool('sticker');
      hapticImpactLight();
    },
    [previewMetrics, pushUndoSnapshot, transform]
  );

  // Selected entity popup actions
  const handleDuplicateSelected = useCallback(() => {
    const id = selectedEntityIdRef.current;
    if (!id) return;
    const orig = entitiesRef.current.find((e) => e.id === id);
    if (!orig) return;
    pushUndoSnapshot();
    const copyId = createEntityId(orig.kind);
    const copy: EditorEntity = {
      ...orig,
      id: copyId,
      x: Math.min(0.95, orig.x + 0.05),
      y: Math.min(0.95, orig.y + 0.05),
    };
    setEntities((prev) => [...prev, copy]);
    setSelectedEntityId(copyId);
    hapticSelection();
  }, [pushUndoSnapshot]);

  const handleMirrorSelected = useCallback(() => {
    const id = selectedEntityIdRef.current;
    if (!id) return;
    pushUndoSnapshot();
    setEntities((prev) =>
      prev.map((e) => (e.id === id ? {...e, flipX: !e.flipX} : e))
    );
    hapticSelection();
  }, [pushUndoSnapshot]);

  const handleDeleteSelected = useCallback(() => {
    const id = selectedEntityIdRef.current;
    if (!id) return;
    pushUndoSnapshot();
    setEntities((prev) => prev.filter((e) => e.id !== id));
    setSelectedEntityId(null);
    hapticImpactLight();
  }, [pushUndoSnapshot]);

  // Pointer event handlers on main canvas
  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!source || textModalOpen) return;
    if (e.ctrlKey || Math.abs(e.deltaY) > 0) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 0.87;
      setZoomClamped(viewZoomRef.current * factor);
    }
  };

  const startViewportPinch = () => {
    const pts = Array.from(activePointersRef.current.values());
    if (pts.length < 2) return;
    const dist = Math.max(12, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
    const mid = {x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2};
    viewPinchRef.current = {
      startDist: dist,
      startZoom: viewZoomRef.current,
      startMid: mid,
      startPan: {...viewPanRef.current},
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!previewMetrics) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unsupported
    }
    activePointersRef.current.set(e.pointerId, {x: e.clientX, y: e.clientY});

    // Two-finger gesture handling:
    // - On an already-selected entity in text/sticker mode -> pinch-zoom & rotate entity
    // - Otherwise (draw, crop, or unselected) -> smooth canvas zoom & pan!
    if (activePointersRef.current.size === 2) {
      // Cancel accidental single-finger stroke dot when starting a pinch zoom
      if (activeStrokeRef.current) {
        const dropId = activeStrokeRef.current.id;
        activeStrokeRef.current = null;
        setStrokes((prev) => prev.filter((s) => s.id !== dropId));
      }
      cropDragRef.current = null;
      panDragRef.current = null;
      if (eyedropperLoupe) setEyedropperLoupe(null);

      const canPinchEntity =
        (activeTool === 'text' || activeTool === 'sticker') &&
        Boolean(selectedEntityIdRef.current);
      if (canPinchEntity) {
        const pts = Array.from(activePointersRef.current.values());
        const ent = entitiesRef.current.find((x) => x.id === selectedEntityIdRef.current);
        if (ent) {
          const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
          const angle = (Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * 180) / Math.PI;
          entityGestureRef.current = {
            entityId: ent.id,
            mode: 'pinch',
            snapshot: cloneSnapshot({
              transform: transformRef.current,
              strokes: strokesRef.current,
              entities: entitiesRef.current,
            }),
            startCenterBase: worldNormToBasePoint(
              ent.x,
              ent.y,
              previewMetrics.workW,
              previewMetrics.workH,
              transformRef.current
            ),
            startPointerClient: {x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2},
            startScale: ent.scale,
            startRotation: ent.rotation,
            startDist: dist,
            startAngle: angle,
            moved: true,
            wasAlreadySelected: true,
          };
          setDraggingEntityActive(false);
          return;
        }
      }
      startViewportPinch();
      return;
    }

    // Explicit pan mode when zoomed in
    if (panModeRef.current && viewZoomRef.current > 1.01) {
      panDragRef.current = {
        startClient: {x: e.clientX, y: e.clientY},
        startPan: {...viewPanRef.current},
      };
      return;
    }

    // Eyedropper mode
    if (eyedropperActive && activeTool === 'draw') {
      ensurePhotoSampleCanvas();
      const sampled = sampleColorAtClient(e.clientX, e.clientY);
      if (sampled) {
        setEyedropperLoupe({x: sampled.localX, y: sampled.localY, color: sampled.hex});
        setBrushColor(sampled.hex);
      }
      return;
    }

    const coords = pointerToCoords(e.clientX, e.clientY);
    if (!coords) return;

    if (activeTool === 'crop') {
      const mode = detectCropDragMode(coords.normCrop);
      if (mode) {
        cropDragRef.current = {
          mode,
          startPt: coords.normCrop,
          origin: {...transformRef.current.crop},
          snapshot: cloneSnapshot({
            transform: transformRef.current,
            strokes: strokesRef.current,
            entities: entitiesRef.current,
          }),
        };
      }
      return;
    }

    if (activeTool === 'draw') {
      const stroke: PaintStroke = {
        id: createEntityId('st'),
        kind: brushKind,
        color: brushColor,
        width: brushWidth,
        opacity: brushKind === 'eraser' ? 1 : brushOpacity,
        points: [coords.world],
      };
      activeStrokeRef.current = stroke;
      setStrokes((prev) => [...prev, stroke]);
      return;
    }

    // Text / Sticker unselected tap: double-tap toggles zoom; single drag pans when zoomed
    const hit = hitTestEntity(coords.bx, coords.by);
    if (hit) {
      const wasAlreadySelected = selectedEntityIdRef.current === hit.entity.id;
      const snapshot = cloneSnapshot({
        transform: transformRef.current,
        strokes: strokesRef.current,
        entities: entitiesRef.current,
      });
      // Bring tapped entity to front (top Z-order)
      setEntities((prev) => {
        const idx = prev.findIndex((x) => x.id === hit.entity.id);
        if (idx === prev.length - 1 || idx < 0) return prev;
        const copy = [...prev];
        const [item] = copy.splice(idx, 1);
        copy.push(item);
        return copy;
      });
      setSelectedEntityId(hit.entity.id);
      const startCenterBase = worldNormToBasePoint(
        hit.entity.x,
        hit.entity.y,
        previewMetrics.workW,
        previewMetrics.workH,
        transformRef.current
      );
      const startDist = Math.max(
        12,
        Math.hypot(coords.bx - startCenterBase.x, coords.by - startCenterBase.y)
      );
      const startAngle =
        (Math.atan2(coords.by - startCenterBase.y, coords.bx - startCenterBase.x) * 180) /
        Math.PI;

      entityGestureRef.current = {
        entityId: hit.entity.id,
        mode: hit.hitHandle ? 'handle' : 'drag',
        snapshot,
        startCenterBase,
        startPointerClient: {x: e.clientX, y: e.clientY},
        startScale: hit.entity.scale,
        startRotation: hit.entity.rotation,
        startDist,
        startAngle,
        moved: false,
        wasAlreadySelected,
      };
      if (!hit.hitHandle) {
        setDraggingEntityActive(true);
      }
      hapticSelection();
    } else {
      const now = Date.now();
      if (
        lastTapRef.current &&
        now - lastTapRef.current.time < 280 &&
        Math.hypot(e.clientX - lastTapRef.current.x, e.clientY - lastTapRef.current.y) < 32
      ) {
        lastTapRef.current = null;
        hapticSelection();
        setZoomClamped(viewZoomRef.current > 1.2 ? 1 : 2.2);
      } else {
        lastTapRef.current = {time: now, x: e.clientX, y: e.clientY};
      }
      setSelectedEntityId(null);
      entityGestureRef.current = null;
      if (viewZoomRef.current > 1.01) {
        panDragRef.current = {
          startClient: {x: e.clientX, y: e.clientY},
          startPan: {...viewPanRef.current},
        };
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, {x: e.clientX, y: e.clientY});
    }
    if (!previewMetrics) return;

    // Two-finger canvas zoom & pan
    if (viewPinchRef.current && activePointersRef.current.size >= 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.max(12, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      const mid = {x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2};
      const nextZoom = Math.max(
        1,
        Math.min(5, viewPinchRef.current.startZoom * (dist / viewPinchRef.current.startDist))
      );
      const nextPan = clampPan(
        viewPinchRef.current.startPan.x + (mid.x - viewPinchRef.current.startMid.x),
        viewPinchRef.current.startPan.y + (mid.y - viewPinchRef.current.startMid.y),
        nextZoom
      );
      setViewZoom(nextZoom);
      setViewPan(nextPan);
      return;
    }

    // One-finger pan mode (when zoomed in)
    if (panDragRef.current) {
      const nextPan = clampPan(
        panDragRef.current.startPan.x + (e.clientX - panDragRef.current.startClient.x),
        panDragRef.current.startPan.y + (e.clientY - panDragRef.current.startClient.y),
        viewZoomRef.current
      );
      setViewPan(nextPan);
      return;
    }

    if (eyedropperActive && eyedropperLoupe) {
      const sampled = sampleColorAtClient(e.clientX, e.clientY);
      if (sampled) {
        setEyedropperLoupe({x: sampled.localX, y: sampled.localY, color: sampled.hex});
        setBrushColor(sampled.hex);
      }
      return;
    }

    const coords = pointerToCoords(e.clientX, e.clientY);
    if (!coords) return;

    // Crop dragging (corners, edges, move)
    if (activeTool === 'crop' && cropDragRef.current) {
      const {mode, startPt, origin} = cropDragRef.current;
      if (!mode) return;
      const dx = coords.normCrop.x - startPt.x;
      const dy = coords.normCrop.y - startPt.y;
      let {x, y, w, h} = origin;

      const preset = ASPECT_PRESETS.find((p) => p.id === transformRef.current.aspectId);
      const lockedRatio =
        preset && preset.ratio && preset.ratio > 0
          ? preset.ratio
          : preset?.id === 'original'
            ? previewMetrics.baseW / previewMetrics.baseH
            : null;
      const baseRatio = previewMetrics.baseW / previewMetrics.baseH;
      const normRatio = lockedRatio ? lockedRatio / baseRatio : null;

      if (mode === 'move') {
        x = Math.max(0, Math.min(1 - w, origin.x + dx));
        y = Math.max(0, Math.min(1 - h, origin.y + dy));
      } else {
        let left = origin.x;
        let top = origin.y;
        let right = origin.x + origin.w;
        let bottom = origin.y + origin.h;

        if (mode.includes('w')) left = Math.max(0, Math.min(right - MIN_CROP_SIZE, origin.x + dx));
        if (mode.includes('e')) right = Math.min(1, Math.max(left + MIN_CROP_SIZE, origin.x + origin.w + dx));
        if (mode.includes('n')) top = Math.max(0, Math.min(bottom - MIN_CROP_SIZE, origin.y + dy));
        if (mode.includes('s')) bottom = Math.min(1, Math.max(top + MIN_CROP_SIZE, origin.y + origin.h + dy));

        w = right - left;
        h = bottom - top;

        if (normRatio && mode.length === 2) {
          // Enforce locked aspect ratio anchored at the opposite corner without jumping
          const maxW = mode.includes('w') ? right : 1 - left;
          const maxH = mode.includes('n') ? bottom : 1 - top;
          let targetW = w;
          let targetH = targetW / normRatio;
          if (targetH > maxH) {
            targetH = maxH;
            targetW = targetH * normRatio;
          }
          if (targetW > maxW) {
            targetW = maxW;
            targetH = targetW / normRatio;
          }
          if (targetH < MIN_CROP_SIZE) {
            targetH = Math.min(maxH, MIN_CROP_SIZE);
            targetW = Math.min(maxW, targetH * normRatio);
          }
          if (targetW < MIN_CROP_SIZE) {
            targetW = Math.min(maxW, MIN_CROP_SIZE);
            targetH = Math.min(maxH, targetW / normRatio);
          }
          w = targetW;
          h = targetH;
          left = mode.includes('w') ? right - w : left;
          top = mode.includes('n') ? bottom - h : top;
        }
        x = Math.max(0, Math.min(1 - w, left));
        y = Math.max(0, Math.min(1 - h, top));
      }

      setTransform((prev) => ({...prev, crop: {x, y, w, h}}));
      return;
    }

    // Brush drawing
    if (activeTool === 'draw' && activeStrokeRef.current) {
      const s = activeStrokeRef.current;
      const last = s.points[s.points.length - 1];
      if (!last || Math.hypot(coords.world.x - last.x, coords.world.y - last.y) > 0.002) {
        s.points.push(coords.world);
        const snapshot = {...s, points: [...s.points]};
        setStrokes((prev) => [...prev.slice(0, -1), snapshot]);
      }
      return;
    }

    // Entity gestures
    const g = entityGestureRef.current;
    if (!g) return;

    if (g.mode === 'pinch' && activePointersRef.current.size >= 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      const angle = (Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * 180) / Math.PI;
      const nextScale = Math.max(0.28, Math.min(4.2, g.startScale * (dist / g.startDist)));
      const rawRot = g.startRotation + (angle - g.startAngle);
      const snapped = snapAngleDeg(rawRot);
      if (snapped.snapped && !lastSnapStateRef.current.angle) {
        hapticSelection();
      }
      lastSnapStateRef.current.angle = snapped.snapped;
      setEntities((prev) =>
        prev.map((ent) =>
          ent.id === g.entityId ? {...ent, scale: nextScale, rotation: snapped.angle} : ent
        )
      );
      return;
    }

    if (g.mode === 'handle') {
      const dist = Math.max(
        12,
        Math.hypot(coords.bx - g.startCenterBase.x, coords.by - g.startCenterBase.y)
      );
      const angle =
        (Math.atan2(coords.by - g.startCenterBase.y, coords.bx - g.startCenterBase.x) * 180) /
        Math.PI;
      const nextScale = Math.max(0.28, Math.min(4.2, g.startScale * (dist / g.startDist)));
      const rawRot = g.startRotation + (angle - g.startAngle);
      const snapped = snapAngleDeg(rawRot);
      if (snapped.snapped && !lastSnapStateRef.current.angle) {
        hapticSelection();
      }
      lastSnapStateRef.current.angle = snapped.snapped;
      g.moved = true;
      setEntities((prev) =>
        prev.map((ent) =>
          ent.id === g.entityId ? {...ent, scale: nextScale, rotation: snapped.angle} : ent
        )
      );
      return;
    }

    if (g.mode === 'drag') {
      const dxScreen = e.clientX - g.startPointerClient.x;
      const dyScreen = e.clientY - g.startPointerClient.y;
      if (!g.moved && Math.hypot(dxScreen, dyScreen) < 6) return;
      g.moved = true;

      const scaleX = previewMetrics.canvasW / coords.rect.width;
      const scaleY = previewMetrics.canvasH / coords.rect.height;
      let nextBx = g.startCenterBase.x + dxScreen * scaleX;
      let nextBy = g.startCenterBase.y + dyScreen * scaleY;

      // Magnetic center snap inside active crop frame
      const cropCenterX =
        (transformRef.current.crop.x + transformRef.current.crop.w / 2) * previewMetrics.baseW;
      const cropCenterY =
        (transformRef.current.crop.y + transformRef.current.crop.h / 2) * previewMetrics.baseH;
      const snapTolX = previewMetrics.canvasW * 0.025;
      const snapTolY = previewMetrics.canvasH * 0.025;
      const snappedX = Math.abs(nextBx - cropCenterX) < snapTolX;
      const snappedY = Math.abs(nextBy - cropCenterY) < snapTolY;
      if (snappedX) nextBx = cropCenterX;
      if (snappedY) nextBy = cropCenterY;
      if (
        (snappedX && !lastSnapStateRef.current.x) ||
        (snappedY && !lastSnapStateRef.current.y)
      ) {
        hapticSelection();
      }
      lastSnapStateRef.current.x = snappedX;
      lastSnapStateRef.current.y = snappedY;
      setSnapGuideX(snappedX);
      setSnapGuideY(snappedY);

      const nextWorld = basePointToWorldNorm(
        nextBx,
        nextBy,
        previewMetrics.workW,
        previewMetrics.workH,
        transformRef.current
      );
      setEntities((prev) =>
        prev.map((ent) =>
          ent.id === g.entityId ? {...ent, x: nextWorld.x, y: nextWorld.y} : ent
        )
      );

      // Trash bin hit check
      const tEl = trashRef.current;
      if (tEl) {
        const tr = tEl.getBoundingClientRect();
        const inside =
          e.clientX >= tr.left - 18 &&
          e.clientX <= tr.right + 18 &&
          e.clientY >= tr.top - 18 &&
          e.clientY <= tr.bottom + 18;
        overTrashRef.current = inside;
        setOverTrash((prev) => {
          if (inside && !prev) hapticSelection();
          return inside;
        });
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.delete(e.pointerId);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    if (viewPinchRef.current && activePointersRef.current.size < 2) {
      viewPinchRef.current = null;
      if (viewZoomRef.current <= 1.03) {
        resetViewportZoom();
      }
      return;
    }

    if (panDragRef.current) {
      panDragRef.current = null;
      return;
    }

    if (eyedropperActive) {
      if (eyedropperLoupe) {
        setEyedropperLoupe(null);
        setEyedropperActive(false);
        hapticImpactLight();
      }
      return;
    }

    if (cropDragRef.current) {
      const origin = cropDragRef.current.origin;
      const cur = transformRef.current.crop;
      const changed =
        Math.abs(origin.x - cur.x) > 0.002 ||
        Math.abs(origin.y - cur.y) > 0.002 ||
        Math.abs(origin.w - cur.w) > 0.002 ||
        Math.abs(origin.h - cur.h) > 0.002;
      if (changed) {
        pushUndoSnapshot(cropDragRef.current.snapshot);
      }
      cropDragRef.current = null;
      return;
    }

    if (activeStrokeRef.current) {
      const stroke = activeStrokeRef.current;
      // Undo snapshot before this stroke was added
      const prevStrokes = strokesRef.current.filter((s) => s.id !== stroke.id);
      pushUndoSnapshot({
        transform: transformRef.current,
        strokes: prevStrokes,
        entities: entitiesRef.current,
      });
      activeStrokeRef.current = null;
      return;
    }

    const g = entityGestureRef.current;
    if (g) {
      entityGestureRef.current = null;
      setDraggingEntityActive(false);
      setSnapGuideX(false);
      setSnapGuideY(false);
      lastSnapStateRef.current = {x: false, y: false, angle: false};

      const shouldDelete = overTrashRef.current;
      overTrashRef.current = false;
      setOverTrash(false);

      if (shouldDelete && g.mode === 'drag' && g.moved) {
        pushUndoSnapshot(g.snapshot);
        setEntities((prev) => prev.filter((ent) => ent.id !== g.entityId));
        setSelectedEntityId(null);
        hapticImpactLight();
        return;
      }

      if (g.moved) {
        pushUndoSnapshot(g.snapshot);
      } else if (g.wasAlreadySelected) {
        // Second tap on selected text re-opens editor
        const ent = entitiesRef.current.find((x) => x.id === g.entityId);
        if (ent && ent.kind === 'text') {
          openTextEditor(ent);
        }
      }
    }
  };

  // Apply aspect ratio preset
  const handleApplyAspect = (presetId: AspectPresetId) => {
    if (!source) return;
    hapticSelection();
    pushUndoSnapshot();
    const preset = ASPECT_PRESETS.find((p) => p.id === presetId);
    const {baseW, baseH} = getRotatedBaseSize(
      source.width,
      source.height,
      transform.rotation
    );
    const imgRatio = baseW / baseH;
    let ratio: number | null = preset?.ratio ?? null;
    if (presetId === 'original') ratio = imgRatio;

    if (!ratio) {
      setTransform((prev) => ({
        ...prev,
        aspectId: 'free',
        crop: {x: 0, y: 0, w: 1, h: 1},
      }));
      return;
    }
    let w = 1;
    let h = 1;
    if (ratio > imgRatio) {
      w = 1;
      h = imgRatio / ratio;
    } else {
      h = 1;
      w = ratio / imgRatio;
    }
    setTransform((prev) => ({
      ...prev,
      aspectId: presetId,
      crop: {x: (1 - w) / 2, y: (1 - h) / 2, w, h},
    }));
  };

  const handleRotate90 = () => {
    hapticSelection();
    pushUndoSnapshot();
    resetViewportZoom();
    setTransform((prev) => ({
      ...prev,
      rotation: (prev.rotation + 90) % 360,
      crop: {x: 0, y: 0, w: 1, h: 1},
    }));
  };

  const handleFlipHorizontal = () => {
    hapticSelection();
    pushUndoSnapshot();
    setTransform((prev) => ({...prev, flipX: !prev.flipX}));
  };

  const handleResetCrop = () => {
    hapticSelection();
    pushUndoSnapshot();
    resetViewportZoom();
    setTransform({...DEFAULT_TRANSFORM, crop: {...DEFAULT_TRANSFORM.crop}});
  };

  // High-resolution JPEG export pipeline
  const handleSave = async () => {
    if (!source || saving) return;
    setSaving(true);
    hapticImpactLight();
    try {
      // Ensure every sticker image is fully decoded before compositing JPEG
      const pendingImages = entities
        .filter((e): e is StickerEntity => e.kind !== 'text' && Boolean(e.imageUrl))
        .map((e) => {
          const url = e.imageUrl!;
          const existing = stickerImgCacheRef.current.get(url);
          if (existing && existing.complete && existing.naturalWidth > 0) {
            return Promise.resolve();
          }
          return new Promise<void>((resolve) => {
            const img = existing ?? new Image();
            img.crossOrigin = 'anonymous';
            const timer = window.setTimeout(resolve, 2500);
            img.onload = () => {
              window.clearTimeout(timer);
              resolve();
            };
            img.onerror = () => {
              window.clearTimeout(timer);
              resolve();
            };
            if (!existing) {
              stickerImgCacheRef.current.set(url, img);
              img.src = url;
            }
          });
        });
      if (pendingImages.length > 0) {
        await Promise.all(pendingImages);
      }

      const exportScale = Math.min(1, exportMaxDim / Math.max(source.width, source.height));
      const workW = Math.max(1, Math.round(source.width * exportScale));
      const workH = Math.max(1, Math.round(source.height * exportScale));

      // 1. Render full-res paint layer
      const paintCanvas = document.createElement('canvas');
      paintCanvas.width = workW;
      paintCanvas.height = workH;
      const pCtx = paintCanvas.getContext('2d');
      if (pCtx) {
        for (const s of strokes) {
          drawStrokeToLayer(pCtx, s, workW, workH);
        }
      }

      // 2. Render cropped + transformed output with all entities
      const {baseW, baseH} = getRotatedBaseSize(workW, workH, transform.rotation);
      const cropX = Math.max(0, Math.min(baseW - 1, Math.round(transform.crop.x * baseW)));
      const cropY = Math.max(0, Math.min(baseH - 1, Math.round(transform.crop.y * baseH)));
      const outW = Math.max(16, Math.min(baseW - cropX, Math.round(transform.crop.w * baseW)));
      const outH = Math.max(16, Math.min(baseH - cropY, Math.round(transform.crop.h * baseH)));
      const outCanvas = document.createElement('canvas');
      outCanvas.width = outW;
      outCanvas.height = outH;
      const outCtx = outCanvas.getContext('2d');
      if (!outCtx) {
        paintCanvas.width = 0;
        paintCanvas.height = 0;
        return;
      }

      renderScene(
        outCtx,
        source.drawable,
        paintCanvas,
        workW,
        workH,
        transform,
        entities,
        false,
        null,
        false,
        false
      );

      paintCanvas.width = 0;
      paintCanvas.height = 0;

      const blob = await new Promise<Blob | null>((resolve) =>
        outCanvas.toBlob(resolve, 'image/jpeg', 0.9)
      );
      outCanvas.width = 0;
      outCanvas.height = 0;

      if (blob) {
        const cleanName = file.name
          ? file.name.replace(/\.[^.]+$/, '') + '_edited.jpg'
          : `edited_${Date.now()}.jpg`;
        const editedFile = new File([blob], cleanName, {
          type: 'image/jpeg',
          lastModified: Date.now(),
        });
        onSave(editedFile);
      }
    } finally {
      setSaving(false);
    }
  };

  const selectedEntity = useMemo(
    () => entities.find((e) => e.id === selectedEntityId) ?? null,
    [entities, selectedEntityId]
  );

  // Brush circle preview size in pixels
  const brushPreviewDiameter = Math.max(6, Math.min(44, brushWidth * 1.45));

  const commitStraightenUndo = () => {
    if (
      straightenStartSnapRef.current &&
      straightenStartSnapRef.current.transform.straighten !==
        transformRef.current.straighten
    ) {
      pushUndoSnapshot(straightenStartSnapRef.current);
    }
    straightenStartSnapRef.current = null;
  };

  const stageW = stageRef.current?.clientWidth ?? 360;
  const stageH = stageRef.current?.clientHeight ?? 480;
  const popupTop = selectedEntityScreenRect
    ? selectedEntityScreenRect.cy - selectedEntityScreenRect.h / 2 - 48 < 8
      ? Math.min(stageH - 48, selectedEntityScreenRect.cy + selectedEntityScreenRect.h / 2 + 12)
      : selectedEntityScreenRect.cy - selectedEntityScreenRect.h / 2 - 44
    : 20;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Фоторедактор"
      className="fixed inset-0 z-[120] flex h-[100dvh] max-h-[100dvh] w-full flex-col overflow-hidden bg-[#050507] text-[#F5F5F7] select-none animate-backdrop-in"
    >
      {/* Top Bar */}
      <div className="flex shrink-0 items-center justify-between gap-1.5 border-b border-white/[0.1] bg-[#0a0e16]/92 px-2.5 py-2 backdrop-blur-md safe-pt safe-pl safe-pr">
        <button
          type="button"
          onClick={requestClose}
          className="dark-glass-btn tap-bounce inline-flex h-8.5 shrink-0 items-center gap-1 rounded-xl px-2 text-xs font-medium text-[#E5E7EB] cursor-pointer"
        >
          <X className="h-4 w-4" />
          <span className="hidden sm:inline">Отмена</span>
        </button>

        {/* Center Undo / Redo + Zoom + Quality */}
        <div className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            title="Отменить (Ctrl+Z)"
            aria-label="Отменить"
            className="dark-glass-btn tap-bounce flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-xl text-[#E5E7EB] disabled:opacity-35 cursor-pointer"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
            title="Повторить (Ctrl+Shift+Z)"
            aria-label="Повторить"
            className="dark-glass-btn tap-bounce flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-xl text-[#E5E7EB] disabled:opacity-35 cursor-pointer"
          >
            <Redo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              hapticSelection();
              setExportMaxDim((q) => (q === 2560 ? 1280 : 2560));
            }}
            title="Качество экспорта"
            className="dark-glass-btn tap-bounce h-8.5 shrink-0 rounded-xl px-2 font-mono-num text-[11px] font-semibold text-[#7DD3FC] cursor-pointer"
          >
            {exportMaxDim === 2560 ? 'HD' : 'SD'}
          </button>
          <button
            type="button"
            onClick={() => {
              hapticSelection();
              if (viewZoom > 1.05) resetViewportZoom();
              else setZoomClamped(2);
            }}
            title={viewZoom > 1.05 ? 'Сбросить масштаб' : 'Приблизить 2×'}
            aria-label={viewZoom > 1.05 ? 'Сбросить масштаб' : 'Приблизить'}
            className={`tap-bounce inline-flex h-8.5 shrink-0 items-center gap-0.5 rounded-xl px-2 font-mono-num text-[11px] font-semibold cursor-pointer ${
              viewZoom > 1.05
                ? 'border border-[#38BDF8]/50 bg-[#38BDF8]/22 text-[#7DD3FC]'
                : 'dark-glass-btn text-[#E5E7EB]'
            }`}
          >
            {viewZoom > 1.05 ? (
              <>
                <ZoomOut className="h-3.5 w-3.5" />
                <span>{viewZoom.toFixed(1)}×</span>
              </>
            ) : (
              <ZoomIn className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        <button
          type="button"
          disabled={!source || saving}
          onClick={() => void handleSave()}
          className="glass-btn-accent tap-bounce inline-flex h-8.5 shrink-0 items-center gap-1 rounded-xl px-2.5 sm:px-3.5 text-[11.5px] sm:text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : confirmIcon === 'send' ? (
            <Send className="h-3.5 w-3.5" />
          ) : (
            <Check className="h-3.5 w-3.5" />
          )}
          <span>{saving ? '…' : confirmLabel}</span>
        </button>
      </div>

      {/* Main Canvas Stage */}
      <div
        ref={stageRef}
        onWheel={handleStageWheel}
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black p-1.5 sm:p-3 safe-pl safe-pr"
      >
        {source ? (
          <div
            style={{
              transform: `translate3d(${viewPan.x}px, ${viewPan.y}px, 0) scale(${viewZoom})`,
              transformOrigin: 'center center',
            }}
            className="flex h-full w-full items-center justify-center will-change-transform"
          >
            <canvas
              ref={canvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              style={{
                touchAction: 'none',
                aspectRatio: previewMetrics
                  ? `${previewMetrics.canvasW} / ${previewMetrics.canvasH}`
                  : undefined,
              }}
              className={`h-auto w-auto max-h-full max-w-full rounded-lg shadow-2xl ${
                panMode && viewZoom > 1.01
                  ? 'cursor-grab active:cursor-grabbing'
                  : eyedropperActive
                    ? 'cursor-crosshair'
                    : activeTool === 'draw'
                      ? 'cursor-crosshair'
                      : activeTool === 'crop'
                        ? 'cursor-grab'
                        : 'cursor-move'
              }`}
            />
          </div>
        ) : loadError ? (
          <div className="text-xs text-red-300">Не удалось загрузить изображение</div>
        ) : (
          <div className="flex flex-col items-center gap-2 text-xs text-[#9CA3AF]">
            <Loader2 className="h-6 w-6 animate-spin text-[#38BDF8]" />
            <span>Подготовка холста…</span>
          </div>
        )}

        {/* Floating Zoom Controls when zoomed in (handy for 1-hand mobile drawing) */}
        {source && viewZoom > 1.05 && !textModalOpen && (
          <div className="absolute right-2 top-2 z-20 flex items-center gap-1 rounded-full border border-white/20 bg-black/75 p-1 backdrop-blur-md">
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setZoomClamped(viewZoom - 0.5);
              }}
              aria-label="Уменьшить"
              className="flex h-7 w-7 items-center justify-center rounded-full text-white hover:bg-white/15 cursor-pointer"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setPanMode((v) => !v);
              }}
              title="Двигать фото"
              className={`h-7 rounded-full px-2 font-mono-num text-[10px] font-semibold cursor-pointer ${
                panMode ? 'bg-[#38BDF8] text-[#050507]' : 'text-white/90 hover:bg-white/15'
              }`}
            >
              {panMode ? 'Рука' : `${viewZoom.toFixed(1)}×`}
            </button>
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setZoomClamped(viewZoom + 0.5);
              }}
              aria-label="Увеличить"
              className="flex h-7 w-7 items-center justify-center rounded-full text-white hover:bg-white/15 cursor-pointer"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Live Brush Size Circle Preview */}
        {liveBrushPreview && activeTool === 'draw' && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div
              style={{
                width: `${brushPreviewDiameter * 2}px`,
                height: `${brushPreviewDiameter * 2}px`,
                backgroundColor: brushKind === 'eraser' ? 'rgba(255,255,255,0.22)' : brushColor,
                opacity: brushKind === 'eraser' ? 1 : brushOpacity,
                boxShadow:
                  brushKind === 'neon' ? `0 0 22px ${brushColor}, inset 0 0 10px #fff` : '0 2px 12px rgba(0,0,0,0.5)',
              }}
              className="rounded-full border-2 border-white/85 transition-all duration-75"
            />
          </div>
        )}

        {/* Eyedropper Loupe */}
        {eyedropperLoupe && (
          <div
            style={{
              left: `${eyedropperLoupe.x}px`,
              top: `${Math.max(44, eyedropperLoupe.y - 64)}px`,
            }}
            className="pointer-events-none absolute z-30 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1"
          >
            <div
              style={{backgroundColor: eyedropperLoupe.color}}
              className="h-12 w-12 rounded-full border-[3px] border-white shadow-[0_6px_22px_rgba(0,0,0,0.7)]"
            />
            <span className="rounded-full bg-black/80 px-2 py-0.5 font-mono-num text-[10px] font-semibold text-white">
              {eyedropperLoupe.color}
            </span>
          </div>
        )}

        {/* Eyedropper Hint Banner */}
        {eyedropperActive && !eyedropperLoupe && (
          <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-full border border-white/20 bg-black/75 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md">
            Нажмите на любую точку фото для выбора цвета
          </div>
        )}

        {/* Selected Entity Floating Action Menu */}
        {selectedEntity &&
          selectedEntityScreenRect &&
          !draggingEntityActive &&
          !textModalOpen &&
          activeTool !== 'crop' &&
          activeTool !== 'draw' && (
            <div
              style={{
                left: `${Math.max(100, Math.min(stageW - 100, selectedEntityScreenRect.cx))}px`,
                top: `${Math.max(10, popupTop)}px`,
              }}
              className="absolute z-20 flex -translate-x-1/2 items-center gap-1 rounded-full border border-white/20 bg-[#0c1220]/90 p-1 shadow-[0_10px_28px_rgba(0,0,0,0.55)] backdrop-blur-xl"
            >
              {selectedEntity.kind === 'text' && (
                <button
                  type="button"
                  onClick={() => openTextEditor(selectedEntity)}
                  title="Редактировать"
                  className="flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium text-white hover:bg-white/15 cursor-pointer"
                >
                  <Type className="h-3.5 w-3.5 text-[#7DD3FC]" />
                  <span>Изм.</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleMirrorSelected}
                title="Отразить"
                aria-label="Отразить"
                className="flex h-8 w-8 items-center justify-center rounded-full text-white hover:bg-white/15 cursor-pointer"
              >
                <FlipHorizontal2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleDuplicateSelected}
                title="Дублировать"
                aria-label="Дублировать"
                className="flex h-8 w-8 items-center justify-center rounded-full text-white hover:bg-white/15 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleDeleteSelected}
                title="Удалить"
                aria-label="Удалить"
                className="flex h-8 w-8 items-center justify-center rounded-full text-red-400 hover:bg-red-500/20 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

        {/* Drag-to-Trash Drop Zone */}
        {draggingEntityActive && (
          <div
            ref={trashRef}
            className={`absolute bottom-4 left-1/2 z-30 flex h-14 w-14 -translate-x-1/2 items-center justify-center rounded-full border-2 transition-all duration-150 ${
              overTrash
                ? 'scale-125 border-red-300 bg-red-600 text-white shadow-[0_0_28px_rgba(239,68,68,0.8)]'
                : 'border-white/35 bg-black/75 text-white/85 backdrop-blur-md'
            }`}
          >
            <Trash2 className="h-6 w-6" />
          </div>
        )}

        {/* Inline Text Editor Overlay */}
        {textModalOpen && (
          <div
            className="absolute inset-0 z-40 flex flex-col justify-between overflow-y-auto bg-black/78 p-3 backdrop-blur-md"
            onClick={handleConfirmText}
          >
            <div
              className="flex items-center justify-between gap-2"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setTextModalOpen(false)}
                className="dark-glass-btn h-9 rounded-xl px-3 text-xs font-medium text-[#E5E7EB] cursor-pointer"
              >
                Отмена
              </button>

              <div className="flex items-center gap-1.5">
                {/* Style cycler */}
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    setDraftBgStyle((s) =>
                      s === 'plain' ? 'stroke' : s === 'stroke' ? 'pill' : 'plain'
                    );
                  }}
                  title="Стиль фона текста"
                  className="dark-glass-btn h-9 rounded-xl px-3 text-xs font-semibold text-[#7DD3FC] cursor-pointer"
                >
                  {draftBgStyle === 'plain'
                    ? 'Без фона'
                    : draftBgStyle === 'stroke'
                      ? 'Обводка'
                      : 'Плашка'}
                </button>
                {/* Align cycler */}
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    setDraftAlign((a) =>
                      a === 'left' ? 'center' : a === 'center' ? 'right' : 'left'
                    );
                  }}
                  title="Выравнивание"
                  aria-label="Выравнивание"
                  className="dark-glass-btn flex h-9 w-9 items-center justify-center rounded-xl text-white cursor-pointer"
                >
                  {draftAlign === 'left' ? (
                    <AlignLeft className="h-4 w-4" />
                  ) : draftAlign === 'right' ? (
                    <AlignRight className="h-4 w-4" />
                  ) : (
                    <AlignCenter className="h-4 w-4" />
                  )}
                </button>
              </div>

              <button
                type="button"
                onClick={handleConfirmText}
                className="glass-btn-accent h-9 rounded-xl px-3.5 text-xs font-semibold text-white cursor-pointer"
              >
                Готово
              </button>
            </div>

            {/* Live Preview Textarea */}
            <div
              className="flex flex-1 items-center justify-center px-2"
              onClick={(e) => e.stopPropagation()}
            >
              <div
                style={{
                  backgroundColor:
                    draftBgStyle === 'pill'
                      ? isLightColor(draftColor)
                        ? 'rgba(0,0,0,0.82)'
                        : 'rgba(255,255,255,0.92)'
                      : 'transparent',
                }}
                className={`w-full max-w-sm rounded-2xl px-4 py-2 transition-colors ${
                  draftBgStyle === 'pill' ? 'shadow-lg' : ''
                }`}
              >
                <textarea
                  ref={textInputRef}
                  rows={3}
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  placeholder="Введите текст…"
                  style={{
                    color: draftColor,
                    textAlign: draftAlign,
                    fontFamily: (TEXT_FONTS.find((f) => f.id === draftFont) ?? TEXT_FONTS[0])
                      .family,
                    fontWeight: (TEXT_FONTS.find((f) => f.id === draftFont) ?? TEXT_FONTS[0])
                      .weight,
                    textTransform: (TEXT_FONTS.find((f) => f.id === draftFont) ?? TEXT_FONTS[0])
                      .uppercase
                      ? 'uppercase'
                      : 'none',
                    textShadow:
                      draftBgStyle === 'stroke'
                        ? isLightColor(draftColor)
                          ? '-2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 2px 2px 0 #000'
                          : '-2px -2px 0 #fff, 2px -2px 0 #fff, -2px 2px 0 #fff, 2px 2px 0 #fff'
                        : draftBgStyle === 'plain'
                          ? '0 2px 10px rgba(0,0,0,0.75)'
                          : 'none',
                  }}
                  className="w-full resize-none bg-transparent text-[26px] leading-tight placeholder-white/45 outline-none"
                />
              </div>
            </div>

            {/* Fonts + Color Palette */}
            <div className="space-y-2.5" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-center gap-1.5">
                {TEXT_FONTS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setDraftFont(f.id);
                    }}
                    style={{fontFamily: f.family}}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                      draftFont === f.id
                        ? 'bg-white text-[#090d16]'
                        : 'border border-white/15 bg-white/[0.08] text-white/85'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-center gap-2 overflow-x-auto py-0.5 tg-scroll">
                {TG_PALETTE.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setDraftColor(c);
                    }}
                    style={{backgroundColor: c}}
                    aria-label={`Цвет текста ${c}`}
                    className={`h-7 w-7 shrink-0 rounded-full border-2 cursor-pointer transition-transform ${
                      draftColor.toUpperCase() === c
                        ? 'scale-115 border-[#38BDF8] shadow-[0_0_10px_rgba(56,189,248,0.6)]'
                        : 'border-white/30'
                    }`}
                  />
                ))}
                <label className="relative flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 border-white/50 bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]">
                  <input
                    type="color"
                    value={draftColor}
                    onChange={(e) => setDraftColor(e.target.value)}
                    className="h-10 w-10 cursor-pointer opacity-0"
                  />
                </label>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Controls Panel */}
      <div className="shrink-0 border-t border-white/[0.1] bg-[#0a0e16]/95 px-2.5 pt-2 pb-2 backdrop-blur-xl safe-pb safe-pl safe-pr">
        {/* CROP CONTROLS */}
        {activeTool === 'crop' && (
          <div className="mb-2 space-y-1.5">
            {/* Straighten Ruler (-45..+45) */}
            <div className="flex items-center gap-2 px-0.5">
              <button
                type="button"
                onClick={() => {
                  if (transform.straighten === 0) return;
                  hapticSelection();
                  pushUndoSnapshot();
                  setTransform((prev) => ({...prev, straighten: 0}));
                }}
                className={`w-11 shrink-0 rounded-lg py-0.5 text-center font-mono-num text-[11px] font-semibold cursor-pointer ${
                  transform.straighten !== 0
                    ? 'bg-[#38BDF8]/20 text-[#7DD3FC]'
                    : 'text-[#9CA3AF]'
                }`}
                title="Сбросить наклон"
              >
                {transform.straighten > 0
                  ? `+${transform.straighten}°`
                  : `${transform.straighten}°`}
              </button>
              <div className="relative flex flex-1 items-center">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-1 flex justify-between opacity-35"
                >
                  {Array.from({length: 19}).map((_, idx) => (
                    <span
                      key={idx}
                      className={`w-px rounded-full bg-white ${
                        idx === 9 ? 'h-3.5 bg-[#38BDF8] opacity-100' : idx % 3 === 0 ? 'h-2.5' : 'h-1.5'
                      }`}
                    />
                  ))}
                </div>
                <input
                  type="range"
                  min={-45}
                  max={45}
                  step={1}
                  value={transform.straighten}
                  onPointerDown={() => {
                    straightenStartSnapRef.current = cloneSnapshot({
                      transform: transformRef.current,
                      strokes: strokesRef.current,
                      entities: entitiesRef.current,
                    });
                  }}
                  onChange={(e) => {
                    const deg = Number(e.target.value);
                    if (deg === 0 && transformRef.current.straighten !== 0) {
                      hapticSelection();
                    }
                    setTransform((prev) => ({...prev, straighten: deg}));
                  }}
                  onPointerUp={commitStraightenUndo}
                  onPointerCancel={commitStraightenUndo}
                  onTouchEnd={commitStraightenUndo}
                  onMouseUp={commitStraightenUndo}
                  onBlur={commitStraightenUndo}
                  aria-label="Наклон"
                  className="relative z-10 w-full cursor-pointer accent-[#38BDF8]"
                />
              </div>
            </div>

            {/* Aspect Ratio Presets */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 tg-scroll">
              {ASPECT_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleApplyAspect(p.id)}
                  className={`h-7 shrink-0 rounded-lg px-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
                    transform.aspectId === p.id
                      ? 'bg-[#38BDF8]/25 text-[#7DD3FC] border border-[#38BDF8]/40'
                      : 'bg-white/[0.06] text-[#D1D5DB] border border-transparent hover:bg-white/[0.12]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Rotate / Flip / Reset */}
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={handleRotate90}
                className="dark-glass-btn tap-bounce inline-flex h-8 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-[#E5E7EB] cursor-pointer"
              >
                <RotateCw className="h-3.5 w-3.5 text-[#7DD3FC]" />
                <span>90°</span>
              </button>
              <button
                type="button"
                onClick={handleFlipHorizontal}
                className={`tap-bounce inline-flex h-8 items-center gap-1.5 rounded-xl px-3 text-xs font-medium cursor-pointer ${
                  transform.flipX
                    ? 'border border-[#38BDF8]/45 bg-[#38BDF8]/20 text-[#7DD3FC]'
                    : 'dark-glass-btn text-[#E5E7EB]'
                }`}
              >
                <FlipHorizontal2 className="h-3.5 w-3.5" />
                <span>Отразить</span>
              </button>
              <button
                type="button"
                onClick={handleResetCrop}
                className="dark-glass-btn tap-bounce inline-flex h-8 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-[#D1D5DB] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Сбросить</span>
              </button>
            </div>
          </div>
        )}

        {/* DRAW / PAINT CONTROLS */}
        {activeTool === 'draw' && (
          <div className="mb-2.5 space-y-2">
            {/* Brush selector */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {(
                  [
                    {id: 'marker', label: 'Кисть', Icon: PenLine},
                    {id: 'arrow', label: 'Стрелка', Icon: MoveUpRight},
                    {id: 'neon', label: 'Неон', Icon: Sparkles},
                    {id: 'eraser', label: 'Ластик', Icon: Eraser},
                  ] as const
                ).map(({id, label, Icon}) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setBrushKind(id);
                      setEyedropperActive(false);
                    }}
                    title={label}
                    className={`tap-bounce inline-flex h-8 items-center gap-1 rounded-xl px-2.5 text-[11px] font-medium cursor-pointer ${
                      brushKind === id
                        ? 'border border-[#38BDF8]/45 bg-[#38BDF8]/22 text-[#7DD3FC]'
                        : 'bg-white/[0.06] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{label}</span>
                  </button>
                ))}
              </div>

              {/* Eyedropper button */}
              <button
                type="button"
                onClick={() => {
                  hapticSelection();
                  ensurePhotoSampleCanvas();
                  setEyedropperActive((v) => !v);
                }}
                title="Пипетка"
                aria-label="Пипетка"
                className={`tap-bounce flex h-8 w-8 items-center justify-center rounded-xl cursor-pointer ${
                  eyedropperActive
                    ? 'bg-[#38BDF8] text-[#050507]'
                    : 'bg-white/[0.08] text-white/85'
                }`}
              >
                <Pipette className="h-4 w-4" />
              </button>
            </div>

            {/* Color palette + spectrum color wheel */}
            {brushKind !== 'eraser' && (
              <div className="flex items-center gap-2 overflow-x-auto py-0.5 tg-scroll">
                {TG_PALETTE.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setBrushColor(c);
                      setEyedropperActive(false);
                    }}
                    style={{backgroundColor: c}}
                    aria-label={`Цвет ${c}`}
                    className={`h-6 w-6 shrink-0 rounded-full border-2 transition-transform cursor-pointer ${
                      brushColor.toUpperCase() === c
                        ? 'scale-115 border-[#38BDF8]'
                        : 'border-white/30'
                    }`}
                  />
                ))}
                <label
                  title="Любой цвет"
                  className="relative flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 border-white/50 bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]"
                >
                  <input
                    type="color"
                    value={brushColor}
                    onChange={(e) => {
                      setBrushColor(e.target.value);
                      setEyedropperActive(false);
                    }}
                    className="h-10 w-10 cursor-pointer opacity-0"
                  />
                </label>
              </div>
            )}

            {/* Size & Opacity sliders */}
            <div className="flex items-center gap-3">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center">
                <span
                  style={{
                    width: `${Math.max(5, Math.min(24, brushWidth * 0.85))}px`,
                    height: `${Math.max(5, Math.min(24, brushWidth * 0.85))}px`,
                    backgroundColor: brushKind === 'eraser' ? '#9CA3AF' : brushColor,
                    opacity: brushKind === 'eraser' ? 0.75 : brushOpacity,
                  }}
                  className="rounded-full border border-white/60"
                />
              </div>
              <input
                type="range"
                min={2}
                max={32}
                value={brushWidth}
                onPointerDown={() => setLiveBrushPreview(true)}
                onPointerUp={() => setLiveBrushPreview(false)}
                onPointerCancel={() => setLiveBrushPreview(false)}
                onChange={(e) => setBrushWidth(Number(e.target.value))}
                aria-label="Толщина кисти"
                className="flex-1 accent-[#38BDF8]"
              />
              {brushKind !== 'eraser' && brushKind !== 'neon' && (
                <input
                  type="range"
                  min={20}
                  max={100}
                  value={Math.round(brushOpacity * 100)}
                  onChange={(e) => setBrushOpacity(Number(e.target.value) / 100)}
                  aria-label="Прозрачность"
                  title="Прозрачность"
                  className="w-20 accent-[#38BDF8]"
                />
              )}
              <span className="w-7 text-right font-mono-num text-[11px] text-[#E5E7EB]">
                {brushWidth}
              </span>
            </div>
          </div>
        )}

        {/* TEXT CONTROLS */}
        {activeTool === 'text' && (
          <div className="mb-2.5 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => openTextEditor()}
              className="glass-btn-accent tap-bounce inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white cursor-pointer"
            >
              <Type className="h-3.5 w-3.5" />
              <span>Добавить текст</span>
            </button>
            {selectedEntity?.kind === 'text' && (
              <button
                type="button"
                onClick={() => openTextEditor(selectedEntity)}
                className="dark-glass-btn tap-bounce inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-[#7DD3FC] cursor-pointer"
              >
                <span>Редактировать</span>
              </button>
            )}
          </div>
        )}

        {/* STICKER CONTROLS */}
        {activeTool === 'sticker' && (
          <div className="mb-2.5 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setStickerSheetOpen(true);
              }}
              className="glass-btn-accent tap-bounce inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white cursor-pointer"
            >
              <Sticker className="h-3.5 w-3.5" />
              <span>Выбрать стикер или эмодзи</span>
            </button>
          </div>
        )}

        {/* Bottom Tool Tabs */}
        <div className="grid grid-cols-4 gap-1.5">
          {(
            [
              {id: 'crop', label: 'Обрезка', Icon: Crop},
              {id: 'draw', label: 'Кисть', Icon: PenLine},
              {id: 'text', label: 'Текст', Icon: Type},
              {id: 'sticker', label: 'Стикеры', Icon: Sticker},
            ] as const
          ).map(({id, label, Icon}) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                hapticSelection();
                setActiveTool(id);
                setEyedropperActive(false);
                if (id === 'sticker') setStickerSheetOpen(true);
              }}
              className={`tap-bounce flex h-10 flex-col items-center justify-center gap-0.5 rounded-xl text-[10.5px] font-medium transition-colors cursor-pointer ${
                activeTool === id
                  ? 'border border-[#38BDF8]/35 bg-[#38BDF8]/18 text-[#7DD3FC]'
                  : 'text-[#9CA3AF] hover:bg-white/[0.06] hover:text-[#E5E7EB]'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Sticker & Emoji Bottom Sheet */}
      <EditorStickerSheet
        open={stickerSheetOpen}
        client={effectiveClient}
        onSelectSticker={handleAddSticker}
        onClose={() => setStickerSheetOpen(false)}
      />

      {/* Unsaved Changes Confirm Dialog */}
      {confirmDiscardOpen && (
        <div
          className="fixed inset-0 z-[140] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={() => setConfirmDiscardOpen(false)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-label="Отменить изменения?"
            onClick={(e) => e.stopPropagation()}
            className="glass-card w-full max-w-xs rounded-2xl p-5 text-center"
          >
            <h3 className="text-[16px] font-semibold text-white">Отменить изменения?</h3>
            <p className="mt-1.5 text-xs text-[#9CA3AF]">
              Все внесённые правки на этом фото будут потеряны.
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmDiscardOpen(false)}
                className="dark-glass-btn h-9 flex-1 rounded-xl text-xs font-medium text-[#E5E7EB] cursor-pointer"
              >
                Остаться
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDiscardOpen(false);
                  onCancel();
                }}
                className="h-9 flex-1 rounded-xl bg-red-600 text-xs font-semibold text-white hover:bg-red-500 cursor-pointer"
              >
                Сбросить
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
};
