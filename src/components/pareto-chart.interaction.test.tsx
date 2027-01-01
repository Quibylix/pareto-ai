// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { ParetoExplorer } from "@/components/pareto-explorer";
import {
  PRICES_PER_TOKEN,
  comparableModel,
  makeSnapshot,
} from "@/test/fixtures";
import {
  activateWithoutPointer,
  captureMarkerVisuals,
  chartCursor,
  clickEvent,
  distanceBetween,
  installChartTestEnvironment,
  markerClientCenter,
  midpoint,
  mouseDown,
  mouseMove,
  mouseUp,
  notifyChartResize,
  placeMarkerAtClient,
  pointerCancel,
  pointerClick,
  pointerDown,
  pointerLeave,
  pointerMove,
  pointerUp,
  resetChartViewport,
  scrollPageTo,
  setChartViewport,
  visuallyChangedMarkers,
  yieldToNextTask,
} from "@/test/chart-interaction";

beforeEach(() => {
  resetChartViewport();
});

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function labelMatcher(...patterns: RegExp[]): RegExp {
  const lookaheads = patterns
    .map((pattern) => `(?=[\\s\\S]*(?:${pattern.source}))`)
    .join("");
  return new RegExp(lookaheads, "i");
}

function chartSvg(): SVGSVGElement {
  return screen.getByRole("group", {
    name: /scatter plot/i,
  }) as unknown as SVGSVGElement;
}

function chartMarkers(): HTMLElement[] {
  return within(
    chartSvg() as unknown as HTMLElement,
  ).getAllByRole("button") as unknown as HTMLElement[];
}

function chartScrollRegion(): HTMLElement {
  return screen.getByRole("region", { name: /scrollable chart/i });
}

function expectDefaultCursor(svg: SVGSVGElement): void {
  expect(["auto", "default", ""]).toContain(chartCursor(svg));
}

function markerByModelName(name: string): HTMLElement {
  const svg = chartSvg() as unknown as HTMLElement;
  return within(svg).getByRole("button", {
    name: labelMatcher(new RegExp(escapeRegExp(name))),
  });
}

function normalizedText(root: Node): string {
  const parts: string[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const text = node.textContent?.replace(/\s+/g, " ").trim();
    if (text) parts.push(text);
    node = walker.nextNode();
  }
  return parts.join(" ");
}

function selectedDetailsRegion(): HTMLElement {
  return screen.getByRole("region", {
    name: /^selected coordinate details$/i,
  });
}

function selectedDetailsText(): string {
  return normalizedText(selectedDetailsRegion());
}

function expectSelected(name: string, absent: string[] = []): void {
  const text = selectedDetailsText();
  expect(text).toContain(name);
  for (const other of absent) {
    expect(text).not.toContain(other);
  }
}

function pressedState(marker: HTMLElement): string | null {
  return marker.getAttribute("aria-pressed");
}

function tabIndexMap(): Map<HTMLElement, string | null> {
  return new Map(
    chartMarkers().map((marker) => [marker, marker.getAttribute("tabindex")]),
  );
}

function expectNoMarkerHighlighted(
  markers: HTMLElement[],
  baseline: Map<string, string>,
): void {
  expect(visuallyChangedMarkers(markers, baseline)).toHaveLength(0);
}

function expectOnlyMarkerHighlighted(
  markers: HTMLElement[],
  baseline: Map<string, string>,
  expected: HTMLElement,
): void {
  expect(visuallyChangedMarkers(markers, baseline)).toEqual([expected]);
}

