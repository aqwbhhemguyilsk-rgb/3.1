import React, {useEffect, useRef} from 'react';
import {
  cancelLiquidBall,
  clamp,
  createLiquidBall,
  createSpring,
  rubber,
  SLIDER_CONFIG,
  wakeLiquidBall,
  type LiquidBallInstance,
  type LiquidSpring,
} from '../utils/liquidControls';

interface ToggleSwitchProps {
  checked: boolean;
  label?: string;
}

/**
 * Liquid-glass spring-physics switch (ported from toggle_fc20d44e.html).
 * Works seamlessly inside existing full-row interactive buttons while also
 * animating squash/stretch, lens refraction, and glass press states.
 */
export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({checked, label}) => {
  const elRef = useRef<HTMLSpanElement>(null);
  const ballRef = useRef<LiquidBallInstance | null>(null);
  const prevCheckedRef = useRef<boolean>(checked);

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;

    const b = createLiquidBall(el, checked ? 1 : 0, {
      off: 22,
      on: 22,
      pressed: 32,
      force: 380,
      soft: 0.8,
      glass: 1,
      stretch: 0.15,
      wide: 1.46,
      track: 56,
      way: 22,
    });
    b.way = 22;
    b.start = (56 - 22) / 2;
    b.paint();
    ballRef.current = b;

    const onDown = () => {
      b.press();
      wakeLiquidBall(b);
    };

    // Listen on parent row button as well so tapping anywhere on the row triggers the glass pop!
    const triggerHost = el.closest('button, label') || el;
    triggerHost.addEventListener('pointerdown', onDown, {passive: true});

    return () => {
      triggerHost.removeEventListener('pointerdown', onDown);
      cancelLiquidBall(b);
      ballRef.current = null;
    };
  }, []);

  useEffect(() => {
    const b = ballRef.current;
    if (!b) return;
    if (prevCheckedRef.current !== checked) {
      prevCheckedRef.current = checked;
      b.go.to = checked ? 1 : 0;
      b.press();
      wakeLiquidBall(b);
    }
  }, [checked]);

  return (
    <span
      ref={elRef}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="luna-lq-switch luna-lq-track"
    >
      <span className="luna-lq-ball">
        <span className="luna-lq-inside" />
      </span>
    </span>
  );
};

export interface LiquidSliderProps {
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (nextValue: number) => void;
  accentColor?: string;
  ariaLabel?: string;
  className?: string;
}

/**
 * Liquid-glass spring-physics slider (ported from toggle_fc20d44e.html).
 * Features edge rubber-banding, squash/stretch lens thumb, tap-to-jump,
 * ResizeObserver responsive sizing, and full keyboard accessibility.
 */
