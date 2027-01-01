import { act, fireEvent } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

type Point = { x: number; y: number };
type Box = { x: number; y: number; width: number; height: number };

export type ChartViewport = {
  scale: number;
  tx: number;
  ty: number;
};

type TestMatrix = {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
  m11: number;
  m12: number;
  m21: number;
  m22: number;
  m41: number;
  m42: number;
  is2D: boolean;
  inverse: () => TestMatrix;
  invertSelf: () => TestMatrix;
  multiply: (other: TestMatrix) => TestMatrix;
  transformPoint: (point: Point) => Point & { z: number; w: number };
};

const IDENTITY = {
  a: 1,
  b: 0,
  c: 0,
  d: 1,
  e: 0,
  f: 0,
};

let pageScroll = { left: 0, top: 0 };

function updatePageScroll(left: number, top: number): void {
  pageScroll = { left, top };
  if (typeof document !== "undefined") {
    document.documentElement.scrollLeft = left;
    document.documentElement.scrollTop = top;
    if (document.body) {
      document.body.scrollLeft = left;
      document.body.scrollTop = top;
    }
  }
}

function matrix(
  a: number,
  b: number,
  c: number,
  d: number,
  e: number,
  f: number,
): TestMatrix {
  const value: TestMatrix = {
    a,
    b,
    c,
    d,
    e,
    f,
    m11: a,
    m12: b,
    m21: c,
    m22: d,
    m41: e,
    m42: f,
    is2D: true,
    inverse() {
      const determinant = this.a * this.d - this.b * this.c;
      if (determinant === 0) {
        throw new Error("Cannot invert a singular SVG matrix");
      }
      return matrix(
        this.d / determinant,
        -this.b / determinant,
        -this.c / determinant,
        this.a / determinant,
        (this.c * this.f - this.d * this.e) / determinant,
        (this.b * this.e - this.a * this.f) / determinant,
      );
    },
    invertSelf() {
      const inverted = this.inverse();
      Object.assign(this, inverted);
      return this;
    },
    multiply(other) {
      return matrix(
        this.a * other.a + this.c * other.b,
        this.b * other.a + this.d * other.b,
        this.a * other.c + this.c * other.d,
        this.b * other.c + this.d * other.d,
        this.a * other.e + this.c * other.f + this.e,
        this.b * other.e + this.d * other.f + this.f,
      );
    },
    transformPoint(point) {
      return {
        x: this.a * point.x + this.c * point.y + this.e,
        y: this.b * point.x + this.d * point.y + this.f,
        z: 0,
        w: 1,
      };
    },
  };
  return value;
}

const viewportMatrix = (viewport: ChartViewport): TestMatrix =>
  matrix(viewport.scale, 0, 0, viewport.scale, viewport.tx, viewport.ty);

const identityMatrix = (): TestMatrix =>
  matrix(
    IDENTITY.a,
    IDENTITY.b,
    IDENTITY.c,
    IDENTITY.d,
    IDENTITY.e,
    IDENTITY.f,
  );

function parseNumbers(value: string): number[] {
  const tokens = value.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi);
  return tokens ? tokens.map(Number) : [];
}

function parseTransform(value: string | null): TestMatrix {
  if (!value) return identityMatrix();
  let result = identityMatrix();
  const pattern = /([a-zA-Z]+)\s*\(([^)]*)\)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(value)) !== null) {
    const name = match[1].toLowerCase();
    const args = parseNumbers(match[2]);
    let next = identityMatrix();
    if (name === "matrix" && args.length >= 6) {
      next = matrix(args[0], args[1], args[2], args[3], args[4], args[5]);
    } else if (name === "translate" && args.length >= 1) {
      next = matrix(1, 0, 0, 1, args[0], args[1] ?? 0);
    } else if (name === "scale" && args.length >= 1) {
      next = matrix(args[0], 0, 0, args[1] ?? args[0], 0, 0);
    } else if (name === "rotate" && args.length >= 1) {
      const radians = (args[0] * Math.PI) / 180;
      const cos = Math.cos(radians);
      const sin = Math.sin(radians);
      const rotation = matrix(cos, sin, -sin, cos, 0, 0);
      if (args.length >= 3) {
        const [cx, cy] = [args[1], args[2]];
        next = matrix(1, 0, 0, 1, cx, cy)
          .multiply(rotation)
          .multiply(matrix(1, 0, 0, 1, -cx, -cy));
      } else {
        next = rotation;
      }
    } else if (name === "skewx" && args.length >= 1) {
      next = matrix(1, 0, Math.tan((args[0] * Math.PI) / 180), 1, 0, 0);
    } else if (name === "skewy" && args.length >= 1) {
      next = matrix(1, Math.tan((args[0] * Math.PI) / 180), 0, 1, 0, 0);
    }
    result = result.multiply(next);
  }
  return result;
}

