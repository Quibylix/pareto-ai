import Decimal from "decimal.js";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { ComparisonPoint } from "@/lib/pareto";
import {
  compareDecimalStrings,
  coordinateKey,
  formatAxisCost,
  formatAxisQ,
  formatQ,
  formatUsd,
  matchesSearch,
  truncateLabel,
} from "@/components/format";

const WIDTH = 840;
const HEIGHT = 440;
const MIN_RENDERED_WIDTH = 760;
const POINTER_HIT_RADIUS = 25;
const POINTER_HIT_RADIUS_SQ = POINTER_HIT_RADIUS * POINTER_HIT_RADIUS;
const HIT_DISTANCE_EPSILON = 1e-9;
const DISTANCE_TIE_RELATIVE_TOLERANCE = 1e-9;
const FOCUS_RING_RADIUS = 25;
const MARGIN = { top: 30, right: 26, bottom: 68, left: 74 };
const PLOT_LEFT = MARGIN.left;
const PLOT_RIGHT = WIDTH - MARGIN.right;
const PLOT_TOP = MARGIN.top;
const PLOT_BOTTOM = HEIGHT - MARGIN.bottom;
const PLOT_WIDTH = PLOT_RIGHT - PLOT_LEFT;
const PLOT_HEIGHT = PLOT_BOTTOM - PLOT_TOP;
const MAX_X_TICKS = 8;
const COORDINATE_SCALE = 1000;
const ChartDecimal = Decimal.clone({ precision: 40 });

// Keep SVG geometry identical across runtimes. Engine math functions can
// differ in the last bit, which React reports as a hydration mismatch.
function roundCoordinate(value: number): number {
  return Math.round(value * COORDINATE_SCALE) / COORDINATE_SCALE;
}

type ParetoChartProps = {
  points: ComparisonPoint[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  searchQuery: string;
};

type PlottedPoint = {
  point: ComparisonPoint;
  key: string;
  cx: number;
  cy: number;
  isFrontier: boolean;
  matchesQuery: boolean;
};

type CostScale = {
  decimal: Decimal;
  log10: number | null;
};

function log10FromDecimal(value: Decimal): number {
  return ChartDecimal.log10(value).toNumber();
}

function parseCostScale(cost: string): CostScale {
  let decimal: Decimal;
  try {
    decimal = new Decimal(cost);
  } catch {
    return { decimal: new Decimal(0), log10: null };
  }
  if (!decimal.isFinite() || !decimal.gt(0)) {
    return { decimal, log10: null };
  }
  return { decimal, log10: log10FromDecimal(decimal) };
}

function formatAxisCostAtLog(log10: number): string {
  if (!Number.isFinite(log10)) return "";
  if (log10 >= -6 && log10 <= 20) {
    return formatAxisCost(ChartDecimal.pow(10, log10).toNumber());
  }
  const exponent = Math.floor(log10);
  const mantissa = ChartDecimal.pow(10, log10 - exponent).toNumber();
  const rounded = Number(mantissa.toPrecision(3));
  return `$${rounded}e${exponent >= 0 ? "+" : ""}${exponent}`;
}

function stepAfterPath(coordinates: Array<{ x: number; y: number }>): string {
  if (coordinates.length < 2) return "";
  let path = `M ${coordinates[0].x} ${coordinates[0].y}`;
  for (let index = 1; index < coordinates.length; index += 1) {
    path += ` H ${coordinates[index].x} V ${coordinates[index].y}`;
  }
  return path;
}

type SvgScreenMatrix = {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
};

function readSvgScreenMatrix(svg: SVGSVGElement): SvgScreenMatrix | null {
  if (typeof svg.getScreenCTM !== "function") return null;
  let raw: Partial<SvgScreenMatrix> | null;
  try {
    raw = svg.getScreenCTM() as Partial<SvgScreenMatrix> | null;
  } catch {
    return null;
  }
  if (!raw) return null;
  const matrix: SvgScreenMatrix = {
    a: raw.a ?? 1,
    b: raw.b ?? 0,
    c: raw.c ?? 0,
    d: raw.d ?? 1,
    e: raw.e ?? 0,
    f: raw.f ?? 0,
  };
  return [matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f].every(
    (value) => typeof value === "number" && Number.isFinite(value),
  )
    ? matrix
    : null;
}

function createSvgClientMapper(
  svg: SVGSVGElement,
): (x: number, y: number) => { x: number; y: number } {
  const matrix = readSvgScreenMatrix(svg);
  if (matrix) {
    return (x, y) => ({
      x: matrix.a * x + matrix.c * y + matrix.e,
      y: matrix.b * x + matrix.d * y + matrix.f,
    });
  }

  const rect = svg.getBoundingClientRect();
  if (
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height) &&
    rect.width > 0 &&
    rect.height > 0
  ) {
    const scale = Math.min(rect.width / WIDTH, rect.height / HEIGHT);
    const offsetX = rect.left + (rect.width - WIDTH * scale) / 2;
    const offsetY = rect.top + (rect.height - HEIGHT * scale) / 2;
    return (x, y) => ({
      x: offsetX + x * scale,
      y: offsetY + y * scale,
    });
  }

  return (x, y) => ({ x, y });
}

