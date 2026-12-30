export type WallpaperId = 'bloom' | 'dunes' | 'ribbons' | 'editorial' | 'night' | 'custom';

export interface WallpaperMeta {
  id: WallpaperId;
  label: string;
  swatch: string;
  isLight: boolean;
}

export const WALLPAPERS: WallpaperMeta[] = [
  {
    id: 'bloom',
    label: 'Bloom',
    swatch: 'linear-gradient(135deg, #f472b6, #38bdf8, #fde047)',
    isLight: true,
  },
  {
    id: 'dunes',
    label: 'Dunes',
    swatch: 'linear-gradient(135deg, #fb923c, #f43f5e, #312e81)',
    isLight: false,
  },
  {
    id: 'ribbons',
    label: 'Ribbons',
    swatch: 'linear-gradient(135deg, #10b981, #0ea5e9, #a855f7)',
    isLight: false,
  },
  {
    id: 'editorial',
    label: 'Editorial',
    swatch: 'linear-gradient(135deg, #f8fafc, #cbd5e1, #0ea5e9)',
    isLight: true,
  },
  {
    id: 'night',
    label: 'Aurora',
    swatch: 'linear-gradient(135deg, #090d1a, #1d4ed8, #ec4899)',
    isLight: false,
  },
];

/**
 * Generates high-contrast, detailed procedural artwork onto an offscreen canvas
 * so Kyant0's WebGL2 SDF lens refraction and 7-band chromatic dispersion read clearly.
 */
