import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Code2,
  Copy,
  Check,
  Download,
  Home,
  ImagePlus,
  MessageCircle,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { triggerHaptic } from '../../utils/native';
import {
  GlassElementUniform,
  LIQUID_GLASS_FRAGMENT_SHADER,
  LiquidGlassWebGLRenderer,
} from './liquidGlassEngine';
import { WALLPAPERS, WallpaperId, renderWallpaperCanvas } from './wallpapers';

export interface AndroidLiquidGlassCatalogProps {
  onBackToPortal?: () => void;
  onOpenClient?: () => void;
}

type CatalogPage = 'playground' | 'buttons' | 'toggle' | 'slider' | 'tabs' | 'dialog';
type HighlightModeId = 0 | 1 | 2 | 3;

interface GlassParams {
  refractionHeight: number;
  refractionAmount: number;
  depthEffect: number;
  chromaticAberration: number;
  blur: number;
  saturation: number;
  brightness: number;
  contrast: number;
  cornerRadius: number;
  surfaceAlpha: number;
  highlightMode: HighlightModeId;
  highlightAlpha: number;
  highlightWidth: number;
  highlightAngleDeg: number;
  highlightFalloff: number;
  shadowAlpha: number;
  shadowRadius: number;
  buttonLabel: string;
  customTint: string;
  customTintAlpha: number;
}

const DEFAULT_PARAMS: GlassParams = {
  refractionHeight: 64,
  refractionAmount: 96,
  depthEffect: 0.55,
  chromaticAberration: 0.65,
  blur: 4.5,
  saturation: 1.1,
  brightness: -0.29,
  contrast: 1.06,
  cornerRadius: 63,
  surfaceAlpha: 0.06,
  highlightMode: 2,
  highlightAlpha: 0.8,
  highlightWidth: 1.4,
  highlightAngleDeg: 45,
  highlightFalloff: 1.0,
  shadowAlpha: 0.32,
  shadowRadius: 24,
  buttonLabel: 'Tinted Liquid Button',
  customTint: '#0088ff',
  customTintAlpha: 0.72,
};

function hexToRgb01(hex: string): [number, number, number] {
  const c = hex.replace('#', '');
  const full = c.length === 3 ? c.split('').map((x) => x + x).join('') : c;
  return [
    (Number.parseInt(full.slice(0, 2), 16) || 0) / 255,
    (Number.parseInt(full.slice(2, 4), 16) || 0) / 255,
    (Number.parseInt(full.slice(4, 6), 16) || 0) / 255,
  ];
}

function downloadBlob(content: Blob | string, filename: string, mime?: string): void {
  const blob =
    typeof content === 'string'
      ? new Blob([content], { type: mime ?? 'text/plain;charset=utf-8' })
      : content;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface GlassSliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
}