function svgRootFor(element: Element): SVGSVGElement | null {
  if (element.tagName.toLowerCase() === "svg") {
    return element as SVGSVGElement;
  }
  return element.closest("svg");
}

function userToSvgMatrix(element: Element): TestMatrix {
  const root = svgRootFor(element);
  const chain: Element[] = [];
  let current: Element | null = element;
  while (current && current !== root) {
    chain.push(current);
    current = current.parentElement;
  }
  let result = identityMatrix();
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    result = result.multiply(
      parseTransform(chain[index].getAttribute("transform")),
    );
  }
  return result;
}

function scrollOffsetFor(element: Element): { left: number; top: number } {
  const region =
    element.closest(
      '[role="region"][aria-label="Scrollable chart"]',
    ) ?? element.closest('[role="region"]');
  const chartLeft = region instanceof HTMLElement ? region.scrollLeft : 0;
  const chartTop = region instanceof HTMLElement ? region.scrollTop : 0;
  return {
    left: chartLeft + pageScroll.left,
    top: chartTop + pageScroll.top,
  };
}

function effectiveViewportFor(
  element: Element,
  viewport: ChartViewport,
): ChartViewport {
  const offset = scrollOffsetFor(element);
  return {
    scale: viewport.scale,
    tx: viewport.tx - offset.left,
    ty: viewport.ty - offset.top,
  };
}

function screenMatrixFor(element: Element, viewport: ChartViewport): TestMatrix {
  return viewportMatrix(effectiveViewportFor(element, viewport)).multiply(
    userToSvgMatrix(element),
  );
}

function pathBounds(d: string): Box {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[+-]?\d+)?/gi) ?? [];
  let index = 0;
  let command = "";
  let current: Point = { x: 0, y: 0 };
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const addPoint = (point: Point): void => {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  };
  const nextNumber = (): number => {
    while (index < tokens.length && !/^[+-]?(?:\d|\.)/.test(tokens[index])) {
      index += 1;
    }
    const value = Number(tokens[index]);
    index += 1;
    return value;
  };

  // Markers use only simple line paths (the dominated-point diamond and
  // highlight rings use circles); supporting move/line/orthogonal segments is
  // enough to locate their rendered centers.
  while (index < tokens.length) {
    const token = tokens[index];
    if (/^[a-zA-Z]$/.test(token)) {
      command = token;
      index += 1;
      if (command.toLowerCase() === "z") continue;
    }
    if (!command) break;
    const lower = command.toLowerCase();
    if (lower !== "m" && lower !== "l" && lower !== "h" && lower !== "v") {
      break;
    }
    const relative = command !== command.toUpperCase();
    if (lower === "m" || lower === "l") {
      const x = nextNumber();
      const y = nextNumber();
      current = relative ? { x: current.x + x, y: current.y + y } : { x, y };
      if (lower === "m") command = relative ? "l" : "L";
      addPoint(current);
    } else if (lower === "h") {
      const x = nextNumber();
      current = { x: relative ? current.x + x : x, y: current.y };
      addPoint(current);
    } else {
      const y = nextNumber();
      current = { x: current.x, y: relative ? current.y + y : y };
      addPoint(current);
    }
  }

  if (!Number.isFinite(minX)) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function shapeLocalBounds(element: Element): Box | null {
  const tag = element.tagName.toLowerCase();
  if (tag === "circle") {
    const cx = Number(element.getAttribute("cx") ?? 0);
    const cy = Number(element.getAttribute("cy") ?? 0);
    const r = Number(element.getAttribute("r") ?? 0);
    return { x: cx - r, y: cy - r, width: r * 2, height: r * 2 };
  }
  if (tag === "path") {
    return pathBounds(element.getAttribute("d") ?? "");
  }
  return null;
}

