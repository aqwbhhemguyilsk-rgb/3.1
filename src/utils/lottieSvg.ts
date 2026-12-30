import lottie, {type AnimationItem} from 'lottie-web';

function cloneAnimationData<T extends object>(data: T): T {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(data);
    } catch {
      // fall through to JSON clone
    }
  }
  return JSON.parse(JSON.stringify(data)) as T;
}

/**
 * Serializes a lottie-web SVG element into a standalone data:image/svg+xml URL.
 *
 * Strips any page/hash prefix inside url(...) references (lottie-web emits
 * url("<location.href>#id")) so gradients, opacity masks, clipPaths, and filters
 * resolve cleanly inside the isolated <img> SVG document.
 */
export function serializeLottieSvgToDataUrl(
  svg: SVGSVGElement | null | undefined,
  fallbackWidth?: number,
  fallbackHeight?: number
): string | null {
  if (!svg || typeof XMLSerializer === 'undefined') return null;

  try {
    const clone = svg.cloneNode(true) as SVGSVGElement;

    if (!clone.getAttribute('xmlns')) {
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
    if (!clone.getAttribute('xmlns:xlink')) {
      clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
    }

    const viewBox = clone.getAttribute('viewBox');
    let vbW = fallbackWidth;
    let vbH = fallbackHeight;
    if (viewBox) {
      const parts = viewBox
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
        vbW = parts[2];
        vbH = parts[3];
      }
    }

    if (!clone.getAttribute('width') && vbW && vbW > 0) {
      clone.setAttribute('width', String(vbW));
    }
    if (!clone.getAttribute('height') && vbH && vbH > 0) {
      clone.setAttribute('height', String(vbH));
    }

    if (!clone.getAttribute('preserveAspectRatio')) {
      clone.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    }

    // Remove inline layout/GPU hints meant for the live HTML host container
    clone.style.removeProperty('transform');
    clone.style.removeProperty('content-visibility');

    const rawXml = new XMLSerializer().serializeToString(clone);
    if (!rawXml || !rawXml.includes('<svg')) return null;

    // Normalize url("https://host/path#__lottie_element_12") -> url(#__lottie_element_12)
    const normalizedXml = rawXml.replace(
      /url\(\s*(['"]?)[^)'"]*#([^)'"]+)\1\s*\)/g,
      'url(#$2)'
    );

    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(normalizedXml)}`;
  } catch {
    return null;
  }
}

export interface RenderLottieFrameOptions {
  /** Exact frame index, or a function receiving totalFrames (>= 1). Defaults to 0. */
  frame?: number | ((totalFrames: number) => number);
  width?: number;
  height?: number;
}

/**
 * Renders a single frame of a Telegram .tgs Lottie JSON using lottie-web's SVG renderer
 * and returns a self-contained data:image/svg+xml URL.
 *
 * Unlike lottie-web's canvas renderer (which ignores non-collapsible gradient opacity
 * stops and turns soft white glossy highlights opaque), the SVG renderer builds proper
 * opacity <mask> elements and handles track mattes/blending accurately.
 */
export function renderLottieFrameToDataUrl(
  data: object,
  options: RenderLottieFrameOptions = {}
): string | null {
  if (typeof document === 'undefined' || !data) return null;

  const width = options.width ?? 128;
  const height = options.height ?? 128;

  let anim: AnimationItem | null = null;
  let host: HTMLDivElement | null = null;

  try {
    host = document.createElement('div');
    host.style.position = 'fixed';
    host.style.left = '-9999px';
    host.style.top = '-9999px';
    host.style.width = `${width}px`;
    host.style.height = `${height}px`;
    host.style.pointerEvents = 'none';
    host.style.opacity = '0';
    document.body.appendChild(host);

    anim = lottie.loadAnimation({
      container: host,
      renderer: 'svg',
      loop: false,
      autoplay: false,
      animationData: cloneAnimationData(data),
      rendererSettings: {
        preserveAspectRatio: 'xMidYMid meet',
        progressiveLoad: false,
      },
    });

    const totalFrames = Math.max(1, Number(anim.totalFrames) || 1);
    const targetFrame =
      typeof options.frame === 'function'
        ? options.frame(totalFrames)
        : (options.frame ?? 0);

    anim.goToAndStop(Math.max(0, targetFrame), true);

    const svg = host.querySelector('svg');
    return serializeLottieSvgToDataUrl(svg, width, height);
  } catch {
    return null;
  } finally {
    try {
      anim?.destroy();
    } catch {
      // ignore
    }
    host?.remove();
  }
}
