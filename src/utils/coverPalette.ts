export type RGB = [number, number, number];

export interface CoverPalette {
  /** Vivid main accent for the glow outer band, ring, and EQ midpoint */
  primary: RGB;
  /** Brighter harmonious companion for glow center & radial depth */
  secondary: RGB;
  /** Crisp luminous tip/border highlight tinted to match the cover */
  highlight: RGB;
  /** Secondary shockwave ring color (soft light tint of cover hue) */
  ringSecondary: RGB;
  /** Base tint for the EQ bar gradient start */
  barBase: RGB;
  /** Outer cover button rim tint */
  border: RGB;
  /** Deeper, high-contrast primary for light themes (white-glass / white-optimized) */
  accentLight: RGB;
  /** Deeper secondary tone for light themes */
  secondaryLight: RGB;
  /** True when the image is predominantly grayscale / black & white */
  isMonochrome: boolean;
}

export const DEFAULT_COVER_PALETTE: CoverPalette = {
  primary: [56, 189, 248],
  secondary: [125, 211, 252],
  highlight: [224, 242, 254],
  ringSecondary: [240, 249, 255],
  barBase: [255, 255, 255],
  border: [186, 230, 253],
  accentLight: [14, 165, 233],
  secondaryLight: [56, 189, 248],
  isMonochrome: false,
};

const MAX_CACHE_ENTRIES = 200;
const SAMPLE_SIZE = 64;
const HUE_BINS = 24; // 15 deg per bucket

const paletteCache = new Map<string, CoverPalette>();
const inFlightCache = new Map<string, Promise<CoverPalette | null>>();

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function wrapHue(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

function hueDistance(a: number, b: number): number {
  const diff = Math.abs(wrapHue(a) - wrapHue(b));
  return diff > 180 ? 360 - diff : diff;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) * 0.5;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }
  return [h * 60, s, l];
}

function hue2rgb(p: number, q: number, t: number): number {
  let tt = t;
  if (tt < 0) tt += 1;
  if (tt > 1) tt -= 1;
  if (tt < 1 / 6) return p + (q - p) * 6 * tt;
  if (tt < 1 / 2) return q;
  if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
  return p;
}

function hslToRgb(h: number, s: number, l: number): RGB {
  const hh = wrapHue(h) / 360;
  const ss = clamp(s, 0, 1);
  const ll = clamp(l, 0, 1);
  if (ss === 0) {
    const v = Math.round(ll * 255);
    return [v, v, v];
  }
  const q = ll < 0.5 ? ll * (1 + ss) : ll + ss - ll * ss;
  const p = 2 * ll - q;
  return [
    Math.round(hue2rgb(p, q, hh + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, hh) * 255),
    Math.round(hue2rgb(p, q, hh - 1 / 3) * 255),
  ];
}

function lightThemeLuminanceCap(hue: number): number {
  // Yellow/green/cyan appear perceptually much brighter than blue/violet/red at the same HSL lightness.
  const h = wrapHue(hue);
  if (h >= 38 && h <= 80) return 0.38; // amber / yellow
  if (h > 80 && h <= 198) return 0.40; // green / teal / cyan
  return 0.46; // red / magenta / purple / blue
}

function buildChromaticPalette(
  primaryHue: number,
  primarySat: number,
  primaryLum: number,
  secondaryHue: number,
  secondarySat: number
): CoverPalette {
  const pSat = clamp(Math.max(primarySat, 0.58), 0.58, 0.94);
  const pLum = clamp(primaryLum, 0.50, 0.62);

  const sSat = clamp(Math.max(secondarySat, 0.56), 0.56, 0.92);
  const sLum = clamp(pLum + 0.12, 0.64, 0.76);

  const lightCap = lightThemeLuminanceCap(primaryHue);
  const secLightCap = lightThemeLuminanceCap(secondaryHue);

  return {
    primary: hslToRgb(primaryHue, pSat, pLum),
    secondary: hslToRgb(secondaryHue, sSat, sLum),
    highlight: hslToRgb(primaryHue, clamp(pSat * 0.85, 0.45, 0.9), 0.86),
    ringSecondary: hslToRgb(secondaryHue, clamp(sSat * 0.55, 0.32, 0.72), 0.91),
    barBase: hslToRgb(primaryHue, clamp(pSat * 0.25, 0.12, 0.35), 0.96),
    border: hslToRgb(primaryHue, clamp(pSat * 0.7, 0.42, 0.84), 0.76),
    accentLight: hslToRgb(primaryHue, clamp(pSat, 0.65, 0.95), lightCap),
    secondaryLight: hslToRgb(
      secondaryHue,
      clamp(sSat * 0.92, 0.58, 0.9),
      Math.min(0.54, secLightCap + 0.08)
    ),
    isMonochrome: false,
  };
}