const GEOMETRY_SELECTOR = "circle,path";

function descendantShapes(element: Element): Element[] {
  return Array.from(element.querySelectorAll(GEOMETRY_SELECTOR));
}

function localBoundsForElement(element: Element): Box {
  if (element.tagName.toLowerCase() === "svg") {
    const viewBox = parseNumbers(element.getAttribute("viewBox") ?? "");
    if (viewBox.length >= 4) {
      return {
        x: viewBox[0],
        y: viewBox[1],
        width: viewBox[2],
        height: viewBox[3],
      };
    }
    return {
      x: 0,
      y: 0,
      width: Number(element.getAttribute("width") ?? 0),
      height: Number(element.getAttribute("height") ?? 0),
    };
  }
  const own = shapeLocalBounds(element);
  if (own) return own;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const shape of descendantShapes(element)) {
    const bounds = shapeLocalBounds(shape);
    if (!bounds) continue;
    const transform = userToSvgMatrix(element)
      .inverse()
      .multiply(userToSvgMatrix(shape));
    const corners: Point[] = [
      { x: bounds.x, y: bounds.y },
      { x: bounds.x + bounds.width, y: bounds.y },
      { x: bounds.x, y: bounds.y + bounds.height },
      { x: bounds.x + bounds.width, y: bounds.y + bounds.height },
    ].map((corner) => transform.transformPoint(corner));
    for (const corner of corners) {
      minX = Math.min(minX, corner.x);
      minY = Math.min(minY, corner.y);
      maxX = Math.max(maxX, corner.x);
      maxY = Math.max(maxY, corner.y);
    }
  }
  if (!Number.isFinite(minX)) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function screenBoundsForElement(
  element: Element,
  viewport: ChartViewport,
): Box {
  const tag = element.tagName.toLowerCase();
  if (tag === "svg") {
    const local = localBoundsForElement(element);
    const matrixToScreen = viewportMatrix(effectiveViewportFor(element, viewport));
    const corners: Point[] = [
      { x: local.x, y: local.y },
      { x: local.x + local.width, y: local.y },
      { x: local.x, y: local.y + local.height },
      { x: local.x + local.width, y: local.y + local.height },
    ].map((corner) => matrixToScreen.transformPoint(corner));
    const xs = corners.map((corner) => corner.x);
    const ys = corners.map((corner) => corner.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const maxX = Math.max(...xs);
    const maxY = Math.max(...ys);
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }
  if (shapeLocalBounds(element)) {
    const local = shapeLocalBounds(element) as Box;
    const matrixToScreen = screenMatrixFor(element, viewport);
    const corners: Point[] = [
      { x: local.x, y: local.y },
      { x: local.x + local.width, y: local.y },
      { x: local.x, y: local.y + local.height },
      { x: local.x + local.width, y: local.y + local.height },
    ].map((corner) => matrixToScreen.transformPoint(corner));
    const xs = corners.map((corner) => corner.x);
    const ys = corners.map((corner) => corner.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const maxX = Math.max(...xs);
    const maxY = Math.max(...ys);
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const shape of descendantShapes(element)) {
    const bounds = screenBoundsForElement(shape, viewport);
    minX = Math.min(minX, bounds.x);
    minY = Math.min(minY, bounds.y);
    maxX = Math.max(maxX, bounds.x + bounds.width);
    maxY = Math.max(maxY, bounds.y + bounds.height);
  }
  if (!Number.isFinite(minX)) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function rectFromBox(box: Box): DOMRect {
  const { x, y, width, height } = box;
  return {
    x,
    y,
    left: x,
    top: y,
    width,
    height,
    right: x + width,
    bottom: y + height,
    toJSON() {
      return { x, y, left: x, top: y, width, height, right: x + width, bottom: y + height };
    },
  } as DOMRect;
}

function findMarkerShape(marker: Element): Element {
  for (const shape of descendantShapes(marker)) {
    const bounds = shapeLocalBounds(shape);
    if (!bounds) continue;
    if (bounds.width > 0 || bounds.height > 0) {
      return shape;
    }
  }
  throw new Error("Could not find a rendered shape inside chart marker");
}

function markerLocalCenterInOwnUserSpace(marker: Element): {
  shape: Element;
  center: Point;
} {
  const shape = findMarkerShape(marker);
  const bounds = shapeLocalBounds(shape) as Box;
  return {
    shape,
    center: {
      x: bounds.x + bounds.width / 2,
      y: bounds.y + bounds.height / 2,
    },
  };
}

type FakeResizeObserverRecord = {
  callback: ResizeObserverCallback;
  targets: Set<Element>;
  observer?: ResizeObserver;
};

const resizeObservers = new Set<FakeResizeObserverRecord>();

let installed = false;
let currentViewport: ChartViewport = { scale: 1, tx: 120, ty: 40 };

function installResizeObserverPolyfill(): void {
  const window = globalThis.window;
  if (!window) return;
  if (typeof window.ResizeObserver === "function") return;
  class TestResizeObserver implements ResizeObserver {
    private readonly record: FakeResizeObserverRecord;

    constructor(callback: ResizeObserverCallback) {
      this.record = { callback, targets: new Set(), observer: this };
      resizeObservers.add(this.record);
    }

    observe(target: Element): void {
      this.record.targets.add(target);
    }

    unobserve(target: Element): void {
      this.record.targets.delete(target);
    }

    disconnect(): void {
      this.record.targets.clear();
      resizeObservers.delete(this.record);
    }
  }
  (window as unknown as { ResizeObserver: typeof ResizeObserver }).ResizeObserver =
    TestResizeObserver;
  (
    globalThis as unknown as { ResizeObserver: typeof ResizeObserver }
  ).ResizeObserver = TestResizeObserver;
}

function installPrototypePolyfills(): void {
  const window = globalThis.window;
  if (!window) return;

  Object.defineProperty(window, "scrollX", {
    configurable: true,
    get: () => pageScroll.left,
  });
  Object.defineProperty(window, "scrollY", {
    configurable: true,
    get: () => pageScroll.top,
  });
  Object.defineProperty(window, "pageXOffset", {
    configurable: true,
    get: () => pageScroll.left,
  });
  Object.defineProperty(window, "pageYOffset", {
    configurable: true,
    get: () => pageScroll.top,
  });
  const readScrollCoordinate = (
    optionsOrValue: unknown,
    fallback: number,
    key: "left" | "top",
  ): number => {
    if (typeof optionsOrValue === "object" && optionsOrValue !== null) {
      const value = (optionsOrValue as Record<string, unknown>)[key];
      return typeof value === "number" ? value : fallback;
    }
    return typeof optionsOrValue === "number" ? optionsOrValue : fallback;
  };
  window.scrollTo = ((
    optionsOrX: unknown,
    y?: number,
  ): void => {
    const left =
      typeof optionsOrX === "object" && optionsOrX !== null
        ? readScrollCoordinate(optionsOrX, pageScroll.left, "left")
        : readScrollCoordinate(optionsOrX, pageScroll.left, "left");
    const top =
      typeof optionsOrX === "object" && optionsOrX !== null
        ? readScrollCoordinate(optionsOrX, pageScroll.top, "top")
        : typeof y === "number"
          ? y
          : pageScroll.top;
    updatePageScroll(left, top);
  }) as typeof window.scrollTo;
  window.scrollBy = ((
    optionsOrX: unknown,
    y?: number,
  ): void => {
    const deltaLeft =
      typeof optionsOrX === "object" && optionsOrX !== null
        ? readScrollCoordinate(optionsOrX, 0, "left")
        : readScrollCoordinate(optionsOrX, 0, "left");
    const deltaTop =
      typeof optionsOrX === "object" && optionsOrX !== null
        ? readScrollCoordinate(optionsOrX, 0, "top")
        : typeof y === "number"
          ? y
          : 0;
    updatePageScroll(pageScroll.left + deltaLeft, pageScroll.top + deltaTop);
  }) as typeof window.scrollBy;

  const screenCTM = function (this: Element): TestMatrix {
    return screenMatrixFor(this, currentViewport);
  };
  const getBoundingClientRect = function (this: Element): DOMRect {
    return rectFromBox(screenBoundsForElement(this, currentViewport));
  };
  const getBBox = function (this: Element): DOMRect {
    return rectFromBox(localBoundsForElement(this));
  };
  const getCTM = function (this: Element): TestMatrix {
    return userToSvgMatrix(this);
  };

  const svgElementPrototype = window.SVGElement.prototype as unknown as Record<
    string,
    unknown
  >;
  svgElementPrototype.getScreenCTM = screenCTM;
  svgElementPrototype.getBoundingClientRect = getBoundingClientRect;
  svgElementPrototype.getBBox = getBBox;
  svgElementPrototype.getCTM = getCTM;

  if (window.SVGSVGElement) {
    const svgRootPrototype = window.SVGSVGElement
      .prototype as unknown as Record<string, unknown>;
    svgRootPrototype.getScreenCTM = screenCTM;
    svgRootPrototype.getBoundingClientRect = getBoundingClientRect;
    svgRootPrototype.getBBox = getBBox;
    Object.defineProperty(svgRootPrototype, "clientWidth", {
      configurable: true,
      get(this: Element) {
        return localBoundsForElement(this).width * currentViewport.scale;
      },
    });
    Object.defineProperty(svgRootPrototype, "clientHeight", {
      configurable: true,
      get(this: Element) {
        return localBoundsForElement(this).height * currentViewport.scale;
      },
    });
    Object.defineProperty(svgRootPrototype, "currentScale", {
      configurable: true,
      get() {
        return currentViewport.scale;
      },
    });
    svgRootPrototype.createSVGPoint = function (): {
      x: number;
      y: number;
      z: number;
      w: number;
      matrixTransform: (value: TestMatrix) => Point & {
        z: number;
        w: number;
        matrixTransform: (next: TestMatrix) => Point & { z: number; w: number };
      };
    } {
      const point = {
        x: 0,
        y: 0,
        z: 0,
        w: 1,
        matrixTransform(value: TestMatrix) {
          const transformed = value.transformPoint(this);
          return {
            x: transformed.x,
            y: transformed.y,
            z: transformed.z,
            w: transformed.w,
            matrixTransform(next: TestMatrix) {
              return next.transformPoint(this);
            },
          };
        },
      };
      return point;
    };
  }

  const patchDOMPoint = (constructor: unknown): void => {
    if (typeof constructor !== "function") return;
    const prototype = (constructor as { prototype?: Record<string, unknown> })
      .prototype;
    if (!prototype) return;
    prototype.matrixTransform = function (
      this: { x: number; y: number },
      value: TestMatrix,
    ) {
      const transformed = value.transformPoint(this);
      return new (window.DOMPoint as new (x: number, y: number) => unknown)(
        transformed.x,
        transformed.y,
      );
    };
  };
  patchDOMPoint(window.DOMPoint);
  patchDOMPoint(
    (window as unknown as { DOMPointReadOnly?: unknown }).DOMPointReadOnly,
  );

  const originalHtmlGetBoundingClientRect =
    window.HTMLElement.prototype.getBoundingClientRect;
  window.HTMLElement.prototype.getBoundingClientRect = function (
    this: HTMLElement,
  ): DOMRect {
    const chartRegion = this.closest(
      '[role="region"][aria-label="Scrollable chart"]',
    );
    const svg = chartRegion?.querySelector("svg");
    if (svg) {
      return getBoundingClientRect.call(svg);
    }
    return originalHtmlGetBoundingClientRect.call(this);
  };

  const elementPrototype = window.Element.prototype as unknown as Record<
    string,
    unknown
  >;
  if (typeof elementPrototype.setPointerCapture !== "function") {
    elementPrototype.setPointerCapture = function () {};
  }
  if (typeof elementPrototype.releasePointerCapture !== "function") {
    elementPrototype.releasePointerCapture = function () {};
  }
  if (typeof elementPrototype.hasPointerCapture !== "function") {
    elementPrototype.hasPointerCapture = function () {
      return false;
    };
  }
}

function injectProductionStyles(): void {
  if (typeof document === "undefined") {
    throw new Error(
      "Chart interaction tests require a jsdom document to load production chart styles",
    );
  }
  if (document.getElementById("test-chart-globals")) return;
  const path = resolve(process.cwd(), "src/app/globals.css");
  let css: string;
  try {
    css = readFileSync(path, "utf8");
  } catch (error) {
    throw new Error(
      `Unable to load production chart styles from ${path}: ${String(error)}`,
    );
  }
  const withoutImports = css.replace(/@import\s+[^;]+;/g, "");
  const style = document.createElement("style");
  style.id = "test-chart-globals";
  style.textContent = withoutImports;
  document.head.appendChild(style);
}

export function installChartTestEnvironment(): void {
  if (installed) return;
  installPrototypePolyfills();
  installResizeObserverPolyfill();
  injectProductionStyles();
  installed = true;
}

export function notifyChartResize(): void {
  installChartTestEnvironment();
  act(() => {
    window.dispatchEvent(new Event("resize"));
    for (const record of Array.from(resizeObservers)) {
      if (record.targets.size === 0) continue;
      const entries = Array.from(record.targets).map((target) => {
        const rect = target.getBoundingClientRect();
        return {
          target,
          contentRect: rect,
          borderBoxSize: [
            { inlineSize: rect.width, blockSize: rect.height },
          ],
          contentBoxSize: [
            { inlineSize: rect.width, blockSize: rect.height },
          ],
          devicePixelContentBoxSize: [
            { inlineSize: rect.width, blockSize: rect.height },
          ],
        } as unknown as ResizeObserverEntry;
      });
      record.callback(
        entries,
        record.observer as ResizeObserver,
      );
    }
  });
}

export function resetChartViewport(): void {
  installChartTestEnvironment();
  currentViewport = { scale: 1, tx: 120, ty: 40 };
  updatePageScroll(0, 0);
}

export function setChartViewport(viewport: ChartViewport): void {
  installChartTestEnvironment();
  currentViewport = { ...viewport };
}

export function scrollPageTo(left: number, top: number): void {
  installChartTestEnvironment();
  updatePageScroll(left, top);
  act(() => {
    document.documentElement.dispatchEvent(new Event("scroll"));
    document.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("scroll"));
  });
}

export function getChartViewport(): ChartViewport {
  return { ...currentViewport };
}

export function markerClientCenter(marker: Element): Point {
  installChartTestEnvironment();
  const { shape, center } = markerLocalCenterInOwnUserSpace(marker);
  const matrixToScreen = screenMatrixFor(shape, currentViewport);
  const transformed = matrixToScreen.transformPoint(center);
  return { x: transformed.x, y: transformed.y };
}

export function markerSvgCenter(marker: Element): Point {
  installChartTestEnvironment();
  const { shape, center } = markerLocalCenterInOwnUserSpace(marker);
  const transformed = userToSvgMatrix(shape).transformPoint(center);
  return { x: transformed.x, y: transformed.y };
}

export function placeMarkerAtClient(
  marker: Element,
  clientX: number,
  clientY: number,
  scale = 1,
): Point {
  installChartTestEnvironment();
  const svgCenter = markerSvgCenter(marker);
  let tx = clientX - scale * svgCenter.x;
  let ty = clientY - scale * svgCenter.y;
  currentViewport = { scale, tx, ty };
  for (let index = 0; index < 8; index += 1) {
    const actual = markerClientCenter(marker);
    const dx = clientX - actual.x;
    const dy = clientY - actual.y;
    if (dx === 0 && dy === 0) break;
    tx += dx;
    ty += dy;
    currentViewport = { scale, tx, ty };
  }
  return markerClientCenter(marker);
}

function pointerSurfaceFor(target: Element): Element {
  if (target.tagName.toLowerCase() === "svg") return target;
  return target.closest("svg") ?? target;
}

function pointerEventInit(
  clientX: number,
  clientY: number,
  pointerType: string,
  pointerId: number | undefined,
  overrides: Partial<PointerEventInit> = {},
): PointerEventInit {
  const defaultPointerId =
    pointerType === "touch" ? 7 : pointerType === "pen" ? 2 : 1;
  return {
    bubbles: true,
    cancelable: true,
    composed: true,
    clientX,
    clientY,
    pointerId: pointerId ?? defaultPointerId,
    pointerType,
    isPrimary: true,
    button: overrides.buttons === 0 ? 0 : -1,
    ...overrides,
  };
}

export function pointerMove(
  target: Element,
  clientX: number,
  clientY: number,
  pointerType: "mouse" | "pen" | "touch" = "mouse",
  pointerId?: number,
): void {
  fireEvent(
    pointerSurfaceFor(target),
    new window.PointerEvent(
      "pointermove",
      pointerEventInit(clientX, clientY, pointerType, pointerId, {
        buttons: pointerType === "touch" ? 1 : 0,
        button: -1,
      }),
    ),
  );
}

export function pointerDown(
  target: Element,
  clientX: number,
  clientY: number,
  pointerType: "mouse" | "pen" | "touch" = "mouse",
  pointerId?: number,
): void {
  fireEvent(
    pointerSurfaceFor(target),
    new window.PointerEvent(
      "pointerdown",
      pointerEventInit(clientX, clientY, pointerType, pointerId, {
        button: 0,
        buttons: 1,
      }),
    ),
  );
}

export function pointerUp(
  target: Element,
  clientX: number,
  clientY: number,
  pointerType: "mouse" | "pen" | "touch" = "mouse",
  pointerId?: number,
): void {
  fireEvent(
    pointerSurfaceFor(target),
    new window.PointerEvent(
      "pointerup",
      pointerEventInit(clientX, clientY, pointerType, pointerId, {
        button: 0,
        buttons: 0,
      }),
    ),
  );
}

export function pointerCancel(
  target: Element,
  clientX: number,
  clientY: number,
  pointerType: "mouse" | "pen" | "touch" = "touch",
  pointerId?: number,
): void {
  fireEvent(
    pointerSurfaceFor(target),
    new window.PointerEvent(
      "pointercancel",
      pointerEventInit(clientX, clientY, pointerType, pointerId, {
        buttons: 0,
      }),
    ),
  );
}

export function clickEvent(
  target: Element,
  clientX: number,
  clientY: number,
  detail = 1,
): void {
  fireEvent(
    target,
    new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX,
      clientY,
      button: 0,
      detail,
    }),
  );
}