const GlassSliderRow: React.FC<GlassSliderRowProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
}) => (
  <label className="block space-y-1">
    <div className="flex items-center justify-between text-[11.5px]">
      <span className="text-white/75">{label}</span>
      <span className="font-mono-num text-[11px] text-white/95">
        {Number.isInteger(step) ? value : value.toFixed(2)}
        {unit}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/18 accent-[#0a84ff]"
    />
  </label>
);

export const AndroidLiquidGlassCatalog: React.FC<AndroidLiquidGlassCatalogProps> = ({
  onBackToPortal,
  onOpenClient,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<LiquidGlassWebGLRenderer | null>(null);
  const bgUploadRef = useRef<HTMLInputElement | null>(null);
  const jsonImportRef = useRef<HTMLInputElement | null>(null);

  // Registered live DOM nodes whose rects get refracted every animation frame
  const elementRefs = useRef<Map<string, HTMLElement>>(new Map());
  const spotStateRef = useRef<Map<string, { x: number; y: number; alpha: number }>>(new Map());

  const [page, setPage] = useState<CatalogPage>('playground');
  const [wallpaper, setWallpaper] = useState<WallpaperId>('bloom');
  const [customImg, setCustomImg] = useState<HTMLImageElement | null>(null);
  const [params, setParams] = useState<GlassParams>(() => {
    try {
      const raw = localStorage.getItem('kyant_alg_web_params_v2');
      if (raw) return { ...DEFAULT_PARAMS, ...(JSON.parse(raw) as Partial<GlassParams>) };
    } catch {
      // ignore
    }
    return DEFAULT_PARAMS;
  });

  const [panelOpen, setPanelOpen] = useState(true);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportTab, setExportTab] = useState<'kotlin' | 'glsl' | 'json'>('kotlin');
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [webglOk, setWebglOk] = useState(true);

  // Interactive Playground draggable lens
  const [lensPos, setLensPos] = useState<{ x: number; y: number }>({ x: 0, y: -32 });
  const [lensSize, setLensSize] = useState<number>(256);
  const dragLensRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  // Interactive Buttons 2D elastic spring physics (true free-follow drag in all directions)
  const btnPhysicsRef = useRef<
    Record<
      string,
      {
        x: number;
        y: number;
        vx: number;
        vy: number;
        targetX: number;
        targetY: number;
        sx: number;
        sy: number;
        vsx: number;
        vsy: number;
        targetSx: number;
        targetSy: number;
        active: boolean;
        pointerId: number | null;
        startX: number;
        startY: number;
        baseX: number;
        baseY: number;
        lastMoveX: number;
        lastMoveY: number;
        lastTime: number;
      }
    >
  >({});
  const btnLiftRef = useRef<Record<string, number>>({});

  // Interactive LiquidToggle
  const [toggleOn, setToggleOn] = useState(true);
  const [toggleDragging, setToggleDragging] = useState(false);

  // Interactive LiquidSlider
  const [sliderVal, setSliderVal] = useState(0.58);
  const [sliderDragging, setSliderDragging] = useState(false);
  const sliderTrackRef = useRef<HTMLDivElement | null>(null);

  // Interactive LiquidBottomTabs
  const [activeTab, setActiveTab] = useState(0);
  const tabCount = 3;

  // Dialog theme toggle
  const [dialogDark, setDialogDark] = useState(false);

  const paramsRef = useRef(params);
  paramsRef.current = params;
  const pageRef = useRef(page);
  pageRef.current = page;
  const wallpaperRef = useRef(wallpaper);
  wallpaperRef.current = wallpaper;
  const toggleOnRef = useRef(toggleOn);
  toggleOnRef.current = toggleOn;
  const toggleDraggingRef = useRef(toggleDragging);
  toggleDraggingRef.current = toggleDragging;
  const sliderDraggingRef = useRef(sliderDragging);
  sliderDraggingRef.current = sliderDragging;
  const dialogDarkRef = useRef(dialogDark);
  dialogDarkRef.current = dialogDark;

  const isLightWallpaper =
    wallpaper === 'custom'
      ? false
      : (WALLPAPERS.find((w) => w.id === wallpaper)?.isLight ?? false);

  const flashNotice = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 2000);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('kyant_alg_web_params_v2', JSON.stringify(params));
    } catch {
      // ignore
    }
  }, [params]);

  const registerRef = useCallback(
    (id: string) => (el: HTMLElement | null) => {
      if (el) elementRefs.current.set(id, el);
      else elementRefs.current.delete(id);
    },
    []
  );

  // Initialize WebGL2 renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = new LiquidGlassWebGLRenderer(canvas);
    rendererRef.current = renderer;
    setWebglOk(renderer.isReady());
    return () => {
      renderer.destroy();
      rendererRef.current = null;
    };
  }, []);

  // Redraw wallpaper texture when resized or wallpaper changed
  const syncWallpaper = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    const renderer = rendererRef.current;
    if (!canvas || !container || !renderer || !renderer.isReady()) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    const wpCanvas = renderWallpaperCanvas(wallpaper, canvas.width, canvas.height, customImg);
    renderer.setBackgroundCanvas(wpCanvas);
  }, [customImg, wallpaper]);

  useEffect(() => {
    syncWallpaper();
    const onResize = () => syncWallpaper();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [syncWallpaper]);

  // 60fps render loop collecting live DOM rects & running Kyant0's shader
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const canvas = canvasRef.current;
      const renderer = rendererRef.current;
      if (canvas && renderer && renderer.isReady()) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cRect = canvas.getBoundingClientRect();
        const p = paramsRef.current;
        const currPage = pageRef.current;
        const wpLight =
          wallpaperRef.current === 'custom'
            ? false
            : (WALLPAPERS.find((w) => w.id === wallpaperRef.current)?.isLight ?? false);
        const hlRad = (p.highlightAngleDeg * Math.PI) / 180;
        const elements: GlassElementUniform[] = [];

        const pushEl = (id: string, overrides: Partial<GlassElementUniform> = {}) => {
          const dom = elementRefs.current.get(id);
          if (!dom) return;
          const r = dom.getBoundingClientRect();
          if (r.width <= 1 || r.height <= 1) return;
          const sp = spotStateRef.current.get(id) ?? { x: 0, y: 0, alpha: 0 };
          elements.push({
            id,
            x: r.left - cRect.left,
            y: r.top - cRect.top,
            width: r.width,
            height: r.height,
            cornerRadii: [r.height / 2, r.height / 2, r.height / 2, r.height / 2],
            blur: p.blur,
            saturation: p.saturation,
            brightness: p.brightness,
            contrast: p.contrast,
            refractionHeight: p.refractionHeight,
            refractionAmount: p.refractionAmount,
            depthEffect: p.depthEffect,
            chromaticAberration: p.chromaticAberration,
            surfaceColor: [1, 1, 1, p.surfaceAlpha],
            tintColor: [0, 0, 0, 0],
            highlightMode: p.highlightMode,
            highlightAlpha: p.highlightAlpha,
            highlightWidth: p.highlightWidth,
            highlightAngle: hlRad,
            highlightFalloff: p.highlightFalloff,
            shadowAlpha: p.shadowAlpha,
            shadowRadius: p.shadowRadius,
            shadowOffsetY: 8,
            spotlight: [sp.x, sp.y, sp.alpha],
            opacity: 1,
            ...overrides,
          });
        };

        if (currPage === 'playground') {
          const rad = p.cornerRadius;
          pushEl('lens', { cornerRadii: [rad, rad, rad, rad] });
        } else if (currPage === 'buttons') {
          const [tr, tg, tb] = hexToRgb01(p.customTint);
          const lift = (id: string) => btnLiftRef.current[id] ?? 0;
          const baseBtn = (id: string) => {
            const l = lift(id);
            return {
              cornerRadii: [p.cornerRadius, p.cornerRadius, p.cornerRadius, p.cornerRadius] as [number, number, number, number],
              brightness: p.brightness,
              contrast: p.contrast,
              saturation: p.saturation,
              refractionHeight: p.refractionHeight,
              refractionAmount: p.refractionAmount + l * 22,
              depthEffect: Math.min(1, p.depthEffect + l * 0.25),
              chromaticAberration: p.chromaticAberration + l * 0.45,
              highlightMode: p.highlightMode,
              highlightAlpha: Math.min(1, p.highlightAlpha + l * 0.16),
              highlightWidth: p.highlightWidth + l * 0.35,
              shadowAlpha: Math.min(0.65, p.shadowAlpha + l * 0.16),
              shadowRadius: p.shadowRadius + l * 14,
              shadowOffsetY: 8 + l * 10,
            };
          };
          pushEl('btn-transparent', {
            ...baseBtn('btn-transparent'),
            blur: Math.max(0, Math.min(p.blur, 1.2) - lift('btn-transparent') * 0.8),
            surfaceColor: [1, 1, 1, Math.min(0.18, p.surfaceAlpha * 0.6)],
          });
          pushEl('btn-surface', {
            ...baseBtn('btn-surface'),
            blur: Math.max(1.5, p.blur - lift('btn-surface') * 1.8),
            surfaceColor: wpLight ? [1, 1, 1, 0.24] : [1, 1, 1, Math.max(p.surfaceAlpha, 0.08)],
          });
          pushEl('btn-blue', {
            ...baseBtn('btn-blue'),
            blur: Math.max(0.8, 2.2 - lift('btn-blue') * 1.2),
            tintColor: [0, 0.53, 1, 0.68],
            surfaceColor: [1, 1, 1, p.surfaceAlpha],
          });
          pushEl('btn-custom', {
            ...baseBtn('btn-custom'),
            blur: Math.max(1.2, p.blur * 0.75 - lift('btn-custom') * 1.4),
            tintColor: [tr, tg, tb, p.customTintAlpha],
            surfaceColor: [1, 1, 1, p.surfaceAlpha],
          });
        } else if (currPage === 'toggle') {
          const on = toggleOnRef.current;
          const drag = toggleDraggingRef.current;
          pushEl('toggle-thumb', {
            blur: drag ? 1 : 2.5,
            refractionHeight: drag ? 14 : 6,
            refractionAmount: drag ? 26 : 12,
            depthEffect: drag ? 0.55 : 0.25,
            chromaticAberration: drag ? Math.max(0.6, p.chromaticAberration) : 0.2,
            surfaceColor: [1, 1, 1, drag ? 0.1 : on ? 0.92 : 0.96],
            shadowAlpha: 0.22,
            shadowRadius: 10,
            shadowOffsetY: 3,
          });
        } else if (currPage === 'slider') {
          const drag = sliderDraggingRef.current;
          pushEl('slider-thumb', {
            blur: drag ? 0.5 : 1.5,
            refractionHeight: drag ? 18 : 8,
            refractionAmount: drag ? 34 : 14,
            depthEffect: drag ? 0.6 : 0.3,
            chromaticAberration: drag ? Math.max(0.75, p.chromaticAberration) : 0.25,
            surfaceColor: [1, 1, 1, drag ? 0.08 : 0.92],
            shadowAlpha: 0.25,
            shadowRadius: 12,
            shadowOffsetY: 4,
          });
        } else if (currPage === 'tabs') {
          pushEl('tab-bar', {
            cornerRadii: [63, 63, 63, 63],
            blur: 4.5,
            brightness: -0.29,
            contrast: 1.06,
            saturation: 1.1,
            refractionHeight: 64,
            refractionAmount: 96,
            depthEffect: 0.55,
            chromaticAberration: Math.max(0.5, p.chromaticAberration),
            surfaceColor: [1, 1, 1, 0.06],
            highlightMode: 2,
            highlightAlpha: 0.8,
            highlightWidth: 1.4,
            shadowAlpha: 0.32,
            shadowRadius: 24,
            shadowOffsetY: 8,
          });
          pushEl('tab-indicator', {
            cornerRadii: [63, 63, 63, 63],
            blur: 4.5,
            brightness: -0.29,
            contrast: 1.06,
            saturation: 1.1,
            refractionHeight: 64,
            refractionAmount: 96,
            depthEffect: 0.55,
            chromaticAberration: Math.max(0.6, p.chromaticAberration),
            surfaceColor: [1, 1, 1, 0.06],
            highlightMode: 2,
            highlightAlpha: 0.8,
            highlightWidth: 1.4,
            shadowAlpha: 0.32,
            shadowRadius: 24,
            shadowOffsetY: 2,
          });
        } else if (currPage === 'dialog') {
          const dark = dialogDarkRef.current;
          pushEl('dialog-card', {
            cornerRadii: [40, 40, 40, 40],
            blur: dark ? 10 : 16,
            brightness: dark ? -0.02 : 0.12,
            saturation: 1.5,
            refractionHeight: 24,
            refractionAmount: 44,
            depthEffect: 0.4,
            surfaceColor: dark ? [0.07, 0.07, 0.07, 0.44] : [0.98, 0.98, 0.98, 0.56],
            highlightMode: 3,
            highlightAlpha: 0.65,
            shadowAlpha: 0.34,
            shadowRadius: 34,
            shadowOffsetY: 16,
          });
        }

        renderer.render(elements, dpr);
      }
      raf = window.requestAnimationFrame(loop);
    };
    raf = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(raf);
  }, []);

  const updateParam = <K extends keyof GlassParams>(key: K, value: GlassParams[K]) => {
    setParams((prev) => ({ ...prev, [key]: value }));
  };

  // 60fps damped spring loop for all Studio liquid buttons (zero React re-renders per frame)
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.033, Math.max(0.001, (now - last) / 1000));
      last = now;
      const store = btnPhysicsRef.current;

      for (const id of Object.keys(store)) {
        const s = store[id];
        const dom = elementRefs.current.get(id);
        if (!dom) continue;

        const kPos = s.active ? 520 : 270;
        const cPos = s.active ? 28 : 16;
        const kSc = s.active ? 380 : 260;
        const cSc = s.active ? 22 : 16;

        for (let i = 0; i < 3; i += 1) {
          const h = dt / 3;
          s.vx += (-kPos * (s.x - s.targetX) - cPos * s.vx) * h;
          s.vy += (-kPos * (s.y - s.targetY) - cPos * s.vy) * h;
          s.x += s.vx * h;
          s.y += s.vy * h;

          s.vsx += (-kSc * (s.sx - s.targetSx) - cSc * s.vsx) * h;
          s.vsy += (-kSc * (s.sy - s.targetSy) - cSc * s.vsy) * h;
          s.sx += s.vsx * h;
          s.sy += s.vsy * h;
        }

        const currLift = btnLiftRef.current[id] ?? 0;
        const targetLift = s.active ? 1 : 0;
        btnLiftRef.current[id] = currLift + (targetLift - currLift) * Math.min(1, dt * 14);

        const moving =
          s.active ||
          Math.abs(s.x) > 0.05 ||
          Math.abs(s.y) > 0.05 ||
          Math.abs(s.vx) > 0.05 ||
          Math.abs(s.vy) > 0.05 ||
          Math.abs(s.sx - 1) > 0.001 ||
          Math.abs(s.sy - 1) > 0.001;

        if (moving) {
          dom.style.transform = `translate3d(${s.x.toFixed(2)}px, ${s.y.toFixed(2)}px, 0) scale(${s.sx.toFixed(4)}, ${s.sy.toFixed(4)})`;
          dom.style.zIndex = s.active ? '25' : '15';
        } else {
          s.x = 0;
          s.y = 0;
          s.vx = 0;
          s.vy = 0;
          s.sx = 1;
          s.sy = 1;
          s.vsx = 0;
          s.vsy = 0;
          dom.style.transform = '';
          dom.style.zIndex = '';
        }
      }

      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, []);

  // True 360° free-follow elastic drag handlers (fixed pointer-down origin, zero jitter)
  const makeElasticHandlers = (id: string) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      const r = e.currentTarget.getBoundingClientRect();
      const prev = btnPhysicsRef.current[id];
      const baseX = prev?.x ?? 0;
      const baseY = prev?.y ?? 0;
      btnPhysicsRef.current[id] = {
        x: baseX,
        y: baseY,
        vx: prev?.vx ?? 0,
        vy: prev?.vy ?? 0,
        targetX: baseX,
        targetY: baseY,
        sx: prev?.sx ?? 1,
        sy: prev?.sy ?? 1,
        vsx: prev?.vsx ?? 0,
        vsy: prev?.vsy ?? 0,
        targetSx: 1.055,
        targetSy: 1.055,
        active: true,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        baseX,
        baseY,
        lastMoveX: e.clientX,
        lastMoveY: e.clientY,
        lastTime: performance.now(),
      };
      const lx = e.clientX - (r.left + r.width / 2);
      const ly = e.clientY - (r.top + r.height / 2);
      spotStateRef.current.set(id, { x: lx, y: ly, alpha: 1 });
      triggerHaptic('light');
    },
    onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => {
      const s = btnPhysicsRef.current[id];
      if (!s || !s.active || s.pointerId !== e.pointerId) return;

      const dx = s.baseX + (e.clientX - s.startX);
      const dy = s.baseY + (e.clientY - s.startY);
      // Generous elastic 360° follow: tracks finger almost 1:1 with silky tanh cushion far out
      const maxX = 180;
      const maxY = 210;
      s.targetX = maxX * Math.tanh(dx / (maxX * 1.15));
      s.targetY = maxY * Math.tanh(dy / (maxY * 1.15));

      const now = performance.now();
      const dt = Math.max(4, now - s.lastTime);
      const vx = (e.clientX - s.lastMoveX) / dt;
      const vy = (e.clientY - s.lastMoveY) / dt;
      s.lastMoveX = e.clientX;
      s.lastMoveY = e.clientY;
      s.lastTime = now;

      const dist = Math.hypot(dx, dy);
      const vel = Math.min(1, Math.hypot(vx, vy) / 1.9);
      const pull = Math.min(1, dist / 140);
      const stretch = pull * 0.08 + vel * 0.06;
      const angle = Math.atan2(dy, dx);
      const horizBias = Math.abs(Math.cos(angle)) - Math.abs(Math.sin(angle));
      s.targetSx = 1.055 + stretch * (0.4 + horizBias * 0.75);
      s.targetSy = 1.055 + stretch * (0.4 - horizBias * 0.75);

      const r = e.currentTarget.getBoundingClientRect();
      spotStateRef.current.set(id, {
        x: e.clientX - (r.left + r.width / 2),
        y: e.clientY - (r.top + r.height / 2),
        alpha: 1,
      });
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      const s = btnPhysicsRef.current[id];
      if (!s || s.pointerId !== e.pointerId) return;
      s.active = false;
      s.pointerId = null;
      s.targetX = 0;
      s.targetY = 0;
      s.targetSx = 1;
      s.targetSy = 1;
      spotStateRef.current.set(id, { x: 0, y: 0, alpha: 0 });
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      const s = btnPhysicsRef.current[id];
      if (!s || s.pointerId !== e.pointerId) return;
      s.active = false;
      s.pointerId = null;
      s.targetX = 0;
      s.targetY = 0;
      s.targetSx = 1;
      s.targetSy = 1;
      spotStateRef.current.set(id, { x: 0, y: 0, alpha: 0 });
    },
  });

  // Slider drag calculation
  const updateSliderFromPointer = (clientX: number) => {
    const track = sliderTrackRef.current;
    if (!track) return;
    const r = track.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    setSliderVal(t);
  };

  // Exports
  const kotlinSnippet = `Box(
    Modifier
        .drawBackdrop(
            backdrop = backdrop,
            shape = { RoundedRectangle(${params.cornerRadius}.dp) },
            effects = {
                colorControls(
                    brightness = ${params.brightness.toFixed(2)}f,
                    contrast = ${params.contrast.toFixed(2)}f,
                    saturation = ${params.saturation.toFixed(2)}f
                )
                blur(${params.blur}.dp.toPx())
                lens(
                    refractionHeight = ${params.refractionHeight}.dp.toPx(),
                    refractionAmount = ${params.refractionAmount}.dp.toPx(),
                    depthEffect = ${params.depthEffect > 0},
                    chromaticAberration = ${params.chromaticAberration > 0}
                )
            },
            highlight = {
                Highlight(
                    width = ${params.highlightWidth.toFixed(1)}.dp,
                    alpha = ${params.highlightAlpha.toFixed(2)}f,
                    style = ${
                      params.highlightMode === 2
                        ? 'HighlightStyle.Ambient'
                        : params.highlightMode === 3
                          ? 'HighlightStyle.Plain'
                          : `HighlightStyle.Default(angle = ${params.highlightAngleDeg}f, falloff = ${params.highlightFalloff.toFixed(2)}f)`
                    }
                )
            },
            shadow = {
                Shadow(
                    radius = ${params.shadowRadius}.dp,
                    color = Color.Black.copy(alpha = ${params.shadowAlpha.toFixed(2)}f)
                )
            },
            onDrawSurface = { drawRect(Color.White.copy(alpha = ${params.surfaceAlpha.toFixed(2)}f)) }
        )
)`;

  const exportContent =
    exportTab === 'glsl'
      ? LIQUID_GLASS_FRAGMENT_SHADER
      : exportTab === 'json'
        ? JSON.stringify({ source: 'Kyant0/AndroidLiquidGlass (WebGL2 port)', params }, null, 2)
        : kotlinSnippet;

  const exportExt = exportTab === 'glsl' ? 'glsl' : exportTab === 'json' ? 'json' : 'kt';

  const handleScreenshot = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      downloadBlob(blob, `liquid-glass-${page}.png`);
      flashNotice('PNG сохранён');
    }, 'image/png');
  };

  const handleWallpaperUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setCustomImg(img);
      setWallpaper('custom');
      URL.revokeObjectURL(url);
      flashNotice('Обои загружены');
    };
    img.src = url;
  };

  const handleJsonImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as Record<string, unknown>;
      const next = (parsed.params ?? parsed) as Partial<GlassParams>;
      setParams((prev) => ({ ...prev, ...next }));
      flashNotice('JSON загружен');
    } catch {
      flashNotice('Ошибка JSON');
    }
  };

  const fgClass = isLightWallpaper ? 'text-slate-900' : 'text-white';

  return (
    <div
      ref={containerRef}
      data-no-flow=""
      data-no-flow-modal=""
      className="fixed inset-0 h-dvh w-full overflow-hidden bg-[#0a0c12] select-none"
    >
      {/* Hidden file pickers */}
      <input
        ref={bgUploadRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleWallpaperUpload}
      />
      <input
        ref={jsonImportRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => void handleJsonImport(e)}
      />

      {/* Full-viewport real WebGL2 Backdrop + Liquid Glass refraction canvas */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full block"
      />

      {!webglOk && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/80 p-6 text-center text-sm text-white">
          WebGL2 не поддерживается в этом браузере — шейдеры преломления не могут быть запущены.
        </div>
      )}

      {/* Top Floating Navigation Bar */}
      <header className="absolute inset-x-3 top-3 z-30 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {onBackToPortal && (
            <button
              type="button"
              onClick={onBackToPortal}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/25 bg-black/40 px-3 text-[12.5px] font-medium text-white backdrop-blur-xl transition hover:bg-black/55 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Выбор</span>
            </button>
          )}
          {onOpenClient && (
            <button
              type="button"
              onClick={onOpenClient}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-sky-400/35 bg-sky-500/25 px-3 text-[12.5px] font-medium text-white backdrop-blur-xl transition hover:bg-sky-500/40 cursor-pointer"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Клиент</span>
            </button>
          )}
          {notice && (
            <span className="hidden rounded-full border border-emerald-400/40 bg-emerald-500/25 px-3 py-1 text-[11.5px] font-medium text-emerald-100 backdrop-blur-xl sm:inline-flex">
              {notice}
            </span>
          )}
        </div>

        {/* Catalog Destination Tabs (mirroring Kyant0/AndroidLiquidGlass Catalog) */}
        <nav
          aria-label="Каталог AndroidLiquidGlass"
          className="flex max-w-[60vw] items-center gap-0.5 overflow-x-auto rounded-full border border-white/25 bg-black/42 p-1 backdrop-blur-xl"
        >
          {(
            [
              ['playground', 'Playground'],
              ['buttons', 'Buttons'],
              ['toggle', 'Toggle'],
              ['slider', 'Slider'],
              ['tabs', 'Tabs'],
              ['dialog', 'Dialog'],
            ] as Array<[CatalogPage, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setPage(id);
                triggerHaptic('selection');
              }}
              className={`h-7 shrink-0 rounded-full px-2.5 text-[12px] font-medium transition cursor-pointer sm:px-3 ${
                page === id ? 'bg-white text-slate-900 shadow-sm' : 'text-white/80 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleScreenshot}
            title="Сохранить PNG"
            className="hidden h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-black/40 text-white backdrop-blur-xl transition hover:bg-black/55 sm:inline-flex cursor-pointer"
          >
            <Camera className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            title="Экспорт кода / файла"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/25 bg-black/40 px-3 text-[12px] font-medium text-white backdrop-blur-xl transition hover:bg-black/55 cursor-pointer"
          >
            <Code2 className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Экспорт</span>
          </button>
          <button
            type="button"
            onClick={() => setPanelOpen((v) => !v)}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/25 bg-white/90 px-3 text-[12px] font-semibold text-slate-900 shadow-lg transition hover:bg-white cursor-pointer"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Шейдер</span>
          </button>
        </div>
      </header>

      {/* Interactive Catalog Stage Overlays (positioned over WebGL2 canvas) */}
      <main className="pointer-events-none relative z-10 flex h-full w-full items-center justify-center">
        {page === 'playground' && (
          <div className="pointer-events-auto relative flex flex-col items-center">
            <div
              ref={registerRef('lens')}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                dragLensRef.current = {
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: lensPos.x,
                  origY: lensPos.y,
                };
              }}
              onPointerMove={(e) => {
                const d = dragLensRef.current;
                if (!d) return;
                setLensPos({
                  x: d.origX + (e.clientX - d.startX),
                  y: d.origY + (e.clientY - d.startY),
                });
              }}
              onPointerUp={() => {
                dragLensRef.current = null;
              }}
              onPointerCancel={() => {
                dragLensRef.current = null;
              }}
              style={{
                width: `${lensSize}px`,
                height: `${lensSize}px`,
                borderRadius: `${params.cornerRadius}px`,
                transform: `translate3d(${lensPos.x}px, ${lensPos.y}px, 0)`,
              }}
              className="flex cursor-grab flex-col items-center justify-center active:cursor-grabbing touch-none"
            >
              <span
                className={`pointer-events-none rounded-full px-3 py-1 text-[11px] font-semibold tracking-wide uppercase backdrop-blur-sm ${
                  isLightWallpaper
                    ? 'bg-white/40 text-slate-900/80'
                    : 'bg-black/25 text-white/90'
                }`}
              >
                Перетащи линзу
              </span>
            </div>
          </div>
        )}

        {page === 'buttons' && (
          <div className="pointer-events-auto flex flex-col items-center gap-4">
            <button
              ref={registerRef('btn-transparent')}
              type="button"
              {...makeElasticHandlers('btn-transparent')}
              className={`relative h-12 min-w-[260px] cursor-grab active:cursor-grabbing touch-none rounded-full px-6 text-[15px] font-medium will-change-transform ${fgClass}`}
            >
              Transparent Liquid Button
            </button>
            <button
              ref={registerRef('btn-surface')}
              type="button"
              {...makeElasticHandlers('btn-surface')}
              className={`relative h-12 min-w-[260px] cursor-grab active:cursor-grabbing touch-none rounded-full px-6 text-[15px] font-medium will-change-transform ${fgClass}`}
            >
              Surface Liquid Button
            </button>
            <button
              ref={registerRef('btn-blue')}
              type="button"
              {...makeElasticHandlers('btn-blue')}
              className="relative h-12 min-w-[260px] cursor-grab active:cursor-grabbing touch-none rounded-full px-6 text-[15px] font-semibold text-white will-change-transform"
            >
              Tinted Liquid Button
            </button>
            <button
              ref={registerRef('btn-custom')}
              type="button"
              {...makeElasticHandlers('btn-custom')}
              className="relative h-12 min-w-[260px] cursor-grab active:cursor-grabbing touch-none rounded-full px-6 text-[15px] font-semibold text-white will-change-transform"
            >
              {params.buttonLabel || 'Tinted Liquid Button'}
            </button>
            <span
              className={`pointer-events-none mt-1 rounded-full px-3 py-1 text-[11px] font-medium backdrop-blur-sm ${
                isLightWallpaper
                  ? 'bg-white/40 text-slate-900/75'
                  : 'bg-black/30 text-white/80'
              }`}
            >
              Зажми кнопку и двигай в любую сторону
            </span>
          </div>
        )}

        {page === 'toggle' && (
          <div className="pointer-events-auto flex flex-col items-center gap-4">
            <button
              type="button"
              role="switch"
              aria-checked={toggleOn}
              onClick={() => {
                setToggleOn((v) => !v);
                triggerHaptic('selection');
              }}
              onPointerDown={() => setToggleDragging(true)}
              onPointerUp={() => setToggleDragging(false)}
              onPointerCancel={() => setToggleDragging(false)}
              onPointerLeave={() => setToggleDragging(false)}
              style={{
                width: '128px',
                height: '56px',
                background: toggleOn ? '#34C759' : 'rgba(120,120,128,0.36)',
              }}
              className="relative rounded-full p-1 transition-colors duration-250 cursor-pointer"
            >
              <span
                ref={registerRef('toggle-thumb')}
                style={{
                  width: toggleDragging ? '86px' : '74px',
                  height: toggleDragging ? '62px' : '48px',
                  top: '50%',
                  left: toggleOn ? 'calc(100% - 4px)' : '4px',
                  transform: `translate(${toggleOn ? '-100%' : '0%'}, -50%)`,
                }}
                className="pointer-events-none absolute rounded-full transition-all duration-260 ease-[cubic-bezier(0.22,1.35,0.36,1)]"
              />
            </button>
            <span className={`text-[13px] font-medium opacity-80 ${fgClass}`}>
              {toggleOn ? 'Включено' : 'Выключено'} — нажми и удерживай для линзы
            </span>
          </div>
        )}

        {page === 'slider' && (
          <div className="pointer-events-auto flex w-[min(360px,calc(100vw-48px))] flex-col items-center gap-4">
            <div
              ref={sliderTrackRef}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setSliderDragging(true);
                updateSliderFromPointer(e.clientX);
              }}
              onPointerMove={(e) => {
                if (!sliderDragging) return;
                updateSliderFromPointer(e.clientX);
              }}
              onPointerUp={() => setSliderDragging(false)}
              onPointerCancel={() => setSliderDragging(false)}
              className="relative flex h-14 w-full cursor-pointer items-center touch-none"
            >
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/30 backdrop-blur-md">
                <div
                  className="h-full rounded-full bg-[#0088FF]"
                  style={{ width: `${sliderVal * 100}%` }}
                />
              </div>
              <div
                ref={registerRef('slider-thumb')}
                style={{
                  left: `${sliderVal * 100}%`,
                  width: sliderDragging ? '76px' : '54px',
                  height: sliderDragging ? '52px' : '34px',
                  transform: 'translate(-50%, -50%)',
                }}
                className="pointer-events-none absolute top-1/2 rounded-full transition-[width,height] duration-200 ease-[cubic-bezier(0.22,1.35,0.36,1)]"
              />
            </div>
            <span className={`font-mono-num text-[14px] font-semibold ${fgClass}`}>
              {Math.round(sliderVal * 100)}%
            </span>
          </div>
        )}

        {page === 'tabs' && (
          <div className="pointer-events-auto relative flex w-[min(360px,calc(100vw-40px))] flex-col items-center gap-6">
            <div
              ref={registerRef('tab-bar')}
              className="relative flex h-16 w-full items-center rounded-full p-1"
            >
              <div
                ref={registerRef('tab-indicator')}
                style={{
                  width: `calc((100% - 8px) / ${tabCount})`,
                  transform: `translateX(${activeTab * 100}%)`,
                }}
                className="pointer-events-none absolute top-1 bottom-1 left-1 rounded-full transition-transform duration-320 ease-[cubic-bezier(0.22,1.35,0.36,1)]"
              />
              {[
                { label: 'Home', Icon: Home },
                { label: 'Search', Icon: Search },
                { label: 'Settings', Icon: Settings },
              ].map(({ label, Icon }, idx) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    setActiveTab(idx);
                    triggerHaptic('selection');
                  }}
                  className={`relative z-10 flex h-full flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                    activeTab === idx ? 'text-white' : 'text-white/70 hover:text-white/90'
                  }`}
                >
                  <Icon className="h-5 w-5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {page === 'dialog' && (
          <div className="pointer-events-auto flex flex-col items-center gap-4">
            <div
              ref={registerRef('dialog-card')}
              className={`w-[min(336px,calc(100vw-48px))] rounded-[40px] p-6 text-left ${
                dialogDark ? 'text-white' : 'text-slate-900'
              }`}
            >
              <h2 className="text-[22px] font-semibold tracking-tight">Liquid Glass Dialog</h2>
              <p className="mt-2 text-[14.5px] leading-snug opacity-75">
                Реальное преломление по формулам Kyant0/AndroidLiquidGlass с адаптацией яркости и
                цветового контраста фона.
              </p>
              <div className="mt-6 flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setDialogDark((v) => !v)}
                  className={`h-11 flex-1 rounded-full text-[14.5px] font-medium transition active:scale-[1.04] cursor-pointer ${
                    dialogDark ? 'bg-white/14 text-white' : 'bg-black/8 text-slate-900'
                  }`}
                >
                  {dialogDark ? 'Светлая' : 'Тёмная'}
                </button>
                <button
                  type="button"
                  onClick={() => flashNotice('Подтверждено')}
                  className="h-11 flex-1 rounded-full bg-[#0088FF] text-[14.5px] font-semibold text-white transition active:scale-[1.04] cursor-pointer"
                >
                  Готово
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Wallpaper Strip */}
      <div className="absolute bottom-3 left-3 z-20 flex max-w-[calc(100vw-24px)] items-center gap-1 overflow-x-auto rounded-full border border-white/22 bg-black/42 p-1 backdrop-blur-xl">
        {WALLPAPERS.map((wp) => (
          <button
            key={wp.id}
            type="button"
            onClick={() => setWallpaper(wp.id)}
            className={`flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium text-white transition cursor-pointer ${
              wallpaper === wp.id ? 'bg-white/24' : 'hover:bg-white/12'
            }`}
          >
            <span
              className="h-3.5 w-3.5 rounded-full border border-white/35"
              style={{ background: wp.swatch }}
            />
            <span>{wp.label}</span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => bgUploadRef.current?.click()}
          title="Загрузить свои обои"
          className="flex h-7 shrink-0 items-center gap-1 rounded-full border border-white/20 bg-white/10 px-2.5 text-[11.5px] font-medium text-white hover:bg-white/20 cursor-pointer"
        >
          <ImagePlus className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Фото</span>
        </button>
      </div>

      {/* Collapsible Shader Control Sheet */}
      {panelOpen && (
        <aside className="absolute top-14 right-3 bottom-14 z-20 flex w-[min(308px,calc(100vw-24px))] flex-col overflow-hidden rounded-[26px] border border-white/20 bg-[#0b0e16]/76 text-white shadow-2xl backdrop-blur-2xl">
          <div className="flex items-center justify-between border-b border-white/12 px-4 py-2.5">
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-sky-300" />
              <span className="text-[12.5px] font-semibold">Kyant0 / Backdrop</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => jsonImportRef.current?.click()}
                title="Открыть JSON"
                className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20 cursor-pointer"
              >
                <Upload className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setParams(DEFAULT_PARAMS);
                  setLensPos({ x: 0, y: -32 });
                  setLensSize(256);
                  flashNotice('Сброшено');
                }}
                title="Сброс"
                className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => setPanelOpen(false)}
                className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="flex-1 space-y-3.5 overflow-y-auto px-4 py-3">
            <div className="space-y-2.5">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/45">
                Lens Shader
              </div>
              <GlassSliderRow
                label="Refraction Height"
                value={params.refractionHeight}
                min={4}
                max={64}
                unit="dp"
                onChange={(v) => updateParam('refractionHeight', v)}
              />
              <GlassSliderRow
                label="Refraction Amount"
                value={params.refractionAmount}
                min={0}
                max={96}
                unit="dp"
                onChange={(v) => updateParam('refractionAmount', v)}
              />
              <GlassSliderRow
                label="Depth Effect"
                value={params.depthEffect}
                min={0}
                max={1}
                step={0.05}
                onChange={(v) => updateParam('depthEffect', v)}
              />
              <GlassSliderRow
                label="Chromatic Aberration"
                value={params.chromaticAberration}
                min={0}
                max={2}
                step={0.05}
                onChange={(v) => updateParam('chromaticAberration', v)}
              />
            </div>

            <div className="space-y-2.5 border-t border-white/10 pt-3">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/45">
                Blur & ColorControls
              </div>
              <GlassSliderRow
                label="Blur Radius"
                value={params.blur}
                min={0}
                max={28}
                step={0.5}
                unit="dp"
                onChange={(v) => updateParam('blur', v)}
              />
              <GlassSliderRow
                label="Vibrancy / Saturation"
                value={params.saturation}
                min={0.5}
                max={2.4}
                step={0.05}
                onChange={(v) => updateParam('saturation', v)}
              />
              <GlassSliderRow
                label="Brightness"
                value={params.brightness}
                min={-0.35}
                max={0.35}
                step={0.02}
                onChange={(v) => updateParam('brightness', v)}
              />
              <GlassSliderRow
                label="Contrast"
                value={params.contrast}
                min={0.7}
                max={1.5}
                step={0.02}
                onChange={(v) => updateParam('contrast', v)}
              />
              <GlassSliderRow
                label="Surface Alpha"
                value={params.surfaceAlpha}
                min={0}
                max={0.65}
                step={0.02}
                onChange={(v) => updateParam('surfaceAlpha', v)}
              />
            </div>

            <div className="space-y-2.5 border-t border-white/10 pt-3">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/45">
                Shape & Highlight
              </div>
              <GlassSliderRow
                label="Corner Radius"
                value={params.cornerRadius}
                min={0}
                max={128}
                unit="dp"
                onChange={(v) => updateParam('cornerRadius', v)}
              />
              {page === 'playground' && (
                <GlassSliderRow
                  label="Lens Size"
                  value={lensSize}
                  min={140}
                  max={360}
                  unit="px"
                  onChange={setLensSize}
                />
              )}
              <div className="grid grid-cols-4 gap-1 rounded-xl border border-white/12 bg-white/[0.06] p-0.5">
                {(
                  [
                    [0, 'Off'],
                    [1, 'Def'],
                    [2, 'Amb'],
                    [3, 'Plain'],
                  ] as Array<[HighlightModeId, string]>
                ).map(([m, txt]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => updateParam('highlightMode', m)}
                    className={`h-6 rounded-lg text-[10.5px] font-semibold transition cursor-pointer ${
                      params.highlightMode === m ? 'bg-white text-slate-900' : 'text-white/65'
                    }`}
                  >
                    {txt}
                  </button>
                ))}
              </div>
              <GlassSliderRow
                label="Highlight Alpha"
                value={params.highlightAlpha}
                min={0}
                max={1}
                step={0.05}
                onChange={(v) => updateParam('highlightAlpha', v)}
              />
              <GlassSliderRow
                label="Highlight Angle"
                value={params.highlightAngleDeg}
                min={0}
                max={360}
                step={5}
                unit="°"
                onChange={(v) => updateParam('highlightAngleDeg', v)}
              />
              <GlassSliderRow
                label="Shadow Alpha"
                value={params.shadowAlpha}
                min={0}
                max={0.75}
                step={0.02}
                onChange={(v) => updateParam('shadowAlpha', v)}
              />
            </div>

            {page === 'buttons' && (
              <div className="space-y-2.5 border-t border-white/10 pt-3">
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/45">
                  Custom Button
                </div>
                <input
                  type="text"
                  value={params.buttonLabel}
                  onChange={(e) => updateParam('buttonLabel', e.target.value)}
                  className="h-8 w-full rounded-xl border border-white/14 bg-white/[0.06] px-2.5 text-[12.5px] text-white outline-none focus:border-[#0a84ff]"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] text-white/75">Tint Color</span>
                  <input
                    type="color"
                    value={params.customTint}
                    onChange={(e) => updateParam('customTint', e.target.value)}
                    className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                </div>
                <GlassSliderRow
                  label="Tint Alpha"
                  value={params.customTintAlpha}
                  min={0.1}
                  max={0.95}
                  step={0.05}
                  onChange={(v) => updateParam('customTintAlpha', v)}
                />
              </div>
            )}
          </div>
        </aside>
      )}

      {/* Export / Save File Modal */}
      {exportOpen && (
        <div
          onClick={() => setExportOpen(false)}
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4 backdrop-blur-md"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[82vh] w-full max-w-[540px] flex-col overflow-hidden rounded-[28px] border border-white/18 bg-[#0e1118]/95 text-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/12 px-5 py-3.5">
              <span className="text-[15px] font-semibold">Экспорт файла / кода</span>
              <button
                type="button"
                onClick={() => setExportOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 px-5 pt-3">
              <div className="flex items-center gap-1 rounded-xl border border-white/12 bg-white/[0.05] p-0.5">
                {(['kotlin', 'glsl', 'json'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setExportTab(t)}
                    className={`h-7 rounded-lg px-3 text-[11.5px] font-semibold uppercase transition cursor-pointer ${
                      exportTab === t ? 'bg-white text-slate-900' : 'text-white/65 hover:text-white'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(exportContent);
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1600);
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-white/12 px-3 text-[12px] font-medium text-white hover:bg-white/20 cursor-pointer"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied ? 'Готово' : 'Копировать'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    downloadBlob(exportContent, `android-liquid-glass.${exportExt}`);
                    flashNotice(`Сохранено: android-liquid-glass.${exportExt}`);
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-[#0a84ff] px-3 text-[12px] font-semibold text-white hover:bg-[#0a84ff]/90 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>.{exportExt}</span>
                </button>
              </div>
            </div>
            <pre className="m-5 mt-3 flex-1 overflow-auto rounded-2xl border border-white/10 bg-[#07090e] p-3.5 font-mono-num text-[11.5px] leading-relaxed text-sky-200 select-text">
              <code>{exportContent}</code>
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};

export default AndroidLiquidGlassCatalog;
