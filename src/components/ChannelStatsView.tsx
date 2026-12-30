import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Heart,
  Loader2,
  RefreshCw,
  Share2,
  Star,
  Zap,
} from 'lucide-react';
import {telegramService} from '../services/telegramClient';
import {
  applyBoostToPeer,
  fetchAsyncStatsGraph,
  fetchStarsRevenueStats,
  type BoostsStatusInfo,
  type ChannelStarsBalanceInfo,
  type ChannelStatsInfo,
  type ParsedTelegramGraph,
  type StarsRevenueStatsInfo,
  type StatsMetricValue,
} from '../services/groupAdminService';
import {triggerHaptic} from '../utils/native';

type StatsTab = 'stats' | 'boosts' | 'monetization';

interface ChannelStatsViewProps {
  chatId: string;
  isChannel: boolean;
  stats: ChannelStatsInfo | null;
  statsLoading: boolean;
  statsError: string | null;
  onRetryStats: () => void;
  boosts: BoostsStatusInfo | null;
  boostsLoading: boolean;
  onLoadBoosts: () => void;
  balanceInfo: ChannelStarsBalanceInfo | null;
  balanceLoading: boolean;
  onLoadBalance: () => void;
  onNotify?: (msg: string) => void;
}

const RU_MONTHS_SHORT = [
  'янв.',
  'фев.',
  'мар.',
  'апр.',
  'мая',
  'июн.',
  'июл.',
  'авг.',
  'сен.',
  'окт.',
  'ноя.',
  'дек.',
];

function formatDateFullRu(msOrSec: number, isSeconds = false): string {
  const ms = isSeconds ? msOrSec * 1000 : msOrSec;
  if (!ms || !Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return `${d.getDate()} ${RU_MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()} г.`;
}

function formatAxisDateRu(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return `${RU_MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`;
}

function formatCompactNumber(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 1_000_000) return `${(val / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (abs >= 10_000) return `${(val / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  if (Number.isInteger(val)) return val.toLocaleString('ru-RU');
  if (abs < 10) return val.toFixed(2).replace(/\.?0+$/, '');
  return val.toFixed(1).replace(/\.0$/, '');
}

function niceTickStep(min: number, max: number, count = 4): {ticks: number[]; lo: number; hi: number} {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return {ticks: [0, 1], lo: 0, hi: 1};
  }
  if (min === max) {
    const pad = min === 0 ? 1 : Math.max(1, Math.abs(min) * 0.1);
    const lo = Math.max(0, min - (min === 0 ? 0 : pad));
    const hi = min + pad;
    const step = (hi - lo) / 2;
    return {
      ticks: [lo, lo + step, hi],
      lo,
      hi,
    };
  }
  const range = max - min;
  const rawStep = range / count;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  let step: number;
  if (norm <= 1) step = 1 * mag;
  else if (norm <= 2) step = 2 * mag;
  else if (norm <= 2.5) step = 2.5 * mag;
  else if (norm <= 5) step = 5 * mag;
  else step = 10 * mag;

  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step * 0.001; v += step) {
    ticks.push(Math.round(v * 1000) / 1000);
  }
  return {ticks, lo, hi};
}

