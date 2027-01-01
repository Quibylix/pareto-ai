"use client";

import Decimal from "decimal.js";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import {
  DEFAULT_RATIO,
  buildComparison,
  weightedCostPerMillion,
  type ComparableModel,
  type ComparisonPoint,
  type InputOutputRatio,
  type MissingDataCategory,
  type ModelSnapshot,
} from "@/lib/pareto";
import { ParetoChart } from "@/components/pareto-chart";
import {
  MISSING_FIELD_LABELS,
  compareDecimalStrings,
  coordinateKey,
  formatFetchedAt,
  formatPricePerMillion,
  formatQ,
  formatUsd,
} from "@/components/format";

export type ParetoExplorerProps = {
  snapshot: ModelSnapshot;
};

type ModelRow = {
  model: ComparableModel;
  point: ComparisonPoint;
  cost: string;
};

const CATEGORY_ORDER: MissingDataCategory[] = [
  "intelligence",
  "pricing",
  "both",
];

const CATEGORY_TITLES: Record<MissingDataCategory, string> = {
  intelligence: "Missing or unusable intelligence",
  pricing: "Missing or unusable pricing",
  both: "Missing or unusable intelligence and pricing (both)",
};

type ParsedPercent = {
  value: number;
  display: string;
  complementValue: number;
  complementDisplay: string;
};

const COMPLETE_PERCENT_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
const PARTIAL_PERCENT_PATTERN = /^[+-]?\.?$/;

function formatPercentValue(value: number): string {
  return new Decimal(value).toFixed();
}

function parsePercent(raw: string): ParsedPercent | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  let parsed: Decimal;
  try {
    parsed = new Decimal(trimmed);
  } catch {
    return null;
  }
  if (!parsed.isFinite()) return null;

  const clamped = parsed.lt(0)
    ? new Decimal(0)
    : parsed.gt(100)
      ? new Decimal(100)
      : parsed;
  const rounded = clamped.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const normalized = rounded.isZero() ? new Decimal(0) : rounded;
  const complement = new Decimal(100).minus(normalized);

  return {
    value: normalized.toNumber(),
    display: normalized.toFixed(),
    complementValue: complement.toNumber(),
    complementDisplay: complement.toFixed(),
  };
}

function PercentInput({
  id,
  label,
  text,
  onChange,
  onBlur,
}: {
  id: string;
  label: string;
  text: string;
  onChange: (raw: string) => void;
  onBlur: () => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label
        htmlFor={id}
        className="text-xs font-medium uppercase tracking-[0.14em] text-zinc-400"
      >
        {label}
      </label>
      <div className="flex items-center gap-1.5">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
          className="w-24 rounded-xl border border-white/15 bg-zinc-950/80 px-3 py-2 font-mono text-base text-zinc-100 tabular-nums outline-none transition focus:border-amber-300/70 focus:ring-2 focus:ring-amber-300/30"
        />
        <span aria-hidden="true" className="text-sm text-zinc-500">
          %
        </span>
      </div>
    </div>
  );
}

function ScrollableTableRegion({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const regionRef = useRef<HTMLDivElement>(null);
  const [canScroll, setCanScroll] = useState(false);

  useEffect(() => {
    const element = regionRef.current;
    if (!element) {
      setCanScroll(false);
      return;
    }
    const updateScrollState = () => {
      setCanScroll(element.scrollWidth > element.clientWidth + 1);
    };
    updateScrollState();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateScrollState);
      return () => window.removeEventListener("resize", updateScrollState);
    }
    const observer = new ResizeObserver(updateScrollState);
    observer.observe(element);
    if (element.firstElementChild) {
      observer.observe(element.firstElementChild);
    }
    return () => observer.disconnect();
  }, [children]);

  return (
    <div
      ref={regionRef}
      role="region"
      aria-label={label}
      tabIndex={canScroll ? 0 : undefined}
      className="mt-4 overflow-x-auto overscroll-x-contain rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
    >
      {children}
    </div>
  );
}

function SearchIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-500"
    >
      <circle cx="9" cy="9" r="5.5" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="m13.5 13.5 3 3"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ParetoExplorer({
  snapshot,
}: ParetoExplorerProps): ReactElement {
  const [ratio, setRatio] = useState<InputOutputRatio>({
    input: DEFAULT_RATIO.input,
    output: DEFAULT_RATIO.output,
  });
  const [inputText, setInputText] = useState(String(DEFAULT_RATIO.input));
  const [outputText, setOutputText] = useState(String(DEFAULT_RATIO.output));
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [notComparedExpanded, setNotComparedExpanded] = useState(false);

  const updatePercent = (field: "input" | "output", raw: string): void => {
    const setEditedText = field === "input" ? setInputText : setOutputText;
    if (raw.trim() === "") {
      setEditedText("");
      return;
    }
    const trimmed = raw.trim();
    if (!COMPLETE_PERCENT_PATTERN.test(trimmed)) {
      if (PARTIAL_PERCENT_PATTERN.test(trimmed)) {
        setEditedText(raw);
      }
      return;
    }
    const parsed = parsePercent(trimmed);
    if (!parsed) return;
    setSelectedKey(null);
    setEditedText(raw);
    if (field === "input") {
      setOutputText(parsed.complementDisplay);
      setRatio({ input: parsed.value, output: parsed.complementValue });
    } else {
      setInputText(parsed.complementDisplay);
      setRatio({ input: parsed.complementValue, output: parsed.value });
    }
  };

  const updateInput = (raw: string): void => updatePercent("input", raw);
  const updateOutput = (raw: string): void => updatePercent("output", raw);

  const comparison = useMemo(
    () => buildComparison(snapshot.models, ratio),
    [snapshot.models, ratio],
  );

  const allRows = useMemo<ModelRow[]>(() => {
    const rows = comparison.flatMap((point) =>
      point.models.map((model) => ({
        model,
        point,
        cost: weightedCostPerMillion(model, ratio),
      })),
    );
    return rows.sort((a, b) => {
      const costOrder = compareDecimalStrings(a.cost, b.cost);
      if (costOrder !== 0) return costOrder;
      if (a.point.intelligence !== b.point.intelligence) {
        return b.point.intelligence - a.point.intelligence;
      }
      if (a.model.name !== b.model.name) {
        return a.model.name < b.model.name ? -1 : 1;
      }
      return a.model.id < b.model.id ? -1 : 1;
    });
  }, [comparison, ratio]);

  const frontierRows = useMemo(
    () => allRows.filter((row) => row.point.isFrontier),
    [allRows],
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredAllRows = normalizedQuery
    ? allRows.filter((row) =>
        row.model.name.toLowerCase().includes(normalizedQuery),
      )
    : allRows;
  const filteredFrontierRows = normalizedQuery
    ? frontierRows.filter((row) =>
        row.model.name.toLowerCase().includes(normalizedQuery),
      )
    : frontierRows;

  const selectedPoint = useMemo(() => {
    if (!selectedKey) return null;
    return (
      comparison.find((point) => coordinateKey(point) === selectedKey) ?? null
    );
  }, [comparison, selectedKey]);

  const notComparedGroups = CATEGORY_ORDER.map((category) => ({
    category,
    title: CATEGORY_TITLES[category],
    entries: snapshot.notCompared.filter(
      (entry) => entry.category === category,
    ),
  })).filter((group) => group.entries.length > 0);

  const counts = snapshot.counts;

  return (
    <div className="space-y-6">
      {/* Coverage summary */}
      <section
        aria-labelledby="coverage-heading"
        className="rounded-2xl border border-white/10 bg-zinc-950/70 p-5 sm:p-6"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h2
              id="coverage-heading"
              className="font-mono text-xs uppercase tracking-[0.22em] text-amber-300/90"
            >
              Coverage
            </h2>
            <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
                <dt className="text-xs text-zinc-400">Total entries</dt>
                <dd className="mt-1 font-mono text-xl text-zinc-100 tabular-nums">
                  {counts.total}
                </dd>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
                <dt className="text-xs text-zinc-400">Compared</dt>
                <dd className="mt-1 font-mono text-xl text-zinc-100 tabular-nums">
                  {counts.compared}
                </dd>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
                <dt className="text-xs text-zinc-400">Not compared</dt>
                <dd className="mt-1 font-mono text-xl text-zinc-100 tabular-nums">
                  {counts.notCompared}
                </dd>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
                <dt className="text-xs text-zinc-400">Excluded by scope</dt>
                <dd className="mt-1 font-mono text-xl text-zinc-100 tabular-nums">
                  {counts.excluded}
                </dd>
              </div>
            </dl>
          </div>
          <div className="max-w-md text-sm leading-6 text-zinc-400 lg:text-right">
            <p>
              Snapshot fetched{" "}
              <time
                dateTime={snapshot.fetchedAt}
                className="text-zinc-200"
                suppressHydrationWarning
              >
                {formatFetchedAt(snapshot.fetchedAt)}
              </time>
            </p>
            <p className="mt-1 text-xs leading-5 text-zinc-500">
              Model catalog: OpenRouter. Intelligence scores: Artificial
              Analysis.
            </p>
          </div>
        </div>
      </section>

      {/* Controls */}
      <section
        aria-labelledby="controls-heading"
        className="rounded-2xl border border-white/10 bg-zinc-950/70 p-5 sm:p-6"
      >
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2
              id="controls-heading"
              className="text-lg font-medium tracking-tight text-zinc-100"
            >
              Cost weighting
            </h2>
            <p className="mt-1 max-w-xl text-sm leading-6 text-zinc-400">
              Weight prompt and completion prices to recalculate every cost, the
              frontier, and axis labels. Input and Output always total 100.
            </p>
            <div className="mt-4 flex flex-wrap items-end gap-4">
              <PercentInput
                id="input-percent"
                label="Input %"
                text={inputText}
                onChange={updateInput}
                onBlur={() => setInputText(formatPercentValue(ratio.input))}
              />
              <PercentInput
                id="output-percent"
                label="Output %"
                text={outputText}
                onChange={updateOutput}
                onBlur={() => setOutputText(formatPercentValue(ratio.output))}
              />
              <p
                aria-live="polite"
                className="pb-2 font-mono text-xs text-zinc-500"
              >
                {String(ratio.input)}:{String(ratio.output)}
              </p>
            </div>
          </div>

          <div className="flex w-full flex-col gap-1.5 lg:w-80">
            <label
              htmlFor="search-models"
              className="text-xs font-medium uppercase tracking-[0.14em] text-zinc-400"
            >
              Search models
            </label>
            <div className="relative">
              <SearchIcon />
              <input
                id="search-models"
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Filter tables by name"
                className="w-full rounded-xl border border-white/15 bg-zinc-950/80 py-2 pl-9 pr-3 text-sm text-zinc-100 outline-none transition placeholder:text-zinc-600 focus:border-amber-300/70 focus:ring-2 focus:ring-amber-300/30"
              />
            </div>
            <p className="text-xs leading-5 text-zinc-500">
              Search filters the tables and highlights chart matches. It never
              changes frontier membership.
            </p>
          </div>
        </div>
      </section>

      {/* Chart */}
      <section
        aria-labelledby="chart-heading"
        className="rounded-2xl border border-white/10 bg-zinc-950/70 p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2
              id="chart-heading"
              className="text-lg font-medium tracking-tight text-zinc-100"
            >
              Intelligence vs. weighted cost
            </h2>
            <p
              id="chart-description"
              className="mt-1 text-sm leading-6 text-zinc-400"
            >
              Higher intelligence and lower cost are better. Cost is USD per 1M
              tokens weighted {String(ratio.input)}% input /{" "}
              {String(ratio.output)}% output. Positive costs use a logarithmic
              scale; zero-cost models sit in the Free lane.
            </p>
          </div>
          <ul
            aria-label="Chart legend"
            className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-400"
          >
            <li className="flex items-center gap-2">
              <svg
                aria-hidden="true"
                viewBox="0 0 28 20"
                className="h-4 w-7 shrink-0"
              >
                <line
                  x1="1"
                  y1="10"
                  x2="27"
                  y2="10"
                  stroke="#fcd34d"
                  strokeWidth="2.5"
                />
                <circle
                  cx="14"
                  cy="10"
                  r="3.5"
                  fill="#fbbf24"
                  stroke="#fef3c7"
                  strokeWidth="1"
                />
              </svg>
              <span>Frontier: ringed circle, labelled, stepped line</span>
            </li>
            <li className="flex items-center gap-2">
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                className="h-4 w-5 shrink-0"
              >
                <path
                  d="M 10 4 L 15 10 L 10 16 L 5 10 Z"
                  fill="#71717a"
                  stroke="#d4d4d8"
                  strokeWidth="1"
                />
              </svg>
              <span>Dominated: muted diamond</span>
            </li>
          </ul>
        </div>

        <figure className="mt-5">
          <figcaption className="sr-only">
            Scatter plot of model intelligence against weighted cost. Every
            comparable model is represented, models with identical coordinates
            are grouped with a visible count, and frontier coordinates are
            ringed and labelled. Use the tables below for exact values.
          </figcaption>
          <ParetoChart
            points={comparison}
            selectedKey={selectedKey}
            onSelect={(key) =>
              setSelectedKey((current) => (current === key ? null : key))
            }
            searchQuery={searchQuery}
          />
        </figure>

        <div
          role="region"
          aria-label="Selected coordinate details"
          aria-live="polite"
          className={`mt-5 rounded-xl border p-4 transition-colors sm:p-5 ${
            selectedPoint
              ? "border-amber-300/40 bg-amber-300/[0.05]"
              : "border-white/10 bg-zinc-900/60"
          }`}
        >
          {selectedPoint ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-medium text-zinc-100">
                    Selected coordinate
                  </h3>
                  <p className="mt-1 text-sm text-zinc-400">
                    {selectedPoint.models.length === 1
                      ? "1 model at this coordinate"
                      : `${selectedPoint.models.length} models share this coordinate`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedKey(null)}
                  className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-zinc-300 transition hover:border-white/30 hover:text-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
                >
                  Close details
                </button>
              </div>

              <dl className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                  <dt className="text-xs text-zinc-400">Intelligence (Q)</dt>
                  <dd className="mt-1 font-mono text-lg text-zinc-100">
                    {formatQ(selectedPoint.intelligence)}
                  </dd>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                  <dt className="text-xs text-zinc-400">
                    Weighted cost (USD per 1M tokens)
                  </dt>
                  <dd className="mt-1 font-mono text-lg text-zinc-100">
                    {formatUsd(selectedPoint.cost)}
                  </dd>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                  <dt className="text-xs text-zinc-400">Frontier status</dt>
                  <dd className="mt-1 text-sm font-medium text-zinc-100">
                    {selectedPoint.isFrontier
                      ? "On the Pareto frontier"
                      : "Dominated"}
                  </dd>
                </div>
              </dl>

              <div>
                <h4 className="text-sm font-medium text-zinc-200">
                  Models at this coordinate
                </h4>
                <ul className="mt-2 space-y-2">
                  {selectedPoint.models.map((model) => (
                    <li
                      key={model.id}
                      className="rounded-lg border border-white/10 bg-zinc-950/60 p-3"
                    >
                      <p className="break-words text-sm font-medium text-zinc-100">
                        {model.name}
                      </p>
                      <dl className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
                        <div>
                          <dt className="text-zinc-400">
                            Prompt price (USD per 1M tokens)
                          </dt>
                          <dd className="mt-0.5 font-mono text-zinc-200">
                            {formatPricePerMillion(model.promptPrice)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-zinc-400">
                            Completion price (USD per 1M tokens)
                          </dt>
                          <dd className="mt-0.5 font-mono text-zinc-200">
                            {formatPricePerMillion(model.completionPrice)}
                          </dd>
                        </div>
                      </dl>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <p className="text-sm text-zinc-400">
              Select a point in the chart by clicking it or focusing it and
              pressing Enter to inspect its models, weighted cost, raw per-1M
              prices, and frontier status.
            </p>
          )}
        </div>
      </section>

      {/* Tables */}
      <section
        aria-labelledby="frontier-heading"
        className="rounded-2xl border border-white/10 bg-zinc-950/70 p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2
              id="frontier-heading"
              className="text-lg font-medium tracking-tight text-zinc-100"
            >
              Frontier models
            </h2>
            <p className="mt-1 text-sm text-zinc-400">
              Nondominated models at the current cost weighting, sorted by
              increasing weighted cost. Equivalent models each get their own
              row.
            </p>
          </div>
          <p className="font-mono text-xs text-zinc-500">
            {filteredFrontierRows.length} of {frontierRows.length} shown
          </p>
        </div>
        <ScrollableTableRegion label="Scrollable frontier models table">
          <table className="w-full min-w-[48rem] border-collapse text-left text-sm">
            <caption className="sr-only">
              Models on the Pareto frontier at the current input and output cost
              weighting, with intelligence, weighted cost, and raw prompt and
              completion prices per 1M tokens.
            </caption>
            <thead>
              <tr className="border-b border-white/10 text-xs uppercase tracking-wider text-zinc-400">
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Model
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Intelligence (Q)
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Weighted cost (USD per 1M tokens)
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Prompt price (USD per 1M tokens)
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Completion price (USD per 1M tokens)
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredFrontierRows.length > 0 ? (
                filteredFrontierRows.map((row) => (
                  <tr
                    key={row.model.id}
                    className="border-b border-white/5 last:border-0"
                  >
                    <th
                      scope="row"
                      className="max-w-72 break-words px-3 py-3 font-medium text-zinc-100"
                    >
                      {row.model.name}
                    </th>
                    <td className="px-3 py-3 font-mono text-zinc-300 tabular-nums">
                      {formatQ(row.point.intelligence)}
                    </td>
                    <td className="px-3 py-3 font-mono text-zinc-100 tabular-nums">
                      {formatUsd(row.cost)}
                    </td>
                    <td className="px-3 py-3 font-mono text-zinc-300 tabular-nums">
                      {formatPricePerMillion(row.model.promptPrice)}
                    </td>
                    <td className="px-3 py-3 font-mono text-zinc-300 tabular-nums">
                      {formatPricePerMillion(row.model.completionPrice)}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td
                    colSpan={5}
                    className="px-3 py-6 text-center text-sm text-zinc-400"
                  >
                    {normalizedQuery
                      ? "No frontier models match your search."
                      : "No frontier models are available."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </ScrollableTableRegion>
      </section>

      <section
        aria-labelledby="all-compared-heading"
        className="rounded-2xl border border-white/10 bg-zinc-950/70 p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2
              id="all-compared-heading"
              className="text-lg font-medium tracking-tight text-zinc-100"
            >
              All compared models
            </h2>
            <p className="mt-1 text-sm text-zinc-400">
              Every comparable model, including dominated coordinates. Costs
              reflect the current {String(ratio.input)}% input /{" "}
              {String(ratio.output)}% output weighting.
            </p>
          </div>
          <p className="font-mono text-xs text-zinc-500">
            {filteredAllRows.length} of {allRows.length} shown
          </p>
        </div>
        <ScrollableTableRegion label="Scrollable all compared models table">
          <table className="w-full min-w-[52rem] border-collapse text-left text-sm">
            <caption className="sr-only">
              All compared models with intelligence, current weighted cost, raw
              prompt and completion prices per 1M tokens, and frontier status.
            </caption>
            <thead>
              <tr className="border-b border-white/10 text-xs uppercase tracking-wider text-zinc-400">
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Model
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Intelligence (Q)
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Weighted cost (USD per 1M tokens)
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Prompt price (USD per 1M tokens)
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Completion price (USD per 1M tokens)
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredAllRows.length > 0 ? (
                filteredAllRows.map((row) => (
                  <tr
                    key={row.model.id}
                    className="border-b border-white/5 last:border-0"
                  >
                    <th
                      scope="row"
                      className="max-w-72 break-words px-3 py-3 font-medium text-zinc-100"
                    >
                      {row.model.name}
                    </th>
                    <td className="px-3 py-3 font-mono text-zinc-300 tabular-nums">
                      {formatQ(row.point.intelligence)}
                    </td>
                    <td className="px-3 py-3 font-mono text-zinc-100 tabular-nums">
                      {formatUsd(row.cost)}
                    </td>
                    <td className="px-3 py-3 font-mono text-zinc-300 tabular-nums">
                      {formatPricePerMillion(row.model.promptPrice)}
                    </td>
                    <td className="px-3 py-3 font-mono text-zinc-300 tabular-nums">
                      {formatPricePerMillion(row.model.completionPrice)}
                    </td>
                    <td className="px-3 py-3 text-xs text-zinc-300">
                      {row.point.isFrontier ? "Frontier" : "Dominated"}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td
                    colSpan={6}
                    className="px-3 py-6 text-center text-sm text-zinc-400"
                  >
                    {normalizedQuery
                      ? "No compared models match your search."
                      : "No comparable models are available."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </ScrollableTableRegion>
      </section>

      {/* Method */}
      <section
        aria-labelledby="method-heading"
        className="rounded-2xl border border-white/10 bg-zinc-950/70 p-5 sm:p-6"
      >
        <h2
          id="method-heading"
          className="text-lg font-medium tracking-tight text-zinc-100"
        >
          Method
        </h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <article className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <h3 className="text-sm font-medium text-amber-200">
              Current cost formula
            </h3>
            <p className="mt-2 text-sm leading-6 text-zinc-300">
              Weighted cost per 1M tokens ={" "}
              <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-xs text-zinc-100">
                (input % × prompt price per 1M + output % × completion price per
                1M) / 100
              </code>
              .
            </p>
            <p className="mt-2 text-sm leading-6 text-zinc-300">
              At the current mix —{" "}
              <span className="font-medium text-zinc-100">
                Input {String(ratio.input)}%
              </span>{" "}
              and{" "}
              <span className="font-medium text-zinc-100">
                Output {String(ratio.output)}%
              </span>{" "}
              — cost ={" "}
              <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-xs text-amber-200">
                ({String(ratio.input)} × prompt + {String(ratio.output)} ×
                completion) / 100
              </code>{" "}
              USD per 1M tokens. Input and Output always total 100%; weights
              from 0 to 100 are valid, and changing them recomputes costs, the
              frontier, and the tables in the browser with no new fetch.
            </p>
          </article>

          <article className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <h3 className="text-sm font-medium text-amber-200">
              Intelligence (Q)
            </h3>
            <p className="mt-2 text-sm leading-6 text-zinc-300">
              Q is the Artificial Analysis intelligence index from the
              OpenRouter model entry. Higher Q is better; zero is a usable
              score. Prompt and completion prices come from OpenRouter as USD
              per token and are shown here per 1M tokens.
            </p>
          </article>

          <article className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <h3 className="text-sm font-medium text-amber-200">
              Dominance and the frontier
            </h3>
            <p className="mt-2 text-sm leading-6 text-zinc-300">
              Model B dominates model A when B has at least as high Q and no
              higher weighted cost than A, with at least one inequality strict.
              Equal Q and equal weighted cost are equivalent, not dominance:
              equivalent models share one coordinate and none dominates another.
              The frontier is every nondominated coordinate, sorted by
              increasing cost, and is drawn as a step-after staircase through
              the frontier markers (no line for fewer than two frontier
              coordinates).
            </p>
          </article>

          <article className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <h3 className="text-sm font-medium text-amber-200">
              Scope exclusions
            </h3>
            <p className="mt-2 text-sm leading-6 text-zinc-300">
              Out-of-scope entries are removed before eligibility checks: IDs
              ending in{" "}
              <code className="font-mono text-xs text-zinc-100">:batch</code>,{" "}
              <code className="font-mono text-xs text-zinc-100">:tee</code>, or{" "}
              <code className="font-mono text-xs text-zinc-100">:free</code>,
              IDs starting with{" "}
              <code className="font-mono text-xs text-zinc-100">~</code> (alias
              entries), and entries with a non-null alias target. They count as
              excluded by scope, not as missing data.
            </p>
          </article>

          <article className="rounded-xl border border-white/10 bg-white/[0.02] p-4 md:col-span-2">
            <h3 className="text-sm font-medium text-amber-200">
              Handling not-compared models
            </h3>
            <p className="mt-2 text-sm leading-6 text-zinc-300">
              Every remaining in-scope entry is eligible only when Q is a finite
              number and both prompt and completion prices are finite,
              non-negative numbers. Eligible entries are compared regardless of
              the input/output weighting. In-scope entries failing eligibility
              are excluded from the chart and both comparison tables, and are
              listed once in the Not compared section with the exact missing or
              unusable fields (Intelligence, Prompt price, and/or Completion
              price).
            </p>
          </article>
        </div>
      </section>

      {/* Not compared */}
      <section
        aria-labelledby="not-compared-heading"
        className="rounded-2xl border border-white/10 bg-zinc-950/70 p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2
              id="not-compared-heading"
              className="text-lg font-medium tracking-tight text-zinc-100"
            >
              Not compared
            </h2>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-zinc-400">
              In-scope models missing or with unusable intelligence or pricing
              data. Each entry appears once with its exact unusable fields.
            </p>
          </div>
          <p className="font-mono text-xs text-zinc-500">
            {snapshot.notCompared.length} total
          </p>
        </div>

        {snapshot.notCompared.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-white/10 bg-white/[0.02] p-5 text-sm text-zinc-400">
            All in-scope models have usable intelligence and pricing data, so
            none are listed here.
          </p>
        ) : (
          <>
            <div className="mt-4">
              <button
                type="button"
                aria-expanded={notComparedExpanded}
                aria-controls="not-compared-content"
                onClick={() =>
                  setNotComparedExpanded((expanded) => !expanded)
                }
                className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-zinc-300 transition hover:border-white/30 hover:text-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
              >
                {notComparedExpanded
                  ? "Hide not compared models"
                  : "Show not compared models"}
              </button>
            </div>
            <div
              id="not-compared-content"
              className={
                notComparedExpanded ? "mt-4 space-y-5" : undefined
              }
            >
              {notComparedExpanded &&
                notComparedGroups.map((group) => (
                  <div key={group.category}>
                    <h3 className="flex flex-wrap items-baseline gap-2 text-sm font-medium text-zinc-200">
                      <span>{group.title}</span>
                      <span className="font-mono text-xs font-normal text-zinc-500">
                        ({group.entries.length}{" "}
                        {group.entries.length === 1 ? "model" : "models"})
                      </span>
                    </h3>
                    <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                      {group.entries.map((entry) => (
                        <li
                          key={entry.id}
                          className="rounded-xl border border-white/10 bg-white/[0.02] p-3"
                        >
                          <p className="break-words text-sm font-medium text-zinc-100">
                            {entry.name}
                          </p>
                          <p className="mt-1 text-xs leading-5 text-zinc-400">
                            Missing or unusable:{" "}
                            {entry.missingFields
                              .map((field) => MISSING_FIELD_LABELS[field])
                              .join(", ")}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

