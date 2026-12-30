/**
 * One-shot idle GPU compositor warm-up.
 *
 * On first launch (especially in Android WebView / Chromium), the first tap on a
 * frosted-glass modal, liquid metaball menu, or spring button stalls for 150-400ms
 * while the browser compiles backdrop-filter, clip-path: path(), SVG, and filter
 * shaders for the very first time.
 *
 * Mounting tiny non-culled primitives behind the app (z-index: -1, opacity: 0.004)
 * for ~240ms during idle time right after the splash clears compiles those pipelines
 * silently with zero visible UI change and zero ongoing memory/GPU cost.
 */

let warmedUp = false;

function scheduleIdle(cb: () => void): void {
  if (typeof window === 'undefined') return;
  const ric = (
    window as Window & {
      requestIdleCallback?: (fn: () => void, opts?: {timeout: number}) => number;
    }
  ).requestIdleCallback;
  if (typeof ric === 'function') {
    ric(cb, {timeout: 900});
  } else {
    window.setTimeout(cb, 120);
  }
}

export function scheduleAnimationWarmup(): void {
  if (warmedUp || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    return;
  }
  warmedUp = true;

  // Run after initial app paint & boot splash fade-out so startup stays instant.
  window.setTimeout(() => {
    scheduleIdle(() => {
      const body = document.body;
      if (!body) return;

      const host = document.createElement('div');
      host.setAttribute('aria-hidden', 'true');
      host.dataset.lunaWarmup = '1';
      host.style.cssText =
        'position:fixed;left:0;top:0;width:48px;height:48px;overflow:hidden;' +
        'pointer-events:none;z-index:-1;opacity:0.004;contain:strict;';

      const glassSpecs = [
        'backdrop-filter:blur(10px) saturate(135%);-webkit-backdrop-filter:blur(10px) saturate(135%);background:rgba(255,255,255,0.08);',
        'backdrop-filter:blur(18px) saturate(160%);-webkit-backdrop-filter:blur(18px) saturate(160%);background:rgba(20,24,34,0.35);',
        'backdrop-filter:blur(28px) saturate(150%);-webkit-backdrop-filter:blur(28px) saturate(150%);background:rgba(14,18,28,0.45);',
      ];
      for (const spec of glassSpecs) {
        const el = document.createElement('div');
        el.style.cssText =
          `position:absolute;left:0;top:0;width:24px;height:24px;border-radius:12px;` +
          `transform:translate3d(1px,1px,0) scale(1.03);will-change:transform,opacity;${spec}`;
        host.appendChild(el);
      }

      // Warm liquidFlowMenu SVG path & clip-path shaders (both nonzero & evenodd)
      const clipPane = document.createElement('div');
      clipPane.style.cssText =
        'position:absolute;left:0;top:0;width:24px;height:24px;background:rgba(255,255,255,0.12);' +
        'clip-path:path("M0 0H20V20H0Z");-webkit-clip-path:path("M0 0H20V20H0Z");' +
        'filter:blur(4px);transform:translate3d(0,0,0) scale(1.02);';
      host.appendChild(clipPane);

      const clipCast = document.createElement('div');
      clipCast.style.cssText =
        'position:absolute;left:0;top:0;width:24px;height:24px;background:rgba(0,0,0,0.2);' +
        'clip-path:path(evenodd,"M0 0H24V24H0ZM2 2H22V22H2Z");' +
        '-webkit-clip-path:path(evenodd,"M0 0H24V24H0ZM2 2H22V22H2Z");';
      host.appendChild(clipCast);

      const svgNs = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNs, 'svg');
      svg.setAttribute('width', '24');
      svg.setAttribute('height', '24');
      svg.setAttribute('viewBox', '0 0 24 24');
      const path = document.createElementNS(svgNs, 'path');
      path.setAttribute('d', 'M4 4H20V20H4Z');
      path.setAttribute('fill', 'rgba(255,255,255,0.1)');
      path.setAttribute('stroke', 'rgba(255,255,255,0.2)');
      svg.appendChild(path);
      host.appendChild(svg);

      // Warm keyframe animation tracks used by modals, backdrops, and menus
      const keyframes = ['modalScaleIn', 'backdropFadeIn', 'menu-in', 'menu-in-up', 'ctx-menu-in'];
      for (const kf of keyframes) {
        const animNode = document.createElement('div');
        animNode.style.cssText =
          `position:absolute;left:0;top:0;width:12px;height:12px;` +
          `animation:${kf} 80ms linear both;`;
        host.appendChild(animNode);
      }

      body.appendChild(host);

      // Force one synchronous style flush so WebView queues shader compilation now,
      // then remove completely after a couple of compositor frames.
      void host.offsetWidth;
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          window.setTimeout(() => {
            host.remove();
          }, 240);
        });
      });
    });
  }, 520);
}