export function ParetoChart({
  points,
  selectedKey,
  onSelect,
  searchQuery,
}: ParetoChartProps) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const hoveredKeyRef = useRef<string | null>(null);
  const markerRefs = useRef<Map<string, SVGGElement>>(new Map());
  const scrollRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const suppressMouseCompatRef = useRef(false);
  const [canScroll, setCanScroll] = useState(false);

  const clearHover = useCallback((): void => {
    if (hoveredKeyRef.current !== null) {
      hoveredKeyRef.current = null;
      setHoveredKey(null);
    }
  }, []);

  const pointsSignature = points
    .map((point) => `${coordinateKey(point)}|${point.cost}|${point.intelligence}`)
    .join(";");

  useEffect(() => {
    clearHover();
  }, [clearHover, pointsSignature]);

  const hasPoints = points.length > 0;

  useEffect(() => {
    if (!hasPoints) return;
    const element = scrollRef.current;
    if (!element) return;
    const updateScrollState = () => {
      setCanScroll(element.scrollWidth > element.clientWidth + 1);
    };
    const handleResize = () => {
      updateScrollState();
      clearHover();
    };
    updateScrollState();
    window.addEventListener("resize", handleResize);
    window.addEventListener("scroll", clearHover, true);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(handleResize);
      observer.observe(element);
      if (element.firstElementChild) {
        observer.observe(element.firstElementChild);
      }
    }
    return () => {
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("scroll", clearHover, true);
      observer?.disconnect();
    };
  }, [clearHover, hasPoints]);

  if (points.length === 0) {
    return (
      <div
        role="status"
        className="flex min-h-64 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/10 bg-zinc-950/60 p-8 text-center"
      >
        <p className="font-medium text-zinc-200">
          No comparable models to plot yet.
        </p>
        <p className="max-w-md text-sm leading-6 text-zinc-500">
          In-scope models with missing or unusable intelligence or pricing data
          are listed under Not compared below.
        </p>
      </div>
    );
  }

  const costScales = new Map<string, CostScale>();
  for (const point of points) {
    if (!costScales.has(point.cost)) {
      costScales.set(point.cost, parseCostScale(point.cost));
    }
  }
  const scaleForCost = (cost: string): CostScale =>
    costScales.get(cost) ?? parseCostScale(cost);

  const hasFree = Array.from(costScales.values()).some((scale) =>
    scale.decimal.isZero(),
  );
  const positiveCosts = Array.from(costScales.values())
    .filter(
      (scale): scale is CostScale & { log10: number } =>
        scale.log10 !== null,
    )
    .sort((a, b) => a.decimal.comparedTo(b.decimal));

  const freeLaneWidth = hasFree ? Math.min(76, PLOT_WIDTH * 0.16) : 0;
  const freeLeft = PLOT_LEFT;
  const freeRight = freeLeft + freeLaneWidth;
  const positiveLeft = hasFree ? freeRight + 18 : PLOT_LEFT;
  const positiveRight = PLOT_RIGHT;

  let logMin = 0;
  let logMax = 1;
  if (positiveCosts.length > 0) {
    const logs = positiveCosts.map((scale) => scale.log10);
    let min = Math.min(...logs);
    let max = Math.max(...logs);
    if (min === max) {
      const pad = Math.max(0.6, Math.abs(min) * 1e-9);
      min -= pad;
      max += pad;
    } else {
      const pad = (max - min) * 0.08;
      min -= pad;
      max += pad;
    }
    if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
      const center = Number.isFinite(min) ? min : 0;
      min = center - 1;
      max = center + 1;
    }
    logMin = min;
    logMax = max;
  }

  const xForLog = (log10: number): number => {
    if (positiveCosts.length === 0) {
      return roundCoordinate((positiveLeft + positiveRight) / 2);
    }
    const t = (log10 - logMin) / (logMax - logMin);
    return roundCoordinate(positiveLeft + t * (positiveRight - positiveLeft));
  };

  const xForScale = (scale: CostScale): number =>
    scale.log10 === null
      ? freeLeft + freeLaneWidth / 2
      : xForLog(scale.log10);

  const qs = points.map((point) => point.intelligence);
  const rawQMin = Math.min(...qs);
  const rawQMax = Math.max(...qs);
  let qMin = rawQMin;
  let qMax = rawQMax;
  if (qMin === qMax) {
    const pad = Math.max(1, Math.abs(qMin) * 0.06);
    qMin -= pad;
    qMax += pad;
  } else {
    const pad = (qMax - qMin) * 0.1;
    qMin -= pad;
    qMax += pad;
  }

  const yForQ = (value: number): number => {
    const t = (value - qMin) / (qMax - qMin);
    return roundCoordinate(PLOT_BOTTOM - t * PLOT_HEIGHT);
  };

  const plotted: PlottedPoint[] = points.map((point) => {
    return {
      point,
      key: coordinateKey(point),
      cx: xForScale(scaleForCost(point.cost)),
      cy: yForQ(point.intelligence),
      isFrontier: point.isFrontier,
      matchesQuery:
        searchQuery.trim().length > 0 &&
        point.models.some((model) => matchesSearch(model.name, searchQuery)),
    };
  });

  // Draw dominated points first so frontier markers stay on top.
  const orderedPoints = [...plotted].sort(
    (a, b) => Number(a.isFrontier) - Number(b.isFrontier),
  );

  const frontierOrdered = plotted
    .filter((entry) => entry.isFrontier)
    .sort((a, b) => compareDecimalStrings(a.point.cost, b.point.cost));
  const frontierPath = stepAfterPath(
    frontierOrdered.map((entry) => ({ x: entry.cx, y: entry.cy })),
  );

  const yTicks = Array.from(
    { length: 5 },
    (_, index) => qMin + ((qMax - qMin) * index) / 4,
  );

  let xTicks: Array<{
    key: string;
    log10: number;
    x: number;
    label: string;
  }> = [];
  if (positiveCosts.length > 0) {
    if (positiveCosts.length === 1) {
      const only = positiveCosts[0];
      xTicks = [
        {
          key: `single-${only.log10}`,
          log10: only.log10,
          x: xForLog(only.log10),
          label: formatAxisCostAtLog(only.log10),
        },
      ];
    } else {
      const firstExponent = Math.ceil(logMin);
      const lastExponent = Math.floor(logMax);
      const exponentCount = lastExponent - firstExponent + 1;
      if (exponentCount >= 2) {
        const step = Math.max(1, Math.ceil(exponentCount / MAX_X_TICKS));
        const ticks: Array<{
          key: string;
          log10: number;
          x: number;
          label: string;
        }> = [];
        for (
          let exponent = firstExponent;
          exponent <= lastExponent;
          exponent += step
        ) {
          ticks.push({
            key: `power-${exponent}`,
            log10: exponent,
            x: xForLog(exponent),
            label: formatAxisCostAtLog(exponent),
          });
        }
        xTicks = ticks;
      } else {
        const min = positiveCosts[0];
        const max = positiveCosts[positiveCosts.length - 1];
        const midLog = (min.log10 + max.log10) / 2;
        const fallbackLogs = [min.log10, midLog, max.log10];
        xTicks = fallbackLogs.map((log, index) => ({
          key: `fallback-${index}`,
          log10: log,
          x: xForLog(log),
          label: formatAxisCostAtLog(log),
        }));
      }
    }
  }

  // Roving focus follows reading order: increasing cost, then increasing Q.
  const navigationOrder = [...plotted].sort((a, b) => {
    const costOrder = compareDecimalStrings(a.point.cost, b.point.cost);
    if (costOrder !== 0) return costOrder;
    if (a.point.intelligence !== b.point.intelligence) {
      return a.point.intelligence - b.point.intelligence;
    }
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
  const navigationKeys = navigationOrder.map((entry) => entry.key);
  const activeIndex = activeKey === null ? -1 : navigationKeys.indexOf(activeKey);
  const selectedIndex =
    selectedKey === null ? -1 : navigationKeys.indexOf(selectedKey);
  const rovingIndex =
    activeIndex >= 0 ? activeIndex : selectedIndex >= 0 ? selectedIndex : 0;
  const rovingKey = navigationKeys[rovingIndex] ?? null;
  const hoveredPointKey =
    hoveredKey !== null && navigationKeys.includes(hoveredKey)
      ? hoveredKey
      : null;

  const focusMarkerAt = (index: number): void => {
    if (navigationKeys.length === 0) return;
    const clamped = Math.min(
      navigationKeys.length - 1,
      Math.max(0, index),
    );
    const targetKey = navigationKeys[clamped];
    setActiveKey(targetKey);
    markerRefs.current.get(targetKey)?.focus();
  };

  const selectKey = (key: string): void => {
    setActiveKey(key);
    onSelect(key);
  };

  const nearestKeyAt = (clientX: number, clientY: number): string | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const mapPoint = createSvgClientMapper(svg);
    let nearestKey: string | null = null;
    let nearestDistanceSq = Number.POSITIVE_INFINITY;
    const hitRadiusSq =
      POINTER_HIT_RADIUS_SQ +
      Math.max(
        HIT_DISTANCE_EPSILON,
        POINTER_HIT_RADIUS_SQ * DISTANCE_TIE_RELATIVE_TOLERANCE,
      );
    // Iterate in reading order and keep the first point on an approximate tie.
    for (const entry of navigationOrder) {
      const screen = mapPoint(entry.cx, entry.cy);
      const dx = screen.x - clientX;
      const dy = screen.y - clientY;
      const distanceSq = dx * dx + dy * dy;
      if (distanceSq > hitRadiusSq) continue;
      if (nearestKey === null) {
        nearestDistanceSq = distanceSq;
        nearestKey = entry.key;
        continue;
      }
      const tieTolerance = Math.max(
        HIT_DISTANCE_EPSILON,
        nearestDistanceSq * DISTANCE_TIE_RELATIVE_TOLERANCE,
      );
      if (distanceSq < nearestDistanceSq - tieTolerance) {
        nearestDistanceSq = distanceSq;
        nearestKey = entry.key;
      }
    }
    return nearestKey;
  };

  const updateHoverAt = (clientX: number, clientY: number): void => {
    const nextKey = nearestKeyAt(clientX, clientY);
    if (hoveredKeyRef.current !== nextKey) {
      hoveredKeyRef.current = nextKey;
      setHoveredKey(nextKey);
    }
  };

  const handlePointerMove = (
    event: ReactPointerEvent<SVGSVGElement>,
  ): void => {
    const pointerType = event.pointerType || "mouse";
    if (pointerType === "touch") {
      suppressMouseCompatRef.current = true;
      clearHover();
      return;
    }
    suppressMouseCompatRef.current = false;
    updateHoverAt(event.clientX, event.clientY);
  };

  const handleMouseMove = (event: ReactMouseEvent<SVGSVGElement>): void => {
    if (suppressMouseCompatRef.current) return;
    updateHoverAt(event.clientX, event.clientY);
  };

  const handlePointerLeave = (): void => {
    clearHover();
  };

  const handleMouseLeave = (): void => {
    clearHover();
  };

  const isLeavingSvg = (
    currentTarget: SVGSVGElement,
    relatedTarget: EventTarget | null,
  ): boolean =>
    !(relatedTarget instanceof Node && currentTarget.contains(relatedTarget));

  const handlePointerOut = (
    event: ReactPointerEvent<SVGSVGElement>,
  ): void => {
    if (isLeavingSvg(event.currentTarget, event.relatedTarget)) {
      clearHover();
    }
  };

  const handleMouseOut = (event: ReactMouseEvent<SVGSVGElement>): void => {
    if (isLeavingSvg(event.currentTarget, event.relatedTarget)) {
      clearHover();
    }
  };

  const handlePointerDown = (
    event: ReactPointerEvent<SVGSVGElement>,
  ): void => {
    if ((event.pointerType || "mouse") === "touch") {
      suppressMouseCompatRef.current = true;
      clearHover();
    } else {
      suppressMouseCompatRef.current = false;
    }
  };

  const handlePointerUp = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if ((event.pointerType || "mouse") === "touch") {
      suppressMouseCompatRef.current = true;
      clearHover();
    } else {
      suppressMouseCompatRef.current = false;
    }
  };

  const handlePointerCancel = (
    event: ReactPointerEvent<SVGSVGElement>,
  ): void => {
    if ((event.pointerType || "mouse") === "touch") {
      suppressMouseCompatRef.current = true;
    } else {
      suppressMouseCompatRef.current = false;
    }
    clearHover();
  };

  const handleTouchStart = (): void => {
    suppressMouseCompatRef.current = true;
    clearHover();
  };

  const handleTouchEnd = (): void => {
    suppressMouseCompatRef.current = true;
    clearHover();
  };

  const handleTouchCancel = (): void => {
    suppressMouseCompatRef.current = true;
    clearHover();
  };

  const handleMarkerClick = (
    event: ReactMouseEvent<SVGGElement>,
    key: string,
  ): void => {
    // Markers are not pointer hit targets, so a click that reaches one is a
    // non-pointer or assistive activation and selects that marker directly.
    event.stopPropagation();
    selectKey(key);
  };

  const handleChartClick = (event: ReactMouseEvent<SVGSVGElement>): void => {
    const nearestKey = nearestKeyAt(event.clientX, event.clientY);
    if (nearestKey !== null) {
      selectKey(nearestKey);
    }
  };

  const handleKeyDown = (
    event: KeyboardEvent<SVGGElement>,
    key: string,
  ): void => {
    const currentIndex = navigationKeys.indexOf(key);
    const baseIndex = currentIndex >= 0 ? currentIndex : rovingIndex;

    if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      focusMarkerAt(baseIndex - 1);
      return;
    }
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      focusMarkerAt(baseIndex + 1);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      focusMarkerAt(0);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      focusMarkerAt(navigationKeys.length - 1);
      return;
    }
    if (
      event.key === "Enter" ||
      event.key === " " ||
      event.key === "Spacebar"
    ) {
      event.preventDefault();
      selectKey(key);
    }
  };

  return (
    <div
      ref={scrollRef}
      role="region"
      aria-label="Scrollable chart"
      tabIndex={canScroll ? 0 : undefined}
      className="w-full overflow-x-auto overscroll-x-contain rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
      onScroll={clearHover}
    >
      <div style={{ minWidth: MIN_RENDERED_WIDTH }}>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="block h-auto w-full"
          preserveAspectRatio="xMidYMid meet"
          role="group"
          aria-label="Scatter plot of intelligence versus weighted cost. Full values are listed in the tables below."
          aria-describedby="chart-description"
          style={{ cursor: hoveredPointKey ? "pointer" : "default" }}
          onPointerMove={handlePointerMove}
          onPointerOut={handlePointerOut}
          onPointerLeave={handlePointerLeave}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onMouseMove={handleMouseMove}
          onMouseOut={handleMouseOut}
          onMouseLeave={handleMouseLeave}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchCancel}
          onClick={handleChartClick}
        >
        <title>Intelligence versus weighted cost</title>

        {/* Plot background */}
        <rect
          x={PLOT_LEFT}
          y={PLOT_TOP}
          width={PLOT_WIDTH}
          height={PLOT_HEIGHT}
          fill="rgba(24, 24, 27, 0.72)"
          stroke="rgba(255, 255, 255, 0.1)"
          strokeWidth="1"
        />

        {hasFree ? (
          <g>
            <rect
              x={freeLeft}
              y={PLOT_TOP}
              width={freeLaneWidth}
              height={PLOT_HEIGHT}
              fill="rgba(245, 158, 11, 0.08)"
              stroke="rgba(245, 158, 11, 0.35)"
              strokeWidth="1"
            />
            <line
              x1={freeRight}
              y1={PLOT_TOP}
              x2={freeRight}
              y2={PLOT_BOTTOM}
              stroke="rgba(245, 158, 11, 0.45)"
              strokeWidth="1"
              strokeDasharray="4 4"
            />
            <text
              x={freeLeft + freeLaneWidth / 2}
              y={PLOT_BOTTOM + 24}
              textAnchor="middle"
              fontSize="12"
              fontWeight="600"
              fill="#fbbf24"
            >
              Free
            </text>
          </g>
        ) : null}

        {/* Horizontal grid and y ticks */}
        {yTicks.map((tick) => {
          const y = yForQ(tick);
          return (
            <g key={`y-${tick}`}>
              <line
                x1={PLOT_LEFT}
                y1={y}
                x2={PLOT_RIGHT}
                y2={y}
                stroke="rgba(255, 255, 255, 0.07)"
                strokeWidth="1"
              />
              <text
                x={PLOT_LEFT - 12}
                y={y + 4}
                textAnchor="end"
                fontSize="11"
                fill="#a1a1aa"
              >
                {formatAxisQ(tick)}
              </text>
            </g>
          );
        })}

        {/* Vertical grid and x ticks */}
        {xTicks.map((tick) => (
          <g key={`x-${tick.key}`}>
            <line
              x1={tick.x}
              y1={PLOT_TOP}
              x2={tick.x}
              y2={PLOT_BOTTOM}
              stroke="rgba(255, 255, 255, 0.07)"
              strokeWidth="1"
            />
            <text
              x={tick.x}
              y={PLOT_BOTTOM + 24}
              textAnchor="middle"
              fontSize="11"
              fill="#a1a1aa"
            >
              {tick.label}
            </text>
          </g>
        ))}

        {/* Axis titles */}
        <text
          x={(PLOT_LEFT + PLOT_RIGHT) / 2}
          y={HEIGHT - 14}
          textAnchor="middle"
          fontSize="12"
          fill="#d4d4d8"
        >
          {positiveCosts.length > 0
            ? "Cost (USD per 1M tokens, log scale)"
            : "Cost (USD per 1M tokens)"}
        </text>
        <text
          x={20}
          y={(PLOT_TOP + PLOT_BOTTOM) / 2}
          textAnchor="middle"
          fontSize="12"
          fill="#d4d4d8"
          transform={`rotate(-90 20 ${(PLOT_TOP + PLOT_BOTTOM) / 2})`}
        >
          Intelligence (Q)
        </text>

        {/* Step-after frontier line */}
        {frontierPath ? (
          <path
            d={frontierPath}
            fill="none"
            stroke="#fcd34d"
            strokeWidth="2.5"
            strokeLinejoin="round"
            strokeLinecap="round"
            opacity="0.9"
            pointerEvents="none"
          />
        ) : null}

        {/* Coordinate markers */}
        {orderedPoints.map((entry) => {
          const { point, key, cx, cy, isFrontier, matchesQuery } = entry;
          const isSelected = key === selectedKey;
          const isHovered = key === hoveredPointKey;
          const modelCount = point.models.length;
          const firstName = point.models[0]?.name ?? "Unknown model";
          const namesLabel = point.models.map((model) => model.name).join(", ");
          const ariaLabel = `${namesLabel}${
            modelCount > 1 ? ` (${modelCount} models)` : ""
          }. Intelligence ${formatQ(
            point.intelligence,
          )} (Q), weighted cost ${formatUsd(
            point.cost,
          )} per 1M tokens. ${
            isFrontier ? "On the Pareto frontier" : "Dominated"
          }.`;

          const countOnLeft = cx > PLOT_RIGHT - 52;
          const countX = isFrontier
            ? cx
            : cx + (countOnLeft ? -10 : 10);
          const countAnchor = isFrontier
            ? "middle"
            : countOnLeft
              ? "end"
              : "start";
          const countY = isFrontier ? cy + 25 : cy - 8;

          let frontierLabelX = cx;
          let frontierLabelAnchor: "start" | "middle" | "end" = "middle";
          if (cx > PLOT_RIGHT - 120) {
            frontierLabelX = cx + 8;
            frontierLabelAnchor = "end";
          } else if (cx < PLOT_LEFT + 60) {
            frontierLabelX = cx - 8;
            frontierLabelAnchor = "start";
          } else if (cx < PLOT_LEFT + 120) {
            frontierLabelX = cx + 8;
            frontierLabelAnchor = "start";
          }
          const frontierLabelY = Math.max(PLOT_TOP + 14, cy - 18);

          return (
            <g
              key={key}
              ref={(node) => {
                if (node) {
                  markerRefs.current.set(key, node);
                } else {
                  markerRefs.current.delete(key);
                }
              }}
              role="button"
              tabIndex={key === rovingKey ? 0 : -1}
              aria-label={ariaLabel}
              aria-pressed={isSelected}
              className="chart-point"
              pointerEvents="none"
              style={{ pointerEvents: "none" }}
              onFocus={() => setActiveKey(key)}
              onClick={(event) => handleMarkerClick(event, key)}
              onKeyDown={(event) => handleKeyDown(event, key)}
            >
              <title>{ariaLabel}</title>
              <circle
                cx={cx}
                cy={cy}
                r={FOCUS_RING_RADIUS}
                fill="none"
                className="chart-focus-ring"
                strokeWidth="2"
                pointerEvents="none"
              />

              {matchesQuery ? (
                <circle
                  cx={cx}
                  cy={cy}
                  r={15}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="1.5"
                  strokeDasharray="2 3"
                  pointerEvents="none"
                />
              ) : null}

              {isSelected ? (
                <circle
                  cx={cx}
                  cy={cy}
                  r={14}
                  fill="none"
                  stroke="#e4e4e7"
                  strokeWidth="1.5"
                  strokeDasharray="3 2"
                  pointerEvents="none"
                />
              ) : null}

              {isFrontier ? (
                <>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={11}
                    fill="none"
                    stroke="#fcd34d"
                    strokeWidth="1.5"
                    opacity="0.65"
                    pointerEvents="none"
                  />
                  <circle
                    cx={cx}
                    cy={cy}
                    r={7}
                    fill="#fbbf24"
                    stroke="#fef3c7"
                    strokeWidth="1.5"
                    className="chart-marker"
                    style={
                      isHovered ? { filter: "brightness(1.25)" } : undefined
                    }
                  />
                </>
              ) : (
                <path
                  d={`M ${cx} ${cy - 5.5} L ${cx + 5.5} ${cy} L ${cx} ${
                    cy + 5.5
                  } L ${cx - 5.5} ${cy} Z`}
                  fill="#71717a"
                  stroke="#d4d4d8"
                  strokeWidth="1"
                  className="chart-marker"
                  style={
                    isHovered ? { filter: "brightness(1.25)" } : undefined
                  }
                />
              )}

              {modelCount > 1 ? (
                <text
                  x={countX}
                  y={countY}
                  textAnchor={countAnchor}
                  fontSize="11"
                  fontWeight="500"
                  fill="#e4e4e7"
                  pointerEvents="none"
                >
                  {modelCount} models
                </text>
              ) : null}

              {isFrontier ? (
                <text
                  x={frontierLabelX}
                  y={frontierLabelY}
                  textAnchor={frontierLabelAnchor}
                  fontSize="11"
                  fontWeight="600"
                  fill="#fde68a"
                  pointerEvents="none"
                >
                  {truncateLabel(firstName)}
                  {modelCount > 1 ? ` +${modelCount - 1}` : ""}
                </text>
              ) : null}
            </g>
          );
        })}
        </svg>
      </div>
    </div>
  );
}