function pricedModel(
  name: string,
  intelligence: number,
  pricePerToken: string,
) {
  return comparableModel({
    id: `vendor/${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    name,
    intelligence,
    promptPrice: pricePerToken,
    completionPrice: pricePerToken,
  });
}

const farModel = pricedModel("Far Model", 20, PRICES_PER_TOKEN.one);
const targetModel = pricedModel("Target Model", 80, PRICES_PER_TOKEN.hundred);
const boundarySnapshot = makeSnapshot({
  models: [farModel, targetModel],
});

const overlapLowerCostAnchor = pricedModel(
  "Low Anchor",
  20,
  PRICES_PER_TOKEN.one,
);
const overlapFrontier = pricedModel(
  "Frontier Point",
  60,
  PRICES_PER_TOKEN.hundred,
);
const overlapDominated = pricedModel("Dominated Point", 59.5, "0.000101");
const overlapHighAnchor = pricedModel("High Anchor", 90, "0.001");
const overlapSnapshot = makeSnapshot({
  models: [
    overlapLowerCostAnchor,
    overlapFrontier,
    overlapDominated,
    overlapHighAnchor,
  ],
});

const tieLowAnchor = pricedModel("Minimum Anchor", 0, PRICES_PER_TOKEN.one);
const tieLow = pricedModel("Q Forty Point", 40, PRICES_PER_TOKEN.hundred);
const tieHigh = pricedModel("Q Fifty Point", 50, PRICES_PER_TOKEN.hundred);
const tieHighAnchor = pricedModel("Maximum Anchor", 100, "0.001");
const tieSnapshot = makeSnapshot({
  models: [tieLowAnchor, tieLow, tieHigh, tieHighAnchor],
});

const ratioStationaryModel = pricedModel(
  "Stationary Ratio Model",
  50,
  "0.00005",
);
const ratioMovingModel = comparableModel({
  id: "vendor/moving-ratio-model",
  name: "Moving Ratio Model",
  intelligence: 80,
  promptPrice: PRICES_PER_TOKEN.hundred,
  completionPrice: PRICES_PER_TOKEN.one,
});
const ratioHoverSnapshot = makeSnapshot({
  models: [ratioStationaryModel, ratioMovingModel],
});

describe("nearest-point chart interaction", () => {
  it("highlights the nearest overlapping point regardless of paint order and clears the preview outside the radius or on leave", () => {
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={overlapSnapshot} />);

    const svg = chartSvg();
    const frontier = markerByModelName("Frontier Point");
    const dominated = markerByModelName("Dominated Point");
    const frontierCenter = markerClientCenter(frontier);
    const dominatedCenter = markerClientCenter(dominated);
    const separation = distanceBetween(frontierCenter, dominatedCenter);
    expect(separation).toBeGreaterThan(0);
    expect(separation).toBeLessThan(25);

    const markers = chartMarkers();
    const baseline = captureMarkerVisuals(markers);
    expectDefaultCursor(svg);

    pointerMove(svg, dominatedCenter.x, dominatedCenter.y, "mouse");
    expectOnlyMarkerHighlighted(markers, baseline, dominated);
    expect(chartCursor(svg)).toBe("pointer");

    pointerMove(svg, frontierCenter.x, frontierCenter.y, "mouse");
    expectOnlyMarkerHighlighted(markers, baseline, frontier);
    expect(chartCursor(svg)).toBe("pointer");


    const outside = {
      x: dominatedCenter.x - 30,
      y: dominatedCenter.y,
    };
    for (const marker of markers) {
      const center = markerClientCenter(marker);
      expect(distanceBetween(center, outside)).toBeGreaterThan(25);
    }
    pointerMove(svg, outside.x, outside.y, "mouse");
    expectNoMarkerHighlighted(markers, baseline);
    expectDefaultCursor(svg);

    pointerMove(svg, dominatedCenter.x, dominatedCenter.y, "mouse");
    expectOnlyMarkerHighlighted(markers, baseline, dominated);
    pointerLeave(svg, outside.x, outside.y, "mouse");
    expectNoMarkerHighlighted(markers, baseline);
    expectDefaultCursor(svg);
  });

  it("does not change selection, details, pressed state, roving tab stops, or keyboard focus on hover", async () => {
    const user = userEvent.setup();
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={boundarySnapshot} />);

    const svg = chartSvg();
    const far = markerByModelName("Far Model");
    const target = markerByModelName("Target Model");
    const farCenter = markerClientCenter(far);
    const targetCenter = markerClientCenter(target);

    act(() => far.focus());
    await user.keyboard("{Enter}");
    expectSelected("Far Model", ["Target Model"]);
    expect(pressedState(far)).toBe("true");
    expect(pressedState(target)).toBe("false");
    expect(document.activeElement).toBe(far);

    const baseline = captureMarkerVisuals(chartMarkers());
    const tabsBefore = tabIndexMap();
    const detailsBefore = selectedDetailsText();

    pointerMove(svg, targetCenter.x, targetCenter.y, "mouse");
    expectOnlyMarkerHighlighted(chartMarkers(), baseline, target);
    expect(chartCursor(svg)).toBe("pointer");
    expect(selectedDetailsText()).toBe(detailsBefore);
    expectSelected("Far Model", ["Target Model"]);
    expect(pressedState(far)).toBe("true");
    expect(pressedState(target)).toBe("false");
    expect(document.activeElement).toBe(far);
    expect(tabIndexMap()).toEqual(tabsBefore);

    pointerMove(svg, targetCenter.x + 30, targetCenter.y, "mouse");
    expectNoMarkerHighlighted(chartMarkers(), baseline);
    expectDefaultCursor(svg);
    expect(selectedDetailsText()).toBe(detailsBefore);
    expect(document.activeElement).toBe(far);

    pointerLeave(svg, farCenter.x, farCenter.y, "mouse");
    expectNoMarkerHighlighted(chartMarkers(), baseline);
    expectDefaultCursor(svg);
    expect(selectedDetailsText()).toBe(detailsBefore);
    expect(document.activeElement).toBe(far);
  });

  it("selects the nearest overlapping point when clicking visible point locations on the chart surface", () => {
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={overlapSnapshot} />);

    const svg = chartSvg();
    const frontier = markerByModelName("Frontier Point");
    const dominated = markerByModelName("Dominated Point");
    const frontierCenter = markerClientCenter(frontier);
    const dominatedCenter = markerClientCenter(dominated);
    expect(distanceBetween(frontierCenter, dominatedCenter)).toBeLessThan(25);

    // The frontier marker is painted above the dominated marker; clicking at
    // the dominated point's visible location must still select the nearest.
    pointerClick(svg, dominatedCenter.x, dominatedCenter.y, "mouse");
    expectSelected("Dominated Point", ["Frontier Point"]);

    pointerClick(svg, frontierCenter.x, frontierCenter.y, "mouse");
    expectSelected("Frontier Point", ["Dominated Point"]);
  });

  it("uses the 25 CSS pixel inclusive radius with Euclidean distance and misses outside it", () => {
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={boundarySnapshot} />);

    const svg = chartSvg();
    const far = markerByModelName("Far Model");
    const target = markerByModelName("Target Model");
    const targetCenter = placeMarkerAtClient(target, 320, 240, 1);
    const farCenter = markerClientCenter(far);
    expect(targetCenter).toEqual({ x: 320, y: 240 });
    expect(distanceBetween(farCenter, targetCenter)).toBeGreaterThan(100);

    const markers = chartMarkers();
    const baseline = captureMarkerVisuals(markers);

    pointerMove(svg, targetCenter.x + 25, targetCenter.y, "mouse");
    expectOnlyMarkerHighlighted(markers, baseline, target);
    expect(chartCursor(svg)).toBe("pointer");

    pointerMove(svg, targetCenter.x + 15, targetCenter.y + 20, "mouse");
    expectOnlyMarkerHighlighted(markers, baseline, target);
    expect(chartCursor(svg)).toBe("pointer");

    pointerMove(svg, targetCenter.x + 25.01, targetCenter.y, "mouse");
    expectNoMarkerHighlighted(markers, baseline);
    expectDefaultCursor(svg);

    pointerMove(svg, targetCenter.x + 16, targetCenter.y + 20, "mouse");
    expectNoMarkerHighlighted(markers, baseline);
    expectDefaultCursor(svg);

    pointerClick(svg, targetCenter.x + 25, targetCenter.y, "mouse");
    expectSelected("Target Model", ["Far Model"]);

    pointerClick(svg, targetCenter.x + 30, targetCenter.y, "mouse");
    expectSelected("Target Model", ["Far Model"]);

    pointerClick(svg, targetCenter.x + 30, targetCenter.y, "touch");
    expectSelected("Target Model", ["Far Model"]);
  });

  it("keeps the 25 CSS pixel radius under scaling and scrolled transforms instead of 25 SVG units", async () => {
    const user = userEvent.setup();
    render(<ParetoExplorer snapshot={boundarySnapshot} />);

    const svg = chartSvg();
    const far = markerByModelName("Far Model");
    const target = markerByModelName("Target Model");
    const markers = chartMarkers();
    const baseline = captureMarkerVisuals(markers);

    // Rendered at 2x: 30 CSS px is only 15 SVG user units, inside the old
    // 25-unit hit circle but outside the 25 CSS px radius.
    const centerAt2x = placeMarkerAtClient(target, 300, 300, 2);
    expect(centerAt2x).toEqual({ x: 300, y: 300 });

    pointerMove(svg, centerAt2x.x + 25, centerAt2x.y, "mouse");
    expectOnlyMarkerHighlighted(markers, baseline, target);
    expect(chartCursor(svg)).toBe("pointer");

    pointerMove(svg, centerAt2x.x + 26, centerAt2x.y, "mouse");
    expectNoMarkerHighlighted(markers, baseline);
    expectDefaultCursor(svg);

    act(() => far.focus());
    await user.keyboard("{Enter}");
    expectSelected("Far Model", ["Target Model"]);

    pointerClick(svg, centerAt2x.x + 30, centerAt2x.y, "mouse");
    expectSelected("Far Model", ["Target Model"]);

    pointerClick(svg, centerAt2x.x + 25, centerAt2x.y, "mouse");
    expectSelected("Target Model", ["Far Model"]);

    // Rendered at 0.5x: 20 CSS px is 40 SVG user units, outside the old
    // 25-unit circle but inside the 25 CSS px radius.
    const centerAtHalf = placeMarkerAtClient(target, 300, 300, 0.5);
    expect(centerAtHalf).toEqual({ x: 300, y: 300 });

    act(() => far.focus());
    await user.keyboard("{Enter}");
    expectSelected("Far Model", ["Target Model"]);

    const baselineAtHalf = captureMarkerVisuals(markers);
    pointerMove(svg, centerAtHalf.x + 20, centerAtHalf.y, "mouse");
    expectOnlyMarkerHighlighted(markers, baselineAtHalf, target);
    expect(chartCursor(svg)).toBe("pointer");

    pointerMove(svg, centerAtHalf.x + 26, centerAtHalf.y, "mouse");
    expectNoMarkerHighlighted(markers, baselineAtHalf);

    pointerClick(svg, centerAtHalf.x + 20, centerAtHalf.y, "mouse");
    expectSelected("Target Model", ["Far Model"]);

    // Actually scrolled viewport: scroll offsets shift the rendered geometry,
    // and the radius is still 25 CSS pixels relative to the scrolled position.
    act(() => far.focus());
    await user.keyboard("{Enter}");
    expectSelected("Far Model", ["Target Model"]);
    const region = chartScrollRegion();
    region.scrollLeft = 0;
    region.scrollTop = 0;
    const unscrolledCenter = placeMarkerAtClient(target, 420, 260, 1);
    expect(unscrolledCenter).toEqual({ x: 420, y: 260 });
    region.scrollLeft = 180;
    fireEvent.scroll(region);
    const scrolledCenter = markerClientCenter(target);
    expect(scrolledCenter.x).toBeCloseTo(240);
    expect(scrolledCenter.y).toBeCloseTo(260);
    expect(distanceBetween(unscrolledCenter, scrolledCenter)).toBeGreaterThan(25);
    const baselineScrolled = captureMarkerVisuals(markers);

    pointerMove(svg, scrolledCenter.x + 25, scrolledCenter.y, "mouse");
    expectOnlyMarkerHighlighted(markers, baselineScrolled, target);
    expect(chartCursor(svg)).toBe("pointer");

    pointerMove(svg, scrolledCenter.x + 26, scrolledCenter.y, "mouse");
    expectNoMarkerHighlighted(markers, baselineScrolled);

    pointerClick(svg, scrolledCenter.x + 25, scrolledCenter.y, "mouse");
    expectSelected("Target Model", ["Far Model"]);
  });

  it("resolves exact distance ties deterministically by reading order", () => {
    installChartTestEnvironment();
    setChartViewport({ scale: 1, tx: 120, ty: 40 });
    render(<ParetoExplorer snapshot={tieSnapshot} />);

    const svg = chartSvg();
    const tieLowMarker = markerByModelName("Q Forty Point");
    const tieHighMarker = markerByModelName("Q Fifty Point");
    const lowCenter = markerClientCenter(tieLowMarker);
    const highCenter = markerClientCenter(tieHighMarker);
    expect(lowCenter.x).toBe(highCenter.x);
    expect(distanceBetween(lowCenter, highCenter)).toBeLessThanOrEqual(50);

    const tiePoint = midpoint(lowCenter, highCenter);
    expect(distanceBetween(tiePoint, lowCenter)).toBe(
      distanceBetween(tiePoint, highCenter),
    );

    const markers = chartMarkers();
    const baseline = captureMarkerVisuals(markers);

    // Both points have equal weighted cost; the higher-Q point is painted
    // after the lower-Q point, but reading order must still choose lower Q.
    pointerMove(svg, tiePoint.x, tiePoint.y, "mouse");
    expectOnlyMarkerHighlighted(markers, baseline, tieLowMarker);
    expect(chartCursor(svg)).toBe("pointer");

    pointerClick(svg, tiePoint.x, tiePoint.y, "mouse");
    expectSelected("Q Forty Point", ["Q Fifty Point"]);
  });

  it("selects the nearest candidate with a pen click and retains selection on blank clicks", () => {
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={overlapSnapshot} />);

    const svg = chartSvg();
    const dominated = markerByModelName("Dominated Point");
    const dominatedCenter = markerClientCenter(dominated);

    pointerClick(svg, dominatedCenter.x, dominatedCenter.y, "pen");
    expectSelected("Dominated Point", ["Frontier Point"]);

    const blank = {
      x: dominatedCenter.x + 40,
      y: dominatedCenter.y,
    };
    for (const marker of chartMarkers()) {
      expect(distanceBetween(markerClientCenter(marker), blank)).toBeGreaterThan(
        25,
      );
    }

    pointerClick(svg, blank.x, blank.y, "pen");
    expectSelected("Dominated Point", ["Frontier Point"]);
    pointerClick(svg, blank.x, blank.y, "mouse");
    expectSelected("Dominated Point", ["Frontier Point"]);
  });

  it("selects the nearest candidate with a touch tap and retains selection on blank taps", () => {
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={overlapSnapshot} />);

    const svg = chartSvg();
    const frontier = markerByModelName("Frontier Point");
    const dominated = markerByModelName("Dominated Point");
    const frontierCenter = markerClientCenter(frontier);
    const dominatedCenter = markerClientCenter(dominated);

    pointerClick(svg, frontierCenter.x, frontierCenter.y, "touch");
    expectSelected("Frontier Point", ["Dominated Point"]);

    const blank = {
      x: dominatedCenter.x + 40,
      y: dominatedCenter.y,
    };
    for (const marker of chartMarkers()) {
      expect(distanceBetween(markerClientCenter(marker), blank)).toBeGreaterThan(
        25,
      );
    }

    pointerClick(svg, blank.x, blank.y, "touch");
    expectSelected("Frontier Point", ["Dominated Point"]);
    pointerClick(svg, blank.x, blank.y, "mouse");
    expectSelected("Frontier Point", ["Dominated Point"]);
  });

  it("toggles selection off when the already-selected point is clicked again", () => {
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={boundarySnapshot} />);

    const svg = chartSvg();
    const target = markerByModelName("Target Model");
    const targetCenter = markerClientCenter(target);

    pointerClick(svg, targetCenter.x, targetCenter.y, "mouse");
    expectSelected("Target Model", ["Far Model"]);
    expect(pressedState(target)).toBe("true");

    pointerClick(svg, targetCenter.x, targetCenter.y, "mouse");
    const details = selectedDetailsText();
    expect(details).not.toContain("Target Model");
    expect(details).not.toContain("Far Model");
    expect(details).toMatch(/select a point in the chart/i);
    expect(pressedState(target)).toBe("false");
  });

  it("keeps keyboard and assistive activation bound to the focused marker even when the pointer is elsewhere", async () => {
    const user = userEvent.setup();
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={boundarySnapshot} />);

    const svg = chartSvg();
    const far = markerByModelName("Far Model");
    const target = markerByModelName("Target Model");
    const farCenter = markerClientCenter(far);

    act(() => target.focus());
    expect(document.activeElement).toBe(target);
    const markers = chartMarkers();
    const baseline = captureMarkerVisuals(markers);

    pointerMove(svg, farCenter.x, farCenter.y, "mouse");
    expectOnlyMarkerHighlighted(markers, baseline, far);
    expect(document.activeElement).toBe(target);

    await user.keyboard("{Enter}");
    expectSelected("Target Model", ["Far Model"]);
    expect(pressedState(target)).toBe("true");
    expect(document.activeElement).toBe(target);

    act(() => far.focus());
    const targetCenter = markerClientCenter(target);
    pointerMove(svg, targetCenter.x, targetCenter.y, "mouse");
    activateWithoutPointer(far);
    expectSelected("Far Model", ["Target Model"]);
    expect(pressedState(far)).toBe("true");
    expect(document.activeElement).toBe(far);
  });

  it("treats synthesized activation with nonzero coordinates as non-pointer activation", () => {
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={boundarySnapshot} />);

    const far = markerByModelName("Far Model");
    const target = markerByModelName("Target Model");
    const farCenter = markerClientCenter(far);

    act(() => target.focus());
    activateWithoutPointer(target, {
      clientX: farCenter.x,
      clientY: farCenter.y,
      detail: 0,
    });
    expectSelected("Target Model", ["Far Model"]);
    expect(pressedState(target)).toBe("true");
  });

  it("treats synthesized activation with a nonzero click count and no pointer sequence as non-pointer activation", () => {
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={boundarySnapshot} />);

    const target = markerByModelName("Target Model");

    act(() => target.focus());
    activateWithoutPointer(target, {
      clientX: 0,
      clientY: 0,
      detail: 1,
    });
    expectSelected("Target Model", ["Far Model"]);
    expect(pressedState(target)).toBe("true");
  });

  it("keeps synthesized activation on the focused marker independent of prior surface pointer movement", () => {
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={boundarySnapshot} />);

    const svg = chartSvg();
    const far = markerByModelName("Far Model");
    const target = markerByModelName("Target Model");
    const farCenter = markerClientCenter(far);

    act(() => target.focus());
    pointerDown(svg, farCenter.x, farCenter.y, "mouse");
    pointerMove(svg, farCenter.x + 100, farCenter.y, "mouse");
    pointerUp(svg, farCenter.x + 100, farCenter.y, "mouse");

    activateWithoutPointer(target, { detail: 0 });
    expectSelected("Target Model", ["Far Model"]);
    expect(pressedState(target)).toBe("true");
  });

  it("resolves nearest for a chart surface click with detail 0 and click coordinates", () => {
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={overlapSnapshot} />);

    const svg = chartSvg();
    const dominated = markerByModelName("Dominated Point");
    const dominatedCenter = markerClientCenter(dominated);

    pointerDown(svg, dominatedCenter.x, dominatedCenter.y, "mouse");
    pointerUp(svg, dominatedCenter.x, dominatedCenter.y, "mouse");
    clickEvent(svg, dominatedCenter.x, dominatedCenter.y, 0);

    expectSelected("Dominated Point", ["Frontier Point"]);
  });

  it("selects nearest from mouse-only mousedown, mouseup, and click events without pointer events", () => {
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={overlapSnapshot} />);

    const svg = chartSvg();
    const dominated = markerByModelName("Dominated Point");
    const dominatedCenter = markerClientCenter(dominated);

    mouseDown(svg, dominatedCenter.x, dominatedCenter.y);
    mouseUp(svg, dominatedCenter.x, dominatedCenter.y);
    clickEvent(svg, dominatedCenter.x, dominatedCenter.y, 1);

    expectSelected("Dominated Point", ["Frontier Point"]);
  });

  it("resolves concurrent pointer activations independently from their own coordinates", () => {
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={boundarySnapshot} />);

    const svg = chartSvg();
    const far = markerByModelName("Far Model");
    const target = markerByModelName("Target Model");
    const farCenter = markerClientCenter(far);
    const targetCenter = markerClientCenter(target);

    pointerDown(svg, farCenter.x, farCenter.y, "touch", 11);
    pointerDown(svg, targetCenter.x, targetCenter.y, "touch", 12);

    pointerUp(svg, targetCenter.x, targetCenter.y, "touch", 12);
    clickEvent(svg, targetCenter.x, targetCenter.y, 1);
    expectSelected("Target Model", ["Far Model"]);

    pointerUp(svg, farCenter.x, farCenter.y, "touch", 11);
    clickEvent(svg, farCenter.x, farCenter.y, 1);
    expectSelected("Far Model", ["Target Model"]);
  });

  it("does not leave a persistent hover highlight after a touch tap or pointer cancel", async () => {
    const user = userEvent.setup();
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={boundarySnapshot} />);

    const svg = chartSvg();
    const target = markerByModelName("Target Model");
    const targetCenter = markerClientCenter(target);

    act(() => target.focus());
    await user.keyboard("{Enter}");
    expectSelected("Target Model", ["Far Model"]);
    const selectedBaseline = captureMarkerVisuals(chartMarkers());
    await user.keyboard("{Enter}");
    expect(selectedDetailsText()).not.toContain("Target Model");
    expect(pressedState(target)).toBe("false");

    pointerDown(svg, targetCenter.x, targetCenter.y, "touch");
    pointerMove(svg, targetCenter.x, targetCenter.y, "touch");
    pointerUp(svg, targetCenter.x, targetCenter.y, "touch");
    clickEvent(svg, targetCenter.x, targetCenter.y, 1);
    expectSelected("Target Model", ["Far Model"]);
    expectNoMarkerHighlighted(chartMarkers(), selectedBaseline);
    expectDefaultCursor(svg);

    pointerDown(svg, targetCenter.x, targetCenter.y, "touch");
    pointerMove(svg, targetCenter.x, targetCenter.y, "touch");
    pointerCancel(svg, targetCenter.x, targetCenter.y, "touch");
    expectSelected("Target Model", ["Far Model"]);
    expectNoMarkerHighlighted(chartMarkers(), selectedBaseline);
    expectDefaultCursor(svg);
  });

  it("resolves nearest for a touch click dispatched in a later task after pointerup", async () => {
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={overlapSnapshot} />);

    const svg = chartSvg();
    const dominated = markerByModelName("Dominated Point");
    const dominatedCenter = markerClientCenter(dominated);

    pointerDown(svg, dominatedCenter.x, dominatedCenter.y, "touch");
    pointerUp(svg, dominatedCenter.x, dominatedCenter.y, "touch");
    await yieldToNextTask();
    clickEvent(svg, dominatedCenter.x, dominatedCenter.y, 1);

    expectSelected("Dominated Point", ["Frontier Point"]);
  });

  it("ignores compatibility mousemove after touch pointerup for hover and cursor", async () => {
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={boundarySnapshot} />);

    const svg = chartSvg();
    const target = markerByModelName("Target Model");
    const targetCenter = markerClientCenter(target);

    pointerDown(svg, targetCenter.x, targetCenter.y, "touch");
    pointerUp(svg, targetCenter.x, targetCenter.y, "touch");
    await yieldToNextTask();
    expectDefaultCursor(svg);
    const afterTouch = captureMarkerVisuals(chartMarkers());

    mouseMove(svg, targetCenter.x, targetCenter.y);
    expect(captureMarkerVisuals(chartMarkers())).toEqual(afterTouch);
    expectDefaultCursor(svg);
  });

  it("ignores compatibility mousemove after touch pointercancel for hover and cursor", async () => {
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={boundarySnapshot} />);

    const svg = chartSvg();
    const target = markerByModelName("Target Model");
    const targetCenter = markerClientCenter(target);
    const baseline = captureMarkerVisuals(chartMarkers());

    pointerDown(svg, targetCenter.x, targetCenter.y, "touch");
    pointerMove(svg, targetCenter.x, targetCenter.y, "touch");
    pointerCancel(svg, targetCenter.x, targetCenter.y, "touch");
    await yieldToNextTask();
    expectNoMarkerHighlighted(chartMarkers(), baseline);
    expectDefaultCursor(svg);

    mouseMove(svg, targetCenter.x, targetCenter.y);
    expectNoMarkerHighlighted(chartMarkers(), baseline);
    expectDefaultCursor(svg);
  });
});

describe("chart hover invalidation", () => {
  it("clears the hover preview and cursor when a ratio change moves the plotted points", () => {
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={ratioHoverSnapshot} />);

    const svg = chartSvg();
    const stationary = markerByModelName("Stationary Ratio Model");
    const oldCenter = markerClientCenter(stationary);
    const markers = chartMarkers();
    const baseline = captureMarkerVisuals(markers);

    pointerMove(svg, oldCenter.x, oldCenter.y, "mouse");
    expectOnlyMarkerHighlighted(markers, baseline, stationary);
    expect(chartCursor(svg)).toBe("pointer");

    const input = screen.getByLabelText("Input %") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "25" } });

    const movedMarkers = chartMarkers();
    const movedStationary = markerByModelName("Stationary Ratio Model");
    const newCenter = markerClientCenter(movedStationary);
    expect(distanceBetween(oldCenter, newCenter)).toBeGreaterThan(25);
    expectDefaultCursor(svg);

    const immediatelyAfterChange = captureMarkerVisuals(movedMarkers);
    pointerLeave(svg, oldCenter.x, oldCenter.y, "mouse");
    const afterLeave = captureMarkerVisuals(chartMarkers());
    expect(immediatelyAfterChange).toEqual(afterLeave);
  });

  it("clears the hover preview and cursor when the scroll container scrolls under a stationary pointer", () => {
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={boundarySnapshot} />);

    const svg = chartSvg();
    const region = chartScrollRegion();
    region.scrollLeft = 0;
    region.scrollTop = 0;
    const target = markerByModelName("Target Model");
    const center = placeMarkerAtClient(target, 320, 250, 1);
    expect(center).toEqual({ x: 320, y: 250 });
    const markers = chartMarkers();
    const baseline = captureMarkerVisuals(markers);

    pointerMove(svg, center.x, center.y, "mouse");
    expectOnlyMarkerHighlighted(markers, baseline, target);
    expect(chartCursor(svg)).toBe("pointer");

    region.scrollLeft = 5;
    fireEvent.scroll(region);

    const shiftedCenter = markerClientCenter(target);
    expect(shiftedCenter.x).toBeCloseTo(315);
    expect(shiftedCenter.y).toBeCloseTo(250);
    expect(distanceBetween(center, shiftedCenter)).toBeLessThan(25);
    expectNoMarkerHighlighted(markers, baseline);
    expectDefaultCursor(svg);

    pointerMove(svg, shiftedCenter.x, shiftedCenter.y, "mouse");
    expectOnlyMarkerHighlighted(markers, baseline, target);
    expect(chartCursor(svg)).toBe("pointer");
  });

  it("clears the hover preview and cursor when the page scrolls under a stationary pointer", () => {
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={boundarySnapshot} />);

    const svg = chartSvg();
    const target = markerByModelName("Target Model");
    const center = placeMarkerAtClient(target, 320, 250, 1);
    expect(center).toEqual({ x: 320, y: 250 });
    const markers = chartMarkers();
    const baseline = captureMarkerVisuals(markers);

    pointerMove(svg, center.x, center.y, "mouse");
    expectOnlyMarkerHighlighted(markers, baseline, target);
    expect(chartCursor(svg)).toBe("pointer");

    scrollPageTo(0, 5);

    const shiftedCenter = markerClientCenter(target);
    expect(shiftedCenter.x).toBeCloseTo(320);
    expect(shiftedCenter.y).toBeCloseTo(245);
    expect(distanceBetween(center, shiftedCenter)).toBeLessThan(25);
    expectNoMarkerHighlighted(chartMarkers(), baseline);
    expectDefaultCursor(svg);

    pointerMove(svg, shiftedCenter.x, shiftedCenter.y, "mouse");
    expectOnlyMarkerHighlighted(chartMarkers(), baseline, target);
    expect(chartCursor(svg)).toBe("pointer");
  });

  it("clears the hover preview and cursor when the chart resizes under a stationary pointer", () => {
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={boundarySnapshot} />);

    const svg = chartSvg();
    const target = markerByModelName("Target Model");
    const center = placeMarkerAtClient(target, 300, 300, 1);
    expect(center).toEqual({ x: 300, y: 300 });
    const markers = chartMarkers();
    const baseline = captureMarkerVisuals(markers);

    pointerMove(svg, center.x, center.y, "mouse");
    expectOnlyMarkerHighlighted(markers, baseline, target);
    expect(chartCursor(svg)).toBe("pointer");

    const resizedCenter = placeMarkerAtClient(target, 310, 300, 0.5);
    expect(resizedCenter).toEqual({ x: 310, y: 300 });
    expect(distanceBetween(center, resizedCenter)).toBeLessThan(25);
    notifyChartResize();

    expectNoMarkerHighlighted(chartMarkers(), baseline);
    expectDefaultCursor(svg);

    pointerMove(svg, resizedCenter.x, resizedCenter.y, "mouse");
    expectOnlyMarkerHighlighted(chartMarkers(), baseline, target);
    expect(chartCursor(svg)).toBe("pointer");
  });
});

describe("chart accessibility preservation", () => {
  const sharedAlpha = comparableModel({
    id: "vendor/shared-alpha",
    name: "Shared Alpha",
    intelligence: 55,
    promptPrice: PRICES_PER_TOKEN.three,
    completionPrice: PRICES_PER_TOKEN.three,
  });
  const sharedBeta = comparableModel({
    id: "vendor/shared-beta",
    name: "Shared Beta",
    intelligence: 55,
    promptPrice: PRICES_PER_TOKEN.three,
    completionPrice: PRICES_PER_TOKEN.three,
  });
  const highSolo = comparableModel({
    id: "vendor/high-solo",
    name: "High Solo",
    intelligence: 80,
    promptPrice: PRICES_PER_TOKEN.ten,
    completionPrice: PRICES_PER_TOKEN.two,
  });
  const lowSolo = comparableModel({
    id: "vendor/low-solo",
    name: "Low Solo",
    intelligence: 30,
    promptPrice: PRICES_PER_TOKEN.twelve,
    completionPrice: PRICES_PER_TOKEN.forty,
  });
  const snapshot = makeSnapshot({
    models: [sharedAlpha, sharedBeta, highSolo, lowSolo],
  });

  it("preserves accessible marker labels, pressed state, model counts, roving tab stop, search ring, and selected ring", async () => {
    const user = userEvent.setup();
    installChartTestEnvironment();
    render(<ParetoExplorer snapshot={snapshot} />);

    const markers = chartMarkers();
    expect(markers).toHaveLength(3);

    const shared = screen.getByRole("button", {
      name: labelMatcher(
        /Shared Alpha/,
        /Shared Beta/,
        /\(2 models\)/,
        /55/,
        /\$3(?:\.00)?/,
        /frontier|nondominated/,
      ),
    });
    const high = screen.getByRole("button", {
      name: labelMatcher(
        /High Solo/,
        /80/,
        /\$8(?:\.00)?/,
        /frontier|nondominated/,
      ),
    });
    const low = screen.getByRole("button", {
      name: labelMatcher(
        /Low Solo/,
        /30/,
        /\$19(?:\.00)?/,
        /dominat/,
      ),
    });

    expect(shared.textContent).toContain("2 models");
    for (const marker of markers) {
      expect(pressedState(marker)).toBe("false");
      expect(marker.tabIndex).toBeGreaterThanOrEqual(-1);
    }
    expect(markers.filter((marker) => marker.tabIndex === 0)).toEqual([shared]);
    expect([high, low].every((marker) => marker.tabIndex === -1)).toBe(true);

    const baseline = captureMarkerVisuals(markers);
    const search = screen.getByLabelText("Search models") as HTMLInputElement;
    fireEvent.change(search, { target: { value: "Shared Alpha" } });
    expect(visuallyChangedMarkers(markers, baseline)).toEqual([shared]);

    fireEvent.change(search, { target: { value: "" } });
    expectNoMarkerHighlighted(markers, baseline);

    act(() => high.focus());
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(high);
    expect(pressedState(high)).toBe("true");
    expect(pressedState(shared)).toBe("false");
    expect(pressedState(low)).toBe("false");
    expectSelected("High Solo", ["Shared Alpha", "Low Solo"]);
    expect(visuallyChangedMarkers(markers, baseline)).toEqual([high]);
  });
});