export function pointerClick(
  target: Element,
  clientX: number,
  clientY: number,
  pointerType: "mouse" | "pen" | "touch" = "mouse",
  pointerId?: number,
): void {
  const surface = pointerSurfaceFor(target);
  pointerDown(surface, clientX, clientY, pointerType, pointerId);
  pointerUp(surface, clientX, clientY, pointerType, pointerId);
  clickEvent(surface, clientX, clientY, 1);
}

export function pointerLeave(
  target: Element,
  clientX = 0,
  clientY = 0,
  pointerType: "mouse" | "pen" | "touch" = "mouse",
  pointerId?: number,
): void {
  const surface = pointerSurfaceFor(target);
  fireEvent(
    surface,
    new window.PointerEvent(
      "pointerout",
      pointerEventInit(clientX, clientY, pointerType, pointerId, {
        bubbles: true,
        relatedTarget: null,
        buttons: 0,
      }),
    ),
  );
  fireEvent(
    surface,
    new window.PointerEvent(
      "pointerleave",
      pointerEventInit(clientX, clientY, pointerType, pointerId, {
        bubbles: false,
        relatedTarget: null,
        buttons: 0,
      }),
    ),
  );
}

export function mouseDown(
  target: Element,
  clientX: number,
  clientY: number,
): void {
  fireEvent(
    pointerSurfaceFor(target),
    new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX,
      clientY,
      button: 0,
      buttons: 1,
    }),
  );
}