function buildMonochromePalette(avgR: number, avgG: number, avgB: number): CoverPalette {
  // Preserve subtle warm/cool cast (e.g. sepia B&W vs cool graphite B&W)
  const [h, s] = rgbToHsl(avgR, avgG, avgB);
  const subtleSat = clamp(s * 0.7, 0, 0.14);
  return {
    primary: hslToRgb(h, subtleSat, 0.78),
    secondary: hslToRgb(h, subtleSat * 0.8, 0.88),
    highlight: hslToRgb(h, subtleSat * 0.5, 0.96),
    ringSecondary: hslToRgb(h, subtleSat * 0.4, 0.92),
    barBase: [255, 255, 255],
    border: hslToRgb(h, subtleSat * 0.6, 0.84),
    accentLight: hslToRgb(h, subtleSat, 0.36),
    secondaryLight: hslToRgb(h, subtleSat * 0.8, 0.52),
    isMonochrome: true,
  };
}

function storeCachedPalette(key: string, palette: CoverPalette): void {
  if (paletteCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = paletteCache.keys().next().value;
    if (oldestKey !== undefined) {
      paletteCache.delete(oldestKey);
    }
  }
  paletteCache.set(key, palette);
}

export function getCachedCoverPalette(url: string | null | undefined): CoverPalette | null {
  if (!url) return null;
  return paletteCache.get(url) ?? null;
}

export function rgbCss(rgb: RGB): string {
  return `${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}`;
}

function lerpRgb(a: RGB, b: RGB, t: number): RGB {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

export function lerpCoverPalette(from: CoverPalette, to: CoverPalette, t: number): CoverPalette {
  return {
    primary: lerpRgb(from.primary, to.primary, t),
    secondary: lerpRgb(from.secondary, to.secondary, t),
    highlight: lerpRgb(from.highlight, to.highlight, t),
    ringSecondary: lerpRgb(from.ringSecondary, to.ringSecondary, t),
    barBase: lerpRgb(from.barBase, to.barBase, t),
    border: lerpRgb(from.border, to.border, t),
    accentLight: lerpRgb(from.accentLight, to.accentLight, t),
    secondaryLight: lerpRgb(from.secondaryLight, to.secondaryLight, t),
    isMonochrome: t >= 0.5 ? to.isMonochrome : from.isMonochrome,
  };
}

function computePaletteFromImageData(data: Uint8ClampedArray): CoverPalette {
  const binScore = new Float64Array(HUE_BINS);
  const binWeight = new Float64Array(HUE_BINS);
  const binSin = new Float64Array(HUE_BINS);
  const binCos = new Float64Array(HUE_BINS);
  const binSatSum = new Float64Array(HUE_BINS);
  const binLumSum = new Float64Array(HUE_BINS);

  let totalWeight = 0;
  let chromaticWeight = 0;
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;

  const half = (SAMPLE_SIZE - 1) * 0.5;
  const invHalf = 1 / half;

  for (let y = 0; y < SAMPLE_SIZE; y++) {
    const dy = (y - half) * invHalf;
    for (let x = 0; x < SAMPLE_SIZE; x++) {
      const idx = (y * SAMPLE_SIZE + x) * 4;
      const alpha = data[idx + 3];
      if (alpha < 128) continue;

      const dx = (x - half) * invHalf;
      const dist = Math.sqrt(dx * dx + dy * dy);
      // Prioritize pixels inside the circular cover crop; soften outer corners
      const radialWeight = dist <= 1.0 ? 1.0 - dist * 0.22 : dist <= 1.15 ? 0.45 : 0.16;

      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];

      totalWeight += radialWeight;
      rSum += r * radialWeight;
      gSum += g * radialWeight;
      bSum += b * radialWeight;

      const [h, s, l] = rgbToHsl(r, g, b);
      // Keep moody dark hues and bright pastels too, while excluding pure black/white noise
      if (s < 0.12 || l < 0.05 || l > 0.94) continue;

      chromaticWeight += radialWeight;

      // Favor vibrant saturation and balanced mid-luminance so muddy dark tones don't dominate
      const satBoost = 0.35 + Math.pow(s, 1.15) * 1.9;
      const lumDelta = (l - 0.52) / 0.34;
      const lumSweetSpot = 0.22 + 0.78 * Math.exp(-lumDelta * lumDelta);
      const score = radialWeight * satBoost * lumSweetSpot;

      const bin = Math.floor(h / (360 / HUE_BINS)) % HUE_BINS;
      const rad = (h * Math.PI) / 180;
      binScore[bin] += score;
      binWeight[bin] += score;
      binSin[bin] += Math.sin(rad) * score;
      binCos[bin] += Math.cos(rad) * score;
      binSatSum[bin] += s * score;
      binLumSum[bin] += l * score;
    }
  }

  if (totalWeight <= 0) {
    return DEFAULT_COVER_PALETTE;
  }

  const avgR = rSum / totalWeight;
  const avgG = gSum / totalWeight;
  const avgB = bSum / totalWeight;

  // Monochrome / black-and-white album cover
  if (chromaticWeight / totalWeight < 0.075) {
    return buildMonochromePalette(avgR, avgG, avgB);
  }

  // Smooth bin scores across immediate neighbors so colors spanning a boundary win cleanly
  const smoothedScore = new Float64Array(HUE_BINS);
  let bestBin = 0;
  let bestSmoothed = -1;
  for (let i = 0; i < HUE_BINS; i++) {
    const prev = binScore[(i - 1 + HUE_BINS) % HUE_BINS];
    const next = binScore[(i + 1) % HUE_BINS];
    const val = binScore[i] + (prev + next) * 0.4;
    smoothedScore[i] = val;
    if (val > bestSmoothed) {
      bestSmoothed = val;
      bestBin = i;
    }
  }

  if (bestSmoothed <= 0) {
    return buildMonochromePalette(avgR, avgG, avgB);
  }

  const readBinCluster = (centerBin: number) => {
    let w = 0;
    let sin = 0;
    let cos = 0;
    let sat = 0;
    let lum = 0;
    for (let offset = -1; offset <= 1; offset++) {
      const idx = (centerBin + offset + HUE_BINS) % HUE_BINS;
      const bw = binWeight[idx];
      if (bw <= 0) continue;
      const factor = offset === 0 ? 1 : 0.55;
      w += bw * factor;
      sin += binSin[idx] * factor;
      cos += binCos[idx] * factor;
      sat += binSatSum[idx] * factor;
      lum += binLumSum[idx] * factor;
    }
    if (w <= 0) return {hue: 200, sat: 0.75, lum: 0.56};
    const hue = wrapHue((Math.atan2(sin, cos) * 180) / Math.PI);
    return {
      hue,
      sat: sat / w,
      lum: lum / w,
    };
  };

  const primary = readBinCluster(bestBin);

  // Pick a second distinct accent color if the cover has a strong secondary hue
  let secondBin = -1;
  let secondScore = -1;
  for (let i = 0; i < HUE_BINS; i++) {
    if (smoothedScore[i] <= 0) continue;
    const candidateHue = (i + 0.5) * (360 / HUE_BINS);
    if (hueDistance(primary.hue, candidateHue) < 35) continue;
    if (smoothedScore[i] > secondScore) {
      secondScore = smoothedScore[i];
      secondBin = i;
    }
  }

  let secondaryHue = wrapHue(primary.hue + 24);
  let secondarySat = primary.sat * 0.94;
  if (secondBin !== -1 && secondScore >= bestSmoothed * 0.22) {
    const sec = readBinCluster(secondBin);
    secondaryHue = sec.hue;
    secondarySat = sec.sat;
  }

  return buildChromaticPalette(
    primary.hue,
    primary.sat,
    primary.lum,
    secondaryHue,
    secondarySat
  );
}