export const LiquidSlider: React.FC<LiquidSliderProps> = ({
  min,
  max,
  step = 1,
  value,
  onChange,
  accentColor,
  ariaLabel,
  className = '',
}) => {
  const elRef = useRef<HTMLDivElement>(null);
  const ballRef = useRef<LiquidBallInstance | null>(null);
  const edgeRef = useRef<LiquidSpring | null>(null);
  const lengthRef = useRef<number>(200);
  const onChangeRef = useRef(onChange);
  const propsRef = useRef({min, max, step});
  onChangeRef.current = onChange;
  propsRef.current = {min, max, step};

  const toNorm = (v: number, lo: number, hi: number) =>
    hi > lo ? clamp((v - lo) / (hi - lo)) : 0;

  const fromNorm = (norm: number) => {
    const {min: lo, max: hi, step: st} = propsRef.current;
    const raw = lo + clamp(norm) * (hi - lo);
    const snapped = st > 0 ? Math.round((raw - lo) / st) * st + lo : raw;
    const decimals = st < 1 ? String(st).split('.')[1]?.length || 2 : 0;
    return clamp(Number(snapped.toFixed(decimals)), lo, hi);
  };

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;

    const initNorm = toNorm(value, min, max);
    const b = createLiquidBall(el, initNorm, SLIDER_CONFIG);
    const edge = createSpring(0, 300, 0.62);
    b.go.tune(900, 1);
    b.start = 3;
    b.all.push(edge);

    const fit = (w: number) => {
      const safeW = Math.max(40, w || 200);
      lengthRef.current = safeW;
      b.way = safeW - 6;
    };
    fit(el.clientWidth);

    const origPaint = b.paint;
    b.paint = () => {
      const o = edge.x;
      const left = Math.min(o, o * 0.3);
      const right = Math.max(o, o * 0.3);
      b.vars = {
        '--left': `${left.toFixed(2)}px`,
        '--width': `${(lengthRef.current + right - left).toFixed(2)}px`,
        '--at': `${(b.start + b.go.x * b.way + o - left).toFixed(2)}px`,
        '--height': `${Math.max(3, 6 - Math.abs(o) / 7).toFixed(2)}px`,
      };
      origPaint();
    };
    b.paint();

    ballRef.current = b;
    edgeRef.current = edge;

    let finger: {x: number; from: number} | null = null;
    const at = (e: PointerEvent) => e.clientX - el.getBoundingClientRect().left;
    const emitNorm = (norm: number) => {
      const next = fromNorm(norm);
      b.go.to = toNorm(next, propsRef.current.min, propsRef.current.max);
      onChangeRef.current(next);
    };

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      el.setPointerCapture?.(e.pointerId);
      b.held = true;
      b.press();
      const x = at(e);
      if (Math.abs(x - b.start - b.go.x * b.way) > 34) {
        emitNorm((x - b.start) / b.way);
      }
      finger = {x, from: b.go.to};
      b.go.tune(5000, 1);
      wakeLiquidBall(b);
    };

    const onMove = (e: PointerEvent) => {
      if (!b.held || !finger) return;
      const v = finger.from + (at(e) - finger.x) / b.way;
      emitNorm(v);
      edge.to = rubber((v - clamp(v)) * b.way, 14);
      wakeLiquidBall(b);
    };

    const onUp = () => {
      if (!b.held) return;
      b.held = false;
      finger = null;
      edge.to = 0;
      b.go.tune(900, 1);
      wakeLiquidBall(b);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const dir =
        e.key === 'ArrowRight' || e.key === 'ArrowUp'
          ? 1
          : e.key === 'ArrowLeft' || e.key === 'ArrowDown'
            ? -1
            : 0;
      if (!dir) return;
      e.preventDefault();
      const {min: lo, max: hi, step: st} = propsRef.current;
      const delta = st > 0 ? st : (hi - lo) / 20;
      const cur = lo + b.go.to * (hi - lo);
      const next = clamp(cur + dir * delta, lo, hi);
      b.go.to = toNorm(next, lo, hi);
      onChangeRef.current(Number(next.toFixed(st < 1 ? 2 : 0)));
      wakeLiquidBall(b);
    };

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('keydown', onKeyDown);

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            fit(el.clientWidth);
            b.paint();
          })
        : null;
    ro?.observe(el);

    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('keydown', onKeyDown);
      ro?.disconnect();
      cancelLiquidBall(b);
      ballRef.current = null;
      edgeRef.current = null;
    };
  }, []);

  useEffect(() => {
    const b = ballRef.current;
    if (!b || b.held) return;
    const nextNorm = toNorm(value, min, max);
    if (Math.abs(b.go.to - nextNorm) > 0.001) {
      b.go.to = nextNorm;
      wakeLiquidBall(b);
    }
  }, [value, min, max]);

  return (
    <div
      ref={elRef}
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      style={accentColor ? ({'--color': accentColor} as React.CSSProperties) : undefined}
      className={`luna-lq-slider ${className}`}
    >
      <div className="luna-lq-track">
        <span className="luna-lq-ball">
          <span className="luna-lq-inside" />
        </span>
      </div>
    </div>
  );
};