export function mouseUp(
  target: Element,
  clientX: number,
  clientY: number,
): void {
  fireEvent(
    pointerSurfaceFor(target),
    new MouseEvent("mouseup", {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX,
      clientY,
      button: 0,
      buttons: 0,
    }),
  );
}

export function mouseClick(
  target: Element,
  clientX: number,
  clientY: number,
): void {
  const surface = pointerSurfaceFor(target);
  mouseDown(surface, clientX, clientY);
  mouseUp(surface, clientX, clientY);
  clickEvent(surface, clientX, clientY, 1);
}

export function activateWithoutPointer(
  target: Element,
  options: {
    clientX?: number;
    clientY?: number;
    detail?: number;
  } = {},
): void {
  clickEvent(
    target,
    options.clientX ?? 0,
    options.clientY ?? 0,
    options.detail ?? 0,
  );
}

export function mouseMove(
  target: Element,
  clientX: number,
  clientY: number,
): void {
  fireEvent(
    pointerSurfaceFor(target),
    new MouseEvent("mousemove", {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX,
      clientY,
      button: 0,
      buttons: 0,
    }),
  );
}

export async function yieldToNextTask(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

function visualProperties(element: Element): string {
  const computed = window.getComputedStyle(element);
  const properties = [
    "fill",
    "fill-opacity",
    "stroke",
    "stroke-opacity",
    "stroke-width",
    "stroke-dasharray",
    "opacity",
    "filter",
    "visibility",
    "display",
    "transform",
    "outline",
    "outline-color",
    "outline-width",
  ];
  return properties
    .map((property) => `${property}:${computed.getPropertyValue(property)}`)
    .join(";");
}

function visualAttributes(element: Element): string {
  const attributes = [
    "fill",
    "fill-opacity",
    "stroke",
    "stroke-opacity",
    "stroke-width",
    "stroke-dasharray",
    "stroke-dashoffset",
    "opacity",
    "filter",
    "visibility",
    "display",
    "transform",
    "style",
    "cx",
    "cy",
    "r",
    "rx",
    "ry",
    "x",
    "y",
    "width",
    "height",
    "x1",
    "y1",
    "x2",
    "y2",
    "d",
    "points",
  ];
  return attributes
    .map((name) => `${name}=${element.getAttribute(name) ?? ""}`)
    .join(" ");
}

export function markerVisualFingerprint(marker: Element): string {
  installChartTestEnvironment();
  const elements = [marker, ...Array.from(marker.querySelectorAll("*"))];
  return elements
    .map((element) => {
      const visualClass =
        element.getAttribute("class") ?? "";
      // Tailwind utility classes are not compiled into the jsdom stylesheet,
      // so include class tokens that directly describe visual utilities.
      const utilityClause = /(?:^|\s)(?:brightness|opacity|scale|stroke|fill|drop-shadow|blur|ring|outline|cursor-)[^\s]*/.test(
        visualClass,
      )
        ? ` utility=${visualClass}`
        : "";
      return `${element.tagName.toLowerCase()} [${visualAttributes(
        element,
      )}] {${visualProperties(element)}}${utilityClause}`;
    })
    .join("\n");
}

export function markerIdentity(marker: Element): string {
  return (
    marker.getAttribute("aria-label") ??
    marker.textContent ??
    marker.getAttribute("data-key") ??
    ""
  );
}

export function captureMarkerVisuals(
  markers: Element[],
): Map<string, string> {
  return new Map(
    markers.map((marker) => [
      markerIdentity(marker),
      markerVisualFingerprint(marker),
    ]),
  );
}

export function visuallyChangedMarkers(
  markers: Element[],
  baseline: Map<string, string>,
): Element[] {
  return markers.filter(
    (marker) =>
      markerVisualFingerprint(marker) !== baseline.get(markerIdentity(marker)),
  );
}

export function chartCursor(svg: Element): string {
  installChartTestEnvironment();
  const window = globalThis.window;
  let current: Element | null = svg;
  while (current && current !== document.body) {
    if (current instanceof window.HTMLElement || current instanceof window.SVGElement) {
      const inline = (current as HTMLElement).style?.cursor;
      if (inline) return inline;
    }
    const className = current.getAttribute("class") ?? "";
    if (/\bcursor-pointer\b/.test(className)) return "pointer";
    if (/\bcursor-default\b/.test(className)) return "default";
    if (/\bcursor-auto\b/.test(className)) return "auto";
    const computed = window.getComputedStyle(current).cursor;
    if (computed && computed !== "auto") return computed;
    current = current.parentElement;
  }
  return "auto";
}

export function distanceBetween(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