export function extractCoverPaletteFromImage(
  img: HTMLImageElement,
  cacheKey?: string
): CoverPalette | null {
  if (!img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
    return null;
  }
  if (cacheKey) {
    const cached = paletteCache.get(cacheKey);
    if (cached) return cached;
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = SAMPLE_SIZE;
    canvas.height = SAMPLE_SIZE;
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    if (!ctx) return null;

    // Center-crop to square so aspect ratio letterboxing doesn't bias color sampling
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const side = Math.min(iw, ih);
    const sx = (iw - side) * 0.5;
    const sy = (ih - side) * 0.5;

    ctx.drawImage(img, sx, sy, side, side, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    const imageData = ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    const palette = computePaletteFromImageData(imageData.data);
    if (cacheKey) {
      storeCachedPalette(cacheKey, palette);
    }
    return palette;
  } catch {
    // Tainted canvas (CORS blocked) or security error
    return null;
  }
}

function isSameOriginOrLocalUrl(url: string): boolean {
  if (url.startsWith('blob:') || url.startsWith('data:')) return true;
  try {
    const parsed = new URL(url, window.location.href);
    return parsed.origin === window.location.origin;
  } catch {
    return false;
  }
}

export function extractCoverPalette(url: string): Promise<CoverPalette | null> {
  if (!url || typeof window === 'undefined') {
    return Promise.resolve(null);
  }
  const cached = paletteCache.get(url);
  if (cached) {
    return Promise.resolve(cached);
  }
  const existing = inFlightCache.get(url);
  if (existing) {
    return existing;
  }

  const promise = new Promise<CoverPalette | null>((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    if (!isSameOriginOrLocalUrl(url)) {
      img.crossOrigin = 'anonymous';
    }
    let settled = false;
    const finish = (result: CoverPalette | null) => {
      if (settled) return;
      settled = true;
      inFlightCache.delete(url);
      resolve(result);
    };

    const timeout = window.setTimeout(() => finish(null), 6000);

    img.onload = () => {
      window.clearTimeout(timeout);
      const palette = extractCoverPaletteFromImage(img, url);
      finish(palette);
    };
    img.onerror = () => {
      window.clearTimeout(timeout);
      finish(null);
    };
    img.src = url;
  });

  inFlightCache.set(url, promise);
  return promise;
}