function buildSvgPath(
  pts: Array<{x: number; y: number}>,
  isStep: boolean
): string {
  if (pts.length === 0) return '';
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i += 1) {
    const p = pts[i];
    if (isStep) {
      d += ` H ${p.x.toFixed(1)} V ${p.y.toFixed(1)}`;
    } else {
      d += ` L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    }
  }
  return d;
}

const SLICE_MIN_FRACTION = 0.08;

/** Draggable minimap range scrubber matching Telegram iOS (`<` window `>`) */
const RangeMinimap: React.FC<{
  start: number;
  end: number;
  onChange: (nextStart: number, nextEnd: number) => void;
  preview: React.ReactNode;
}> = ({start, end, onChange, preview}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    mode: 'left' | 'right' | 'pan';
    startX: number;
    initStart: number;
    initEnd: number;
  } | null>(null);

  const handlePointerDown = (
    e: React.PointerEvent,
    mode: 'left' | 'right' | 'pan'
  ) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      mode,
      startX: e.clientX,
      initStart: start,
      initEnd: end,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current || !trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const dx = (e.clientX - dragRef.current.startX) / rect.width;
    const {mode, initStart, initEnd} = dragRef.current;
    if (mode === 'left') {
      const next = Math.max(0, Math.min(initEnd - SLICE_MIN_FRACTION, initStart + dx));
      onChange(next, initEnd);
    } else if (mode === 'right') {
      const next = Math.min(1, Math.max(initStart + SLICE_MIN_FRACTION, initEnd + dx));
      onChange(initStart, next);
    } else {
      const span = initEnd - initStart;
      const nextStart = Math.max(0, Math.min(1 - span, initStart + dx));
      onChange(nextStart, nextStart + span);
    }
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  return (
    <div
      ref={trackRef}
      className="relative mt-3 h-[42px] w-full select-none overflow-hidden rounded-[9px] bg-black/25 touch-none"
    >
      {/* Background chart preview */}
      <div className="pointer-events-none absolute inset-0">{preview}</div>

      {/* Left dim overlay */}
      <div
        className="pointer-events-none absolute bottom-0 left-0 top-0 bg-black/55"
        style={{width: `${start * 100}%`}}
      />
      {/* Right dim overlay */}
      <div
        className="pointer-events-none absolute bottom-0 right-0 top-0 bg-black/55"
        style={{width: `${(1 - end) * 100}%`}}
      />

      {/* Selected draggable window */}
      <div
        className="absolute bottom-0 top-0 flex items-center justify-between rounded-[7px] border-y-[2px] border-white/40"
        style={{
          left: `${start * 100}%`,
          width: `${(end - start) * 100}%`,
        }}
      >
        {/* Left handle */}
        <div
          onPointerDown={(e) => handlePointerDown(e, 'left')}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="flex h-full w-[14px] shrink-0 items-center justify-center rounded-l-[6px] bg-white/30 text-white cursor-ew-resize"
        >
          <ChevronLeft className="h-3 w-3" strokeWidth={2.8} />
        </div>

        {/* Center pan area */}
        <div
          onPointerDown={(e) => handlePointerDown(e, 'pan')}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="h-full flex-1 cursor-grab active:cursor-grabbing"
        />

        {/* Right handle */}
        <div
          onPointerDown={(e) => handlePointerDown(e, 'right')}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="flex h-full w-[14px] shrink-0 items-center justify-center rounded-r-[6px] bg-white/30 text-white cursor-ew-resize"
        >
          <ChevronRight className="h-3 w-3" strokeWidth={2.8} />
        </div>
      </div>
    </div>
  );
};

/** Interactive Telegram-style Line / Step / Stacked Bar chart card */
const TelegramSeriesChartCard: React.FC<{
  graph: ParsedTelegramGraph;
  sectionLabel: string;
  forceStep?: boolean;
}> = ({graph, sectionLabel, forceStep}) => {
  const n = graph.x.length;
  const initialStart = n > 24 ? Math.max(0, 1 - 19 / n) : 0;
  const [range, setRange] = useState<[number, number]>([initialStart, 1]);
  const [hiddenKeys, setHiddenKeys] = useState<Set<string>>(() => new Set());
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const visibleSeries = useMemo(
    () => graph.series.filter((s) => !hiddenKeys.has(s.key)),
    [graph.series, hiddenKeys]
  );

  const startIdx = Math.max(0, Math.min(n - 2, Math.floor(range[0] * (n - 1))));
  const endIdx = Math.max(startIdx + 1, Math.min(n - 1, Math.ceil(range[1] * (n - 1))));
  const sliceX = graph.x.slice(startIdx, endIdx + 1);
  const isStep = Boolean(forceStep || graph.isStep);
  const isDualY = Boolean(graph.yScaled && graph.series.length >= 2);
  const isBar =
    !isStep &&
    !isDualY &&
    graph.series.every((s) => s.type === 'bar' || s.type === 'area');

  const W = 380;
  const H = 205;
  const padL = 8;
  const padR = 8;
  const padT = 14;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const {leftAxis, rightAxis} = useMemo(() => {
    const primary = isDualY
      ? visibleSeries.filter((s) => s.key === graph.series[0]?.key)
      : visibleSeries;
    const secondary = isDualY
      ? visibleSeries.filter((s) => s.key !== graph.series[0]?.key)
      : [];

    let pMin = Infinity;
    let pMax = -Infinity;
    if (graph.isStacked && !isDualY) {
      pMin = 0;
      for (let i = startIdx; i <= endIdx; i += 1) {
        const sum = primary.reduce((acc, s) => acc + (s.values[i] ?? 0), 0);
        if (sum > pMax) pMax = sum;
      }
    } else {
      for (const s of primary) {
        for (let i = startIdx; i <= endIdx; i += 1) {
          const v = s.values[i] ?? 0;
          if (v < pMin) pMin = v;
          if (v > pMax) pMax = v;
        }
      }
    }
    if (!Number.isFinite(pMin) || !Number.isFinite(pMax)) {
      pMin = 0;
      pMax = 1;
    }
    if (isBar || isStep || pMin > 0 && pMin < pMax * 0.2) pMin = 0;

    let sMin = 0;
    let sMax = 1;
    if (secondary.length > 0) {
      sMin = Infinity;
      sMax = -Infinity;
      for (const s of secondary) {
        for (let i = startIdx; i <= endIdx; i += 1) {
          const v = s.values[i] ?? 0;
          if (v < sMin) sMin = v;
          if (v > sMax) sMax = v;
        }
      }
      if (!Number.isFinite(sMin) || !Number.isFinite(sMax)) {
        sMin = 0;
        sMax = 1;
      }
      if (isStep || (sMin > 0 && sMin < sMax * 0.2)) sMin = 0;
    }

    return {
      leftAxis: niceTickStep(pMin, pMax, 4),
      rightAxis: secondary.length > 0 ? niceTickStep(sMin, sMax, 4) : null,
    };
  }, [graph.isStacked, graph.series, isBar, isDualY, isStep, visibleSeries, startIdx, endIdx]);

  const toX = (localIdx: number) =>
    padL + (sliceX.length <= 1 ? plotW / 2 : (localIdx / (sliceX.length - 1)) * plotW);

  const toY = (val: number, axis: {lo: number; hi: number}) => {
    const span = axis.hi - axis.lo || 1;
    return padT + plotH - ((val - axis.lo) / span) * plotH;
  };

  const handleSvgPointer = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!svgRef.current || sliceX.length < 2) return;
    const rect = svgRef.current.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * W - padL;
    const ratio = Math.max(0, Math.min(1, relX / plotW));
    const idx = Math.round(ratio * (sliceX.length - 1));
    setHoverIdx(idx);
  };

  const toggleSeries = (key: string) => {
    triggerHaptic('selection');
    setHiddenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else if (graph.series.length - next.size > 1) {
        next.add(key);
      }
      return next;
    });
  };

  const dateRangeLabel = graph.xIsHours
    ? 'По часам (UTC)'
    : `${formatDateFullRu(sliceX[0])} – ${formatDateFullRu(sliceX[sliceX.length - 1])}`;

  // Choose ~5 evenly spaced X labels
  const xTickIndices = useMemo(() => {
    const count = Math.min(5, sliceX.length);
    if (count <= 1) return [0];
    const out: number[] = [];
    for (let i = 0; i < count; i += 1) {
      out.push(Math.round((i / (count - 1)) * (sliceX.length - 1)));
    }
    return Array.from(new Set(out));
  }, [sliceX.length]);

  const minimapPreview = useMemo(() => {
    const MW = 360;
    const MH = 40;
    return (
      <svg viewBox={`0 0 ${MW} ${MH}`} preserveAspectRatio="none" className="h-full w-full">
        {visibleSeries.map((s) => {
          let lo = Infinity;
          let hi = -Infinity;
          for (const v of s.values) {
            if (v < lo) lo = v;
            if (v > hi) hi = v;
          }
          if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
          if (isStep || lo < hi * 0.2) lo = 0;
          const span = hi - lo || 1;
          const pts = s.values.map((v, i) => ({
            x: n <= 1 ? MW / 2 : (i / (n - 1)) * MW,
            y: MH - 3 - ((v - lo) / span) * (MH - 7),
          }));
          return (
            <path
              key={s.key}
              d={buildSvgPath(pts, isStep)}
              fill="none"
              stroke={s.color}
              strokeWidth={1.3}
              strokeOpacity={0.8}
            />
          );
        })}
      </svg>
    );
  }, [visibleSeries, isStep, n]);

  const activeHoverGlobalIdx = hoverIdx !== null ? startIdx + hoverIdx : null;

  return (
    <div>
      <div className="mb-1.5 px-4 text-[12px] font-medium uppercase tracking-[0.04em] text-white/45">
        {sectionLabel}
      </div>
      <div className="rounded-[22px] border border-white/[0.11] bg-white/[0.06] px-3.5 pb-3.5 pt-3.5 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
        {/* Date range title */}
        <div className="mb-2 text-center text-[13.5px] font-semibold tracking-[-0.01em] text-white">
          {dateRangeLabel}
        </div>

        {/* SVG Chart */}
        <div className="relative">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="h-[205px] w-full overflow-visible touch-pan-y"
            onPointerMove={handleSvgPointer}
            onPointerDown={handleSvgPointer}
            onPointerLeave={() => setHoverIdx(null)}
          >
            {/* Horizontal grid lines & Y-axis labels */}
            {leftAxis.ticks.map((tick, ti) => {
              const y = toY(tick, leftAxis);
              return (
                <g key={ti}>
                  <line
                    x1={padL}
                    x2={W - padR}
                    y1={y}
                    y2={y}
                    stroke="rgba(255,255,255,0.09)"
                    strokeWidth={1}
                  />
                  <text
                    x={padL + 2}
                    y={y - 4}
                    fontSize="10.5"
                    fill={
                      isDualY && graph.series[0]
                        ? graph.series[0].color
                        : 'rgba(255,255,255,0.42)'
                    }
                    className="font-mono-num"
                  >
                    {formatCompactNumber(tick)}
                  </text>
                </g>
              );
            })}

            {/* Right Y-axis for dual-scaled graphs (e.g. АКТИВНОСТЬ) */}
            {isDualY &&
              rightAxis &&
              rightAxis.ticks.map((tick, ti) => {
                const y = toY(tick, rightAxis);
                return (
                  <text
                    key={`r-${ti}`}
                    x={W - padR - 2}
                    y={y - 4}
                    textAnchor="end"
                    fontSize="10.5"
                    fill={graph.series[1]?.color || '#F5C518'}
                    className="font-mono-num"
                  >
                    {formatCompactNumber(tick)}
                  </text>
                );
              })}

            {/* Stacked Bars or Lines/Steps */}
            {isBar && graph.isStacked ? (
              sliceX.map((_, li) => {
                const gi = startIdx + li;
                const barW = Math.max(2, plotW / Math.max(1, sliceX.length) - 1.5);
                let accY = leftAxis.lo;
                return (
                  <g key={li}>
                    {visibleSeries.map((s) => {
                      const v = s.values[gi] ?? 0;
                      const y0 = toY(accY, leftAxis);
                      const y1 = toY(accY + v, leftAxis);
                      accY += v;
                      return (
                        <rect
                          key={s.key}
                          x={toX(li) - barW / 2}
                          y={y1}
                          width={barW}
                          height={Math.max(0, y0 - y1)}
                          fill={s.color}
                          fillOpacity={hoverIdx === null || hoverIdx === li ? 0.92 : 0.45}
                          rx={1}
                        />
                      );
                    })}
                  </g>
                );
              })
            ) : isBar ? (
              sliceX.map((_, li) => {
                const gi = startIdx + li;
                const barW = Math.max(2, plotW / Math.max(1, sliceX.length) - 2);
                const s = visibleSeries[0];
                if (!s) return null;
                const v = s.values[gi] ?? 0;
                const y0 = toY(leftAxis.lo, leftAxis);
                const y1 = toY(v, leftAxis);
                return (
                  <rect
                    key={li}
                    x={toX(li) - barW / 2}
                    y={y1}
                    width={barW}
                    height={Math.max(0, y0 - y1)}
                    fill={s.color}
                    fillOpacity={hoverIdx === null || hoverIdx === li ? 0.9 : 0.45}
                    rx={2}
                  />
                );
              })
            ) : (
              visibleSeries.map((s) => {
                const useRight = isDualY && rightAxis && s.key !== graph.series[0]?.key;
                const axis = useRight && rightAxis ? rightAxis : leftAxis;
                const pts = sliceX.map((_, li) => ({
                  x: toX(li),
                  y: toY(s.values[startIdx + li] ?? 0, axis),
                }));
                return (
                  <path
                    key={s.key}
                    d={buildSvgPath(pts, isStep)}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={2.2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                );
              })
            )}

            {/* Hover vertical guide & dots */}
            {hoverIdx !== null && activeHoverGlobalIdx !== null && (
              <g>
                <line
                  x1={toX(hoverIdx)}
                  x2={toX(hoverIdx)}
                  y1={padT}
                  y2={padT + plotH}
                  stroke="rgba(255,255,255,0.28)"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                {!isBar &&
                  visibleSeries.map((s) => {
                    const useRight = isDualY && rightAxis && s.key !== graph.series[0]?.key;
                    const axis = useRight && rightAxis ? rightAxis : leftAxis;
                    const y = toY(s.values[activeHoverGlobalIdx] ?? 0, axis);
                    return (
                      <circle
                        key={s.key}
                        cx={toX(hoverIdx)}
                        cy={y}
                        r={4.2}
                        fill="#14181f"
                        stroke={s.color}
                        strokeWidth={2.2}
                      />
                    );
                  })}
              </g>
            )}

            {/* X-axis tick labels */}
            {xTickIndices.map((li) => (
              <text
                key={li}
                x={toX(li)}
                y={H - 5}
                textAnchor={
                  li === 0 ? 'start' : li === sliceX.length - 1 ? 'end' : 'middle'
                }
                fontSize="10.5"
                fill="rgba(255,255,255,0.42)"
              >
                {graph.xIsHours ? `${sliceX[li]}:00` : formatAxisDateRu(sliceX[li])}
              </text>
            ))}
          </svg>

          {/* Floating Tooltip on Hover/Touch */}
          {hoverIdx !== null && activeHoverGlobalIdx !== null && (
            <div
              className="pointer-events-none absolute top-1 z-10 min-w-[132px] rounded-xl border border-white/[0.16] bg-[#161920]/95 px-2.5 py-2 shadow-xl backdrop-blur-xl"
              style={{
                left: hoverIdx > sliceX.length / 2 ? 6 : undefined,
                right: hoverIdx <= sliceX.length / 2 ? 6 : undefined,
              }}
            >
              <div className="mb-1 text-[11px] font-semibold text-white/90">
                {graph.xIsHours
                  ? `${sliceX[hoverIdx]}:00`
                  : formatDateFullRu(sliceX[hoverIdx])}
              </div>
              <div className="space-y-0.5">
                {visibleSeries.map((s) => (
                  <div
                    key={s.key}
                    className="flex items-center justify-between gap-3 text-[11.5px]"
                  >
                    <span className="truncate text-white/65">{s.label}</span>
                    <span
                      className="font-mono-num font-semibold"
                      style={{color: s.color}}
                    >
                      {formatCompactNumber(s.values[activeHoverGlobalIdx] ?? 0)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Minimap range scrubber */}
        {n > 3 && (
          <RangeMinimap
            start={range[0]}
            end={range[1]}
            onChange={(s, e) => {
              setRange([s, e]);
              setHoverIdx(null);
            }}
            preview={minimapPreview}
          />
        )}

        {/* Toggleable series chips (for multi-series charts) */}
        {graph.series.length > 1 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {graph.series.map((s) => {
              const active = !hiddenKeys.has(s.key);
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => toggleSeries(s.key)}
                  className="tap-bounce inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-semibold transition-all cursor-pointer"
                  style={
                    active
                      ? {
                          backgroundColor: s.color,
                          color: '#FFFFFF',
                          boxShadow: `0 2px 10px ${s.color}40`,
                        }
                      : {
                          backgroundColor: 'transparent',
                          color: s.color,
                          border: `1.5px solid ${s.color}`,
                        }
                  }
                >
                  {active && <Check className="h-3.5 w-3.5" strokeWidth={2.8} />}
                  <span>{s.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

/** Interactive Pie Chart for percentage/language breakdowns (`ЯЗЫКИ`) matching screenshot #3 */
const TelegramPieChartCard: React.FC<{
  graph: ParsedTelegramGraph;
  sectionLabel: string;
}> = ({graph, sectionLabel}) => {
  const n = graph.x.length;
  const initialStart = n > 2 ? Math.max(0, 1 - 1 / n) : 0;
  const [range, setRange] = useState<[number, number]>([initialStart, 1]);
  const [hiddenKeys, setHiddenKeys] = useState<Set<string>>(() => new Set());
  const [showDetails, setShowDetails] = useState(false);

  const startIdx = Math.max(0, Math.min(n - 1, Math.floor(range[0] * (n - 1))));
  const endIdx = Math.max(startIdx, Math.min(n - 1, Math.ceil(range[1] * (n - 1))));

  const totals = useMemo(() => {
    const items = graph.series.map((s) => {
      let sum = 0;
      for (let i = startIdx; i <= endIdx; i += 1) {
        sum += Math.max(0, s.values[i] ?? 0);
      }
      return {key: s.key, label: s.label, color: s.color, value: sum};
    });
    const visibleItems = items.filter((it) => !hiddenKeys.has(it.key));
    const grandTotal = visibleItems.reduce((acc, it) => acc + it.value, 0);
    return {items, visibleItems, grandTotal};
  }, [graph.series, hiddenKeys, startIdx, endIdx]);

  const toggleSeries = (key: string) => {
    triggerHaptic('selection');
    setHiddenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else if (graph.series.length - next.size > 1) next.add(key);
      return next;
    });
  };

  const pieSlices = useMemo(() => {
    const total = totals.grandTotal;
    if (total <= 0) return [];
    const R = 74;
    const cx = 90;
    const cy = 90;
    let angle = -Math.PI / 2;
    return totals.visibleItems
      .filter((it) => it.value > 0)
      .map((it) => {
        const frac = it.value / total;
        const pct = Math.round(frac * 100);
        const sweep = frac * Math.PI * 2;
        const midAngle = angle + sweep / 2;
        const labelX = cx + Math.cos(midAngle) * (frac > 0.92 ? 0 : R * 0.56);
        const labelY = cy + Math.sin(midAngle) * (frac > 0.92 ? 0 : R * 0.56);
        if (frac >= 0.999) {
          angle += sweep;
          return {
            ...it,
            pct: 100,
            isFull: true,
            path: '',
            labelX: cx - 10,
            labelY: cy - 18,
          };
        }
        const x1 = cx + Math.cos(angle) * R;
        const y1 = cy + Math.sin(angle) * R;
        angle += sweep;
        const x2 = cx + Math.cos(angle) * R;
        const y2 = cy + Math.sin(angle) * R;
        const largeArc = sweep > Math.PI ? 1 : 0;
        const path = `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${R} ${R} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
        return {
          ...it,
          pct,
          isFull: false,
          path,
          labelX,
          labelY,
        };
      });
  }, [totals]);

  const dateRangeLabel = `${formatDateFullRu(graph.x[startIdx])} – ${formatDateFullRu(
    graph.x[endIdx]
  )}`;

  const minimapPreview = useMemo(() => {
    const MW = 360;
    const MH = 40;
    const colW = MW / Math.max(1, n);
    return (
      <svg viewBox={`0 0 ${MW} ${MH}`} preserveAspectRatio="none" className="h-full w-full">
        {graph.x.map((_, i) => {
          const total = totals.items.reduce(
            (acc, it) => acc + (hiddenKeys.has(it.key) ? 0 : Math.max(0, graph.series.find((s) => s.key === it.key)?.values[i] ?? 0)),
            0
          );
          if (total <= 0) return null;
          let y = 0;
          return (
            <g key={i}>
              {graph.series
                .filter((s) => !hiddenKeys.has(s.key))
                .map((s) => {
                  const v = Math.max(0, s.values[i] ?? 0);
                  const h = (v / total) * MH;
                  const rect = (
                    <rect
                      key={s.key}
                      x={i * colW}
                      y={y}
                      width={colW + 0.4}
                      height={h}
                      fill={s.color}
                    />
                  );
                  y += h;
                  return rect;
                })}
            </g>
          );
        })}
      </svg>
    );
  }, [graph.series, graph.x, hiddenKeys, n, totals.items]);

  return (
    <div>
      <div className="mb-1.5 px-4 text-[12px] font-medium uppercase tracking-[0.04em] text-white/45">
        {sectionLabel}
      </div>
      <div className="rounded-[22px] border border-white/[0.11] bg-white/[0.06] px-3.5 pb-3.5 pt-3 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
        {/* Header with < Подробнее toggle */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setShowDetails((v) => !v);
            }}
            className="inline-flex shrink-0 items-center gap-0.5 text-[13px] font-medium text-white/60 transition-colors hover:text-white cursor-pointer"
          >
            <ChevronLeft className={`h-4 w-4 transition-transform ${showDetails ? 'rotate-90' : ''}`} />
            <span>{showDetails ? 'Диаграмма' : 'Подробнее'}</span>
          </button>
          <div className="truncate text-[13px] font-semibold tracking-[-0.01em] text-white">
            {dateRangeLabel}
          </div>
        </div>

        {showDetails ? (
          <div className="mt-4 space-y-2.5 px-1">
            {totals.visibleItems
              .slice()
              .sort((a, b) => b.value - a.value)
              .map((it) => {
                const pct =
                  totals.grandTotal > 0 ? (it.value / totals.grandTotal) * 100 : 0;
                return (
                  <div key={it.key} className="space-y-1">
                    <div className="flex items-center justify-between text-[13px]">
                      <span className="inline-flex items-center gap-2 text-white/90">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{backgroundColor: it.color}}
                        />
                        {it.label}
                      </span>
                      <span className="font-mono-num font-semibold text-white">
                        {pct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{width: `${pct}%`, backgroundColor: it.color}}
                      />
                    </div>
                  </div>
                );
              })}
          </div>
        ) : (
          <div className="mt-3 flex justify-center">
            {pieSlices.length === 0 ? (
              <div className="py-12 text-[13px] text-white/45">Нет данных за выбранный период</div>
            ) : (
              <svg viewBox="0 0 180 180" className="h-[188px] w-[188px]">
                {pieSlices.map((sl) =>
                  sl.isFull ? (
                    <g key={sl.key}>
                      <circle cx={90} cy={90} r={74} fill={sl.color} />
                      <text
                        x={sl.labelX}
                        y={sl.labelY}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fontSize="14.5"
                        fontWeight="700"
                        fill="#FFFFFF"
                      >
                        100%
                      </text>
                    </g>
                  ) : (
                    <g key={sl.key}>
                      <path d={sl.path} fill={sl.color} />
                      {sl.pct >= 7 && (
                        <text
                          x={sl.labelX}
                          y={sl.labelY}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fontSize="12"
                          fontWeight="700"
                          fill="#FFFFFF"
                        >
                          {sl.pct}%
                        </text>
                      )}
                    </g>
                  )
                )}
              </svg>
            )}
          </div>
        )}

        {/* Stacked Range Bar Scrubber */}
        {n > 1 && (
          <RangeMinimap
            start={range[0]}
            end={range[1]}
            onChange={(s, e) => setRange([s, e])}
            preview={minimapPreview}
          />
        )}

        {/* Toggleable Colored Chips */}
        <div className="mt-3 flex flex-wrap gap-2">
          {graph.series.map((s) => {
            const active = !hiddenKeys.has(s.key);
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => toggleSeries(s.key)}
                className="tap-bounce inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-semibold transition-all cursor-pointer"
                style={
                  active
                    ? {
                        backgroundColor: s.color,
                        color: '#FFFFFF',
                        boxShadow: `0 2px 10px ${s.color}40`,
                      }
                    : {
                        backgroundColor: 'transparent',
                        color: s.color,
                        border: `1.5px solid ${s.color}`,
                      }
                }
              >
                {active && <Check className="h-3.5 w-3.5" strokeWidth={2.8} />}
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

function OverviewMetricCell({
  label,
  metric,
  suffix = '',
  customValue,
}: {
  label: string;
  metric?: StatsMetricValue;
  suffix?: string;
  customValue?: string;
}) {
  if (!metric && !customValue) return null;
  const val = metric ? metric.current : 0;
  const diff =
    metric && typeof metric.previous === 'number'
      ? metric.current - metric.previous
      : 0;
  const diffPct =
    metric && typeof metric.previous === 'number' && metric.previous > 0
      ? ((metric.current - metric.previous) / metric.previous) * 100
      : null;

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-baseline gap-1.5">
        <span className="font-mono-num text-[19.5px] font-semibold leading-tight text-white">
          {customValue ?? `${formatCompactNumber(val)}${suffix}`}
        </span>
        {metric && diff !== 0 && (
          <span
            className={`font-mono-num text-[12.5px] font-medium ${
              diff > 0 ? 'text-[#34C759]' : 'text-[#FF453A]'
            }`}
          >
            {diff > 0 ? '+' : ''}
            {formatCompactNumber(diff)}
            {diffPct !== null ? ` (${Math.abs(diffPct).toFixed(1)}%)` : ''}
          </span>
        )}
      </div>
      <div className="mt-0.5 truncate text-[13px] text-white/45">{label}</div>
    </div>
  );
}

/** Lazy wrapper that resolves StatsGraphAsync tokens automatically */
const GraphCardSlot: React.FC<{
  graph: ParsedTelegramGraph | null | undefined;
  sectionLabel: string;
  statsDc?: number;
  forceStep?: boolean;
  pie?: boolean;
}> = ({graph, sectionLabel, statsDc, forceStep, pie}) => {
  const [resolved, setResolved] = useState<ParsedTelegramGraph | null>(
    graph && !graph.asyncToken ? graph : null
  );
  const [loadingAsync, setLoadingAsync] = useState(Boolean(graph?.asyncToken));

  useEffect(() => {
    if (!graph) {
      setResolved(null);
      setLoadingAsync(false);
      return;
    }
    if (!graph.asyncToken) {
      setResolved(graph);
      setLoadingAsync(false);
      return;
    }
    const client = telegramService.getRawClient();
    if (!client) {
      setLoadingAsync(false);
      return;
    }
    let cancelled = false;
    setLoadingAsync(true);
    void fetchAsyncStatsGraph(client, graph.id, graph.title, graph.asyncToken, statsDc, {
      forceStep: forceStep || graph.isStep,
      xIsHours: graph.xIsHours,
    })
      .then((res) => {
        if (!cancelled) setResolved(res);
      })
      .finally(() => {
        if (!cancelled) setLoadingAsync(false);
      });
    return () => {
      cancelled = true;
    };
  }, [graph, statsDc, forceStep]);

  if (!graph) return null;
  if (loadingAsync) {
    return (
      <div>
        <div className="mb-1.5 px-4 text-[12px] font-medium uppercase tracking-[0.04em] text-white/45">
          {sectionLabel}
        </div>
        <div className="flex h-[180px] items-center justify-center rounded-[22px] border border-white/[0.11] bg-white/[0.06] backdrop-blur-xl">
          <Loader2 className="h-5 w-5 animate-spin text-white/50" />
        </div>
      </div>
    );
  }
  if (!resolved || resolved.error || resolved.series.length === 0 || resolved.x.length === 0) {
    return null;
  }
  if (pie || resolved.isPercentage) {
    return <TelegramPieChartCard graph={resolved} sectionLabel={sectionLabel} />;
  }
  return (
    <TelegramSeriesChartCard
      graph={resolved}
      sectionLabel={sectionLabel}
      forceStep={forceStep}
    />
  );
};

export const ChannelStatsView: React.FC<ChannelStatsViewProps> = ({
  chatId,
  isChannel,
  stats,
  statsLoading,
  statsError,
  onRetryStats,
  boosts,
  boostsLoading,
  onLoadBoosts,
  balanceInfo,
  balanceLoading,
  onLoadBalance,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<StatsTab>('stats');
  const [revenueStats, setRevenueStats] = useState<StarsRevenueStatsInfo | null>(null);
  const [revenueLoading, setRevenueLoading] = useState(false);

  const loadMonetization = useCallback(async () => {
    onLoadBalance();
    const client = telegramService.getRawClient();
    if (!client) return;
    setRevenueLoading(true);
    try {
      const r = await fetchStarsRevenueStats(client, chatId);
      setRevenueStats(r);
    } finally {
      setRevenueLoading(false);
    }
  }, [chatId, onLoadBalance]);

  useEffect(() => {
    if (activeTab === 'boosts' && !boosts && !boostsLoading) {
      onLoadBoosts();
    }
    if (activeTab === 'monetization' && !balanceInfo && !balanceLoading && !revenueLoading) {
      void loadMonetization();
    }
  }, [
    activeTab,
    boosts,
    boostsLoading,
    onLoadBoosts,
    balanceInfo,
    balanceLoading,
    revenueLoading,
    loadMonetization,
  ]);

  const periodLabel = useMemo(() => {
    if (stats?.periodMinDate && stats?.periodMaxDate) {
      return `${formatDateFullRu(stats.periodMinDate, true)} – ${formatDateFullRu(
        stats.periodMaxDate,
        true
      )}`;
    }
    return '';
  }, [stats?.periodMinDate, stats?.periodMaxDate]);

  return (
    <div className="flex flex-1 flex-col min-h-0">
      {/* Top Telegram iOS Underline Tab Bar */}
      <div className="flex shrink-0 items-center justify-around border-b border-white/[0.08] px-3">
        {(
          [
            {id: 'stats', label: 'Статистика'},
            {id: 'boosts', label: 'Голоса'},
            ...(isChannel ? [{id: 'monetization' as const, label: 'Монетизация'}] : []),
          ] as Array<{id: StatsTab; label: string}>
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setActiveTab(tab.id);
              }}
              className={`relative pb-2.5 pt-1 text-[14.5px] font-medium transition-colors cursor-pointer ${
                active ? 'text-white' : 'text-white/45 hover:text-white/75'
              }`}
            >
              <span>{tab.label}</span>
              {active && (
                <span className="absolute bottom-0 left-0 right-0 h-[2.5px] rounded-full bg-white" />
              )}
            </button>
          );
        })}
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-3.5 pb-6 pt-4 tg-scroll space-y-5">
        {/* ========== TAB 1: СТАТИСТИКА ========== */}
        {activeTab === 'stats' && (
          <>
            {statsLoading && !stats ? (
              <div className="flex flex-col items-center justify-center gap-3 py-16">
                <Loader2 className="h-6 w-6 animate-spin text-white/60" />
                <span className="text-[13px] text-white/45">
                  Синхронизация статистики с Telegram…
                </span>
              </div>
            ) : stats ? (
              <>
                {/* ОБЩАЯ Overview Card */}
                <div>
                  <div className="mb-1.5 flex items-baseline justify-between gap-2 px-4">
                    <span className="text-[12px] font-medium uppercase tracking-[0.04em] text-white/45">
                      Общая
                    </span>
                    {periodLabel && (
                      <span className="truncate text-[12px] font-medium text-white/40">
                        {periodLabel}
                      </span>
                    )}
                  </div>
                  <div className="rounded-[22px] border border-white/[0.11] bg-white/[0.06] p-4 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
                    <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
                      <OverviewMetricCell
                        label={isChannel ? 'Подписчики' : 'Участники'}
                        metric={
                          stats.followersMetric ??
                          (typeof stats.followersCurrent === 'number'
                            ? {
                                current: stats.followersCurrent,
                                previous: stats.followersPrevious,
                              }
                            : undefined)
                        }
                      />
                      {isChannel && typeof stats.enabledNotificationsPct === 'number' && (
                        <OverviewMetricCell
                          label="Уведомления включены"
                          customValue={`${stats.enabledNotificationsPct.toFixed(2)}%`}
                        />
                      )}
                      {isChannel ? (
                        <>
                          <OverviewMetricCell
                            label="Просмотров / пост"
                            metric={stats.viewsPerPostMetric}
                          />
                          <OverviewMetricCell
                            label="Репостов / пост"
                            metric={stats.sharesPerPostMetric}
                          />
                          <OverviewMetricCell
                            label="Реакций / пост"
                            metric={stats.reactionsPerPostMetric}
                          />
                          {stats.viewsPerStoryMetric && stats.viewsPerStoryMetric.current > 0 && (
                            <OverviewMetricCell
                              label="Просмотров / история"
                              metric={stats.viewsPerStoryMetric}
                            />
                          )}
                        </>
                      ) : (
                        <>
                          <OverviewMetricCell
                            label="Сообщений"
                            metric={stats.messagesMetric}
                          />
                          <OverviewMetricCell
                            label="Просмотров"
                            metric={stats.viewersMetric}
                          />
                          <OverviewMetricCell
                            label="Активных авторов"
                            metric={stats.postersMetric}
                          />
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* РОСТ */}
                <GraphCardSlot
                  graph={stats.growthGraph}
                  sectionLabel="Рост"
                  statsDc={stats.statsDc}
                />

                {/* ПОДПИСЧИКИ / УЧАСТНИКИ */}
                <GraphCardSlot
                  graph={stats.followersGraph}
                  sectionLabel={isChannel ? 'Подписчики' : 'Участники'}
                  statsDc={stats.statsDc}
                />

                {/* УВЕДОМЛЕНИЯ */}
                <GraphCardSlot
                  graph={stats.muteGraph}
                  sectionLabel="Уведомления"
                  statsDc={stats.statsDc}
                />

                {/* ПРОСМОТРЫ ПО ЧАСАМ */}
                <GraphCardSlot
                  graph={stats.topHoursGraph}
                  sectionLabel={isChannel ? 'Просмотры по часам' : 'Активность по часам'}
                  statsDc={stats.statsDc}
                />

                {/* ИСТОЧНИКИ ПРОСМОТРОВ */}
                <GraphCardSlot
                  graph={stats.viewsBySourceGraph}
                  sectionLabel="Источники просмотров"
                  statsDc={stats.statsDc}
                />

                {/* ИСТОЧНИКИ ПОДПИСОК */}
                <GraphCardSlot
                  graph={stats.newFollowersBySourceGraph}
                  sectionLabel={isChannel ? 'Источники подписок' : 'Источники участников'}
                  statsDc={stats.statsDc}
                />

                {/* ЯЗЫКИ (Interactive Pie Chart matching screenshot #3) */}
                <GraphCardSlot
                  graph={stats.languagesGraph}
                  sectionLabel="Языки"
                  statsDc={stats.statsDc}
                  pie
                />

                {/* АКТИВНОСТЬ (Dual Y-axis Step Chart matching screenshot #1) */}
                <GraphCardSlot
                  graph={stats.interactionsGraph}
                  sectionLabel="Активность"
                  statsDc={stats.statsDc}
                  forceStep
                />

                {/* ТИПЫ РЕАКЦИЙ */}
                <GraphCardSlot
                  graph={stats.reactionsByEmotionGraph}
                  sectionLabel="Типы реакций"
                  statsDc={stats.statsDc}
                />

                {/* Supergroup graphs */}
                <GraphCardSlot
                  graph={stats.messagesGraph}
                  sectionLabel="Сообщения"
                  statsDc={stats.statsDc}
                />
                <GraphCardSlot
                  graph={stats.actionsGraph}
                  sectionLabel="Действия"
                  statsDc={stats.statsDc}
                />
                <GraphCardSlot
                  graph={stats.weekdaysGraph}
                  sectionLabel="По дням недели"
                  statsDc={stats.statsDc}
                />

                {/* Recent posts stats */}
                {stats.recentPostsInteractions && stats.recentPostsInteractions.length > 0 && (
                  <div>
                    <div className="mb-1.5 px-4 text-[12px] font-medium uppercase tracking-[0.04em] text-white/45">
                      Последние публикации
                    </div>
                    <div className="overflow-hidden rounded-[22px] border border-white/[0.11] bg-white/[0.06] divide-y divide-white/[0.08] backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
                      {stats.recentPostsInteractions.slice(0, 12).map((post) => (
                        <div
                          key={post.msgId}
                          className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]"
                        >
                          <span className="font-medium text-white/85">
                            Пост #{post.msgId}
                          </span>
                          <div className="flex items-center gap-3 font-mono-num text-[12px] text-white/60">
                            <span className="inline-flex items-center gap-1">
                              <Eye className="h-3.5 w-3.5 text-[#0A84FF]" />
                              {formatCompactNumber(post.views)}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Share2 className="h-3.5 w-3.5 text-[#F5C518]" />
                              {formatCompactNumber(post.forwards)}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Heart className="h-3.5 w-3.5 text-[#FF453A]" />
                              {formatCompactNumber(post.reactions)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="rounded-[22px] border border-white/[0.11] bg-white/[0.06] px-5 py-10 text-center backdrop-blur-xl">
                <p className="text-[14px] leading-snug text-white/65">
                  {statsError ||
                    'Статистика Telegram доступна только администраторам каналов и супергрупп с достаточным числом подписчиков.'}
                </p>
                <button
                  type="button"
                  onClick={onRetryStats}
                  className="tap-bounce mt-4 inline-flex items-center gap-2 rounded-full border border-white/[0.20] bg-white/[0.10] px-4 py-2 text-[13px] font-medium text-white hover:bg-white/[0.16] cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Обновить</span>
                </button>
              </div>
            )}
          </>
        )}

        {/* ========== TAB 2: ГОЛОСА ========== */}
        {activeTab === 'boosts' && (
          <>
            {boostsLoading && !boosts ? (
              <div className="flex justify-center py-14">
                <Loader2 className="h-6 w-6 animate-spin text-[#A78BFA]" />
              </div>
            ) : boosts ? (
              <div className="rounded-[24px] border border-violet-400/25 bg-gradient-to-br from-violet-500/20 via-indigo-500/15 to-sky-500/10 p-5 text-center backdrop-blur-xl">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#7B61FF] to-[#C06AF8] shadow-lg">
                  <Zap className="h-6 w-6 text-white" />
                </div>
                <div className="mt-3 text-[21px] font-bold text-white">
                  Уровень {boosts.level}
                </div>
                <div className="mt-1 text-[13.5px] text-white/75">
                  Голосов:{' '}
                  <span className="font-mono-num font-semibold text-white">
                    {boosts.boosts}
                  </span>
                  {boosts.nextLevelBoosts ? ` / ${boosts.nextLevelBoosts}` : ''}
                </div>
                {boosts.nextLevelBoosts && boosts.nextLevelBoosts > 0 && (
                  <div className="mt-3.5 h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#7B61FF] to-[#C06AF8] transition-all"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round((boosts.boosts / boosts.nextLevelBoosts) * 100)
                        )}%`,
                      }}
                    />
                  </div>
                )}
                {typeof boosts.premiumAudiencePercent === 'number' && (
                  <div className="mt-3 text-[12.5px] text-white/60">
                    Подписчиков с Telegram Premium: {boosts.premiumAudiencePercent}%
                  </div>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    const client = telegramService.getRawClient();
                    if (!client) return;
                    try {
                      await applyBoostToPeer(client, chatId);
                      onNotify?.('Голос отправлен!');
                      onLoadBoosts();
                    } catch (err) {
                      onNotify?.(
                        err instanceof Error
                          ? err.message
                          : 'Нет доступных слотов буста'
                      );
                    }
                  }}
                  className="tap-bounce mt-4 h-11 w-full rounded-2xl bg-gradient-to-r from-[#7B61FF] to-[#B667F8] text-[14.5px] font-semibold text-white shadow-lg cursor-pointer"
                >
                  Отдать голос
                </button>
              </div>
            ) : (
              <div className="rounded-[22px] border border-white/[0.11] bg-white/[0.06] px-5 py-10 text-center text-[13.5px] text-white/55">
                Данные о голосах пока недоступны
              </div>
            )}
          </>
        )}

        {/* ========== TAB 3: МОНЕТИЗАЦИЯ ========== */}
        {activeTab === 'monetization' && (
          <>
            {(balanceLoading || revenueLoading) && !balanceInfo && !revenueStats ? (
              <div className="flex justify-center py-14">
                <Loader2 className="h-6 w-6 animate-spin text-[#FFB800]" />
              </div>
            ) : (
              <>
                <div className="rounded-[22px] border border-white/[0.11] bg-white/[0.06] p-5 text-center backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
                  <div className="inline-flex items-center gap-2">
                    <Star className="h-7 w-7 fill-[#FFB800] text-[#FFB800]" />
                    <span className="font-mono-num text-[32px] font-bold tracking-tight text-white">
                      {revenueStats
                        ? revenueStats.availableBalance.toLocaleString('ru-RU')
                        : balanceInfo
                          ? balanceInfo.balance.toLocaleString('ru-RU')
                          : '0'}
                    </span>
                  </div>
                  <div className="mt-1 text-[13.5px] text-white/50">
                    Доступный баланс Telegram Stars
                  </div>
                  {revenueStats && revenueStats.usdRate > 0 && (
                    <div className="mt-1 font-mono-num text-[12.5px] text-white/40">
                      ≈ $
                      {(revenueStats.availableBalance * revenueStats.usdRate).toFixed(2)}
                    </div>
                  )}
                  {revenueStats && (
                    <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/[0.08] pt-3.5 text-left">
                      <div>
                        <div className="font-mono-num text-[16px] font-semibold text-white">
                          {revenueStats.currentBalance.toLocaleString('ru-RU')}
                        </div>
                        <div className="text-[12px] text-white/45">Текущий баланс</div>
                      </div>
                      <div>
                        <div className="font-mono-num text-[16px] font-semibold text-white">
                          {revenueStats.overallRevenue.toLocaleString('ru-RU')}
                        </div>
                        <div className="text-[12px] text-white/45">Всего заработано</div>
                      </div>
                    </div>
                  )}
                </div>

                {revenueStats?.revenueGraph && (
                  <GraphCardSlot
                    graph={revenueStats.revenueGraph}
                    sectionLabel="Доход в звёздах"
                  />
                )}

                {balanceInfo && balanceInfo.transactions.length > 0 && (
                  <div>
                    <div className="mb-1.5 px-4 text-[12px] font-medium uppercase tracking-[0.04em] text-white/45">
                      Последние операции
                    </div>
                    <div className="overflow-hidden rounded-[22px] border border-white/[0.11] bg-white/[0.06] divide-y divide-white/[0.08] backdrop-blur-xl">
                      {balanceInfo.transactions.slice(0, 20).map((tx) => (
                        <div
                          key={tx.id}
                          className="flex items-center justify-between gap-3 px-4 py-3"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-[14px] font-medium text-white">
                              {tx.senderName || tx.title || 'Звёздная реакция'}
                            </div>
                            <div className="text-[12px] text-white/45">
                              {new Date(tx.date * 1000).toLocaleString('ru-RU', {
                                day: 'numeric',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </div>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 font-mono-num text-[14px] font-semibold ${
                              tx.stars >= 0 ? 'text-[#34C759]' : 'text-[#FF453A]'
                            }`}
                          >
                            {tx.stars >= 0 ? '+' : ''}
                            {tx.stars}
                            <Star className="h-3.5 w-3.5 fill-[#FFB800] text-[#FFB800]" />
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};