export function renderWallpaperCanvas(
  id: WallpaperId,
  width: number,
  height: number,
  customImg?: HTMLImageElement | null
): HTMLCanvasElement {
  const w = Math.max(512, Math.min(2048, Math.round(width)));
  const h = Math.max(512, Math.min(2048, Math.round(height)));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  if (id === 'custom' && customImg && customImg.naturalWidth > 0) {
    const scale = Math.max(w / customImg.naturalWidth, h / customImg.naturalHeight);
    const dw = customImg.naturalWidth * scale;
    const dh = customImg.naturalHeight * scale;
    ctx.drawImage(customImg, (w - dw) / 2, (h - dh) / 2, dw, dh);
    return canvas;
  }

  if (id === 'bloom') {
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#eef7ff');
    bg.addColorStop(0.5, '#fff1f7');
    bg.addColorStop(1, '#e8f5ff');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Rich botanical color blooms & petals
    const orbs = [
      [0.18, 0.22, 0.34, '#38bdf8', '#0284c7'],
      [0.82, 0.24, 0.32, '#f472b6', '#be185d'],
      [0.5, 0.48, 0.28, '#fde047', '#f59e0b'],
      [0.24, 0.78, 0.36, '#34d399', '#059669'],
      [0.78, 0.76, 0.35, '#a78bfa', '#6d28d9'],
    ] as const;

    for (const [ox, oy, or, c1, c2] of orbs) {
      const g = ctx.createRadialGradient(ox * w, oy * h, 0, ox * w, oy * h, or * Math.max(w, h));
      g.addColorStop(0, c1);
      g.addColorStop(0.65, c2 + '88');
      g.addColorStop(1, c2 + '00');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    // Crisp geometric ribbons & circles for sharp refraction edges
    ctx.save();
    for (let i = 0; i < 18; i++) {
      const cx = (0.1 + ((i * 37) % 80) / 100) * w;
      const cy = (0.1 + ((i * 53) % 80) / 100) * h;
      const r = (0.04 + (i % 5) * 0.025) * Math.min(w, h);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.42)' : 'rgba(15,23,42,0.14)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(255,255,255,0.72)' : 'rgba(14,165,233,0.45)';
      ctx.stroke();
    }
    ctx.restore();

    // Fine diagonal graphic stripes so lens bending is unmistakable
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    const step = Math.round(Math.min(w, h) / 16);
    for (let x = -h; x < w + h; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + h * 0.45, h);
      ctx.stroke();
    }
    ctx.restore();

    // Crisp editorial background typography behind the glass
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    ctx.font = `800 ${Math.round(Math.min(w, h) * 0.16)}px -apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LIQUID', w * 0.5, h * 0.34);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.fillText('GLASS', w * 0.5, h * 0.66);
    ctx.restore();
    return canvas;
  }

  if (id === 'dunes') {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#1e1b4b');
    sky.addColorStop(0.38, '#9d174d');
    sky.addColorStop(0.68, '#f97316');
    sky.addColorStop(1, '#fde68a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Sun disc
    const sunG = ctx.createRadialGradient(w * 0.5, h * 0.34, 0, w * 0.5, h * 0.34, Math.min(w, h) * 0.26);
    sunG.addColorStop(0, '#fffbeb');
    sunG.addColorStop(0.45, '#fbbf24cc');
    sunG.addColorStop(1, '#f9731600');
    ctx.fillStyle = sunG;
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.34, Math.min(w, h) * 0.26, 0, Math.PI * 2);
    ctx.fill();

    // Layered dunes with crisp ridges
    const layers = [
      { y: 0.48, amp: 0.09, freq: 1.8, phase: 0.3, color: '#7c2d12', ridge: '#fb923c' },
      { y: 0.59, amp: 0.08, freq: 2.3, phase: 1.9, color: '#9a3412', ridge: '#fdba74' },
      { y: 0.71, amp: 0.075, freq: 1.6, phase: 3.1, color: '#431407', ridge: '#f97316' },
      { y: 0.84, amp: 0.06, freq: 2.6, phase: 0.8, color: '#1c0a04', ridge: '#fbbf24' },
    ];
    for (const l of layers) {
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 8) {
        const y = h * l.y + Math.sin((x / w) * Math.PI * l.freq + l.phase) * h * l.amp;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = l.color;
      ctx.fill();
      ctx.strokeStyle = l.ridge;
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(255,251,235,0.28)';
    ctx.font = `700 ${Math.round(Math.min(w, h) * 0.14)}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('26.0', w * 0.5, h * 0.22);
    return canvas;
  }

  if (id === 'ribbons') {
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#04121d');
    bg.addColorStop(0.5, '#0b1e38');
    bg.addColorStop(1, '#1a0f36');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const colors = ['#10b981', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899', '#f59e0b'];
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.beginPath();
      const baseY = h * (0.14 + i * 0.145);
      for (let x = -40; x <= w + 40; x += 12) {
        const y =
          baseY +
          Math.sin((x / w) * Math.PI * 2.4 + i * 0.9) * h * 0.08 +
          Math.cos((x / w) * Math.PI * 1.3 - i * 0.6) * h * 0.04;
        if (x === -40) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.lineWidth = Math.max(24, Math.min(w, h) * 0.075);
      ctx.strokeStyle = colors[i];
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.85;
      ctx.stroke();

      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.stroke();
      ctx.restore();
    }
    return canvas;
  }

  if (id === 'editorial') {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, w, h);

    // High-contrast Swiss poster blocks + grid
    const blockSize = Math.round(Math.min(w, h) / 10);
    ctx.strokeStyle = 'rgba(15,23,42,0.12)';
    ctx.lineWidth = 1.5;
    for (let x = 0; x <= w; x += blockSize) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y <= h; y += blockSize) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const blocks = [
      [0.08, 0.14, 0.28, 0.34, '#0284c7'],
      [0.64, 0.12, 0.28, 0.24, '#f43f5e'],
      [0.32, 0.34, 0.36, 0.32, '#111827'],
      [0.12, 0.62, 0.24, 0.26, '#f59e0b'],
      [0.62, 0.56, 0.3, 0.32, '#10b981'],
    ] as const;
    for (const [bx, by, bw, bh, col] of blocks) {
      ctx.fillStyle = col;
      ctx.fillRect(bx * w, by * h, bw * w, bh * h);
    }

    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.round(Math.min(w, h) * 0.08)}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('BACKDROP', w * 0.5, h * 0.5);

    ctx.fillStyle = '#0f172a';
    ctx.font = `700 ${Math.round(Math.min(w, h) * 0.045)}px ui-monospace, monospace`;
    ctx.fillText('SDF + DISPERSION + VIBRANCY', w * 0.5, h * 0.88);
    return canvas;
  }

  // night aurora
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#04060d');
  bg.addColorStop(0.5, '#091229');
  bg.addColorStop(1, '#140826');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const glows = [
    [0.24, 0.26, 0.42, '#0ea5e9'],
    [0.76, 0.28, 0.38, '#ec4899'],
    [0.5, 0.68, 0.44, '#6366f1'],
    [0.22, 0.78, 0.3, '#10b981'],
  ] as const;
  for (const [gx, gy, gr, col] of glows) {
    const g = ctx.createRadialGradient(gx * w, gy * h, 0, gx * w, gy * h, gr * Math.max(w, h));
    g.addColorStop(0, col + 'dd');
    g.addColorStop(0.55, col + '33');
    g.addColorStop(1, col + '00');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  // Crisp stars + orbital rings for refraction clarity
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 2;
  for (let i = 1; i <= 5; i++) {
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, Math.min(w, h) * 0.09 * i, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < 65; i++) {
    const sx = ((i * 73 + 17) % 100) * 0.01 * w;
    const sy = ((i * 41 + 9) % 100) * 0.01 * h;
    ctx.beginPath();
    ctx.arc(sx, sy, (i % 3) + 0.8, 0, Math.PI * 2);
    ctx.fill();
  }
  return canvas;
}
