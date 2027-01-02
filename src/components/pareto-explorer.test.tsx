// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ParetoExplorer } from "@/components/pareto-explorer";
import {
  markerClientCenter,
  pointerClick,
} from "@/test/chart-interaction";
import {
  EXTREME_POSITIVE_PRICE_PER_TOKEN,
  INTELLIGENCE,
  PRICES_PER_TOKEN,
  comparableModel,
  makeSnapshot,
  notComparedEntry,
} from "@/test/fixtures";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function namePattern(name: string): RegExp {
  return new RegExp(escapeRegExp(name));
}

function percentInput(label: "Input %" | "Output %"): HTMLInputElement {
  return screen.getByLabelText(label) as HTMLInputElement;
}

function percentValue(label: "Input %" | "Output %"): number {
  return Number(percentInput(label).value);
}

function changePercent(label: "Input %" | "Output %", value: number): void {
  fireEvent.change(percentInput(label), {
    target: { value: String(value) },
  });
}

function expectDisplayedPercent(
  label: "Input %" | "Output %",
  expected: number,
): void {
  const value = percentInput(label).value;
  expect(value.trim()).not.toBe("");
  expect(Number(value)).toBe(expected);
  expect(value).toMatch(/^\d+(?:\.\d{1,2})?$/);
}

function textElementContains(element: HTMLElement, name: string): boolean {
  return within(element).queryAllByText(namePattern(name)).length > 0;
}

function tableMatching(
  requiredNames: string[],
  forbiddenNames: string[] = [],
): HTMLElement | undefined {
  return screen.queryAllByRole("table").find((table) => {
    return (
      requiredNames.every((name) => textElementContains(table, name)) &&
      forbiddenNames.every((name) => !textElementContains(table, name))
    );
  });
}

function expectFrontierTable(
  frontierNames: string[],
  notFrontierNames: string[],
): void {
  expect(tableMatching(frontierNames, notFrontierNames)).toBeDefined();
}

function expectAllComparedTable(allNames: string[]): void {
  expect(tableMatching(allNames)).toBeDefined();
}

function expectNotComparedSummaryWithout(
  notComparedCount: number,
  modelName: string,
): void {
  expect(
    screen.getByRole("heading", { name: "Not compared" }),
  ).toBeVisible();
  expect(screen.getByText(`${notComparedCount} total`)).toBeVisible();
  expect(
    screen.queryAllByRole("button", { name: namePattern(modelName) }),
  ).toHaveLength(0);
  for (const table of screen.getAllByRole("table")) {
    expect(textElementContains(table, modelName)).toBe(false);
  }
}

function costPattern(cost: string): RegExp {
  const escaped = cost.replace(".", "\\.");
  const decimal = cost.includes(".") ? `${escaped}0*` : `${escaped}(?:\\.0+)?`;
  return new RegExp(`(?:^|[^0-9.])${decimal}(?:[^0-9]|$)`);
}

function rowCellTexts(row: HTMLElement): string[] {
  const htmlRow = row as HTMLTableRowElement;
  if (htmlRow.cells && htmlRow.cells.length > 0) {
    return Array.from(htmlRow.cells).map((cell) =>
      (cell.textContent ?? "").trim(),
    );
  }
  return within(row)
    .queryAllByRole("cell")
    .map((cell) => (cell.textContent ?? "").trim());
}

function expectModelCellMatches(
  modelName: string,
  headerPattern: RegExp,
  valuePattern: RegExp,
): void {
  const matches = screen.getAllByRole("table").flatMap((table) => {
    const headers = within(table)
      .queryAllByRole("columnheader")
      .map((header) => (header.textContent ?? "").trim());
    const columnIndex = headers.findIndex((header) =>
      headerPattern.test(header),
    );
    if (columnIndex < 0) return [];
    return within(table)
      .queryAllByRole("row")
      .filter((row) => textElementContains(row, modelName))
      .map((row) => rowCellTexts(row)[columnIndex] ?? "");
  });

  expect(matches.some((cellText) => valuePattern.test(cellText))).toBe(true);
}

function accessibleItemsContaining(name: string): HTMLElement[] {
  const candidates = [
    ...screen.queryAllByRole("row"),
    ...screen.queryAllByRole("listitem"),
    ...screen.queryAllByRole("article"),
  ];
  return candidates.filter((item) => textElementContains(item, name));
}

function expectAccessibleItem(name: string): HTMLElement {
  const items = accessibleItemsContaining(name);
  expect(items.length).toBeGreaterThan(0);
  return items[0];
}

const NOT_COMPARED_CATEGORY_ORDER = [
  "intelligence",
  "pricing",
  "both",
] as const;

const NOT_COMPARED_CATEGORY_TITLES = {
  intelligence: "Missing or unusable intelligence",
  pricing: "Missing or unusable pricing",
  both: "Missing or unusable intelligence and pricing (both)",
} as const;

const MISSING_FIELD_LABELS_FOR_TEST = {
  intelligence: "Intelligence",
  promptPrice: "Prompt price",
  completionPrice: "Completion price",
} as const;

type NotComparedTestEntry = ReturnType<typeof notComparedEntry>;

function expectedNotComparedGroups(entries: NotComparedTestEntry[]) {
  return NOT_COMPARED_CATEGORY_ORDER.map((category) => ({
    category,
    title: NOT_COMPARED_CATEGORY_TITLES[category],
    entries: entries.filter((entry) => entry.category === category),
  })).filter((group) => group.entries.length > 0);
}

function notComparedSection(): HTMLElement {
  return screen.getByRole("region", { name: /^not compared$/i });
}

function accessibleListItemsContaining(name: string): HTMLElement[] {
  return screen
    .queryAllByRole("listitem")
    .filter((item) => textElementContains(item, name));
}

function expectNotComparedEntryAccessible(
  section: HTMLElement,
  entry: NotComparedTestEntry,
): HTMLElement {
  const items = within(section)
    .queryAllByRole("listitem")
    .filter((item) => textElementContains(item, entry.name));
  expect(items.length).toBeGreaterThan(0);
  return items[0];
}

function expectNotComparedContentHidden(
  entries: NotComparedTestEntry[],
): void {
  const section = notComparedSection();
  expect(within(section).queryAllByRole("listitem")).toHaveLength(0);
  expect(
    within(section).queryAllByRole("heading", { level: 3 }),
  ).toHaveLength(0);
  for (const entry of entries) {
    expect(accessibleListItemsContaining(entry.name)).toHaveLength(0);
  }
  for (const group of expectedNotComparedGroups(entries)) {
    expect(
      screen.queryByRole("heading", {
        name: new RegExp(escapeRegExp(group.title)),
      }),
    ).not.toBeInTheDocument();
  }
  const exposedTextParagraphs = within(section)
    .queryAllByRole("paragraph")
    .filter((paragraph) => {
      const text = normalizedText(paragraph);
      return (
        /Missing or unusable:/i.test(text) ||
        entries.some((entry) => text.includes(entry.name))
      );
    });
  expect(exposedTextParagraphs).toHaveLength(0);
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

function pageText(): string {
  return normalizedText(document.body);
}

function numberTokenSource(value: string): string {
  const escaped = value.replace(".", "\\.");
  const decimal = value.includes(".") ? `${escaped}0*` : `${escaped}(?:\\.0+)?`;
  return `(?:^|[^0-9.])${decimal}(?:[^0-9]|$)`;
}

function markerNameMatcher(options: {
  names: string[];
  intelligence: number;
  cost: string;
  status: RegExp;
}): RegExp {
  const lookaheads = [
    ...options.names.map((name) => `(?=[\\s\\S]*${escapeRegExp(name)})`),
    `(?=[\\s\\S]*${numberTokenSource(String(options.intelligence))})`,
    `(?=[\\s\\S]*${numberTokenSource(options.cost)})`,
    `(?=[\\s\\S]*(?:${options.status.source}))`,
  ];
  return new RegExp(lookaheads.join(""), "i");
}

function getMarkerButton(options: {
  names: string[];
  intelligence: number;
  cost: string;
  status: RegExp;
}): HTMLElement {
  return screen.getByRole("button", { name: markerNameMatcher(options) });
}

function selectedDetailsRegion(): HTMLElement {
  return screen.getByRole("region", {
    name: /^selected coordinate details$/i,
  });
}

function findElementContainingAll(patterns: RegExp[]): HTMLElement {
  const elements = Array.from(document.body.getElementsByTagName("*"));
  let smallest: HTMLElement | undefined;
  let smallestLength = Number.POSITIVE_INFINITY;
  for (const element of elements) {
    if (!(element instanceof HTMLElement)) continue;
    const text = element.textContent ?? "";
    if (
      patterns.every((pattern) => pattern.test(text)) &&
      text.length < smallestLength
    ) {
      smallest = element;
      smallestLength = text.length;
    }
  }
  if (!smallest) {
    throw new Error("No element contains all expected content");
  }
  return smallest;
}

function methodNoteText(): string {
  const heading = screen.queryByRole("heading", { name: /method/i });
  const region = screen.queryByRole("region", { name: /method/i });
  let candidate: HTMLElement | null = heading ?? region;
  while (candidate && candidate !== document.body) {
    const text = candidate.textContent ?? "";
    if (
      /dominat/i.test(text) &&
      /prompt/i.test(text) &&
      /completion/i.test(text)
    ) {
      return text;
    }
    candidate = candidate.parentElement;
  }
  return document.body.textContent ?? "";
}

describe("ratio controls and comparison recomputation", () => {
  const balancedModel = comparableModel({
    id: "vendor/balanced",
    name: "Balanced Model",
    intelligence: INTELLIGENCE.average,
    promptPrice: PRICES_PER_TOKEN.two,
    completionPrice: PRICES_PER_TOKEN.two,
  });
  const highQualityModel = comparableModel({
    id: "vendor/high-quality",
    name: "High Quality Model",
    intelligence: INTELLIGENCE.frontier,
    promptPrice: PRICES_PER_TOKEN.ten,
    completionPrice: PRICES_PER_TOKEN.one,
  });
  const dominatedModel = comparableModel({
    id: "vendor/dominated",
    name: "Dominated Model",
    intelligence: INTELLIGENCE.belowAverage,
    promptPrice: PRICES_PER_TOKEN.four,
    completionPrice: PRICES_PER_TOKEN.forty,
  });
  const missingModel = notComparedEntry({
    id: "vendor/missing-data",
    name: "Missing Data Model",
    missingFields: ["intelligence"],
  });
  const snapshot = makeSnapshot({
    models: [balancedModel, highQualityModel, dominatedModel],
    notCompared: [missingModel],
  });

  it("starts at 75:25 and shows the expected costs and frontier", () => {
    render(<ParetoExplorer snapshot={snapshot} />);

    expect(percentValue("Input %")).toBe(75);
    expect(percentValue("Output %")).toBe(25);
    expectFrontierTable(
      ["Balanced Model", "High Quality Model"],
      ["Dominated Model"],
    );
    expectAllComparedTable([
      "Balanced Model",
      "High Quality Model",
      "Dominated Model",
    ]);
    expectModelCellMatches(
      "High Quality Model",
      /cost|\bc\b/i,
      costPattern("7.75"),
    );
    expectModelCellMatches(
      "Balanced Model",
      /cost|\bc\b/i,
      costPattern("2"),
    );
    expectModelCellMatches(
      "Dominated Model",
      /cost|\bc\b/i,
      costPattern("13"),
    );
  });

  it("updates the other percentage and recomputes costs and frontier when one field changes", () => {
    render(<ParetoExplorer snapshot={snapshot} />);

    changePercent("Input %", 50);

    expect(percentValue("Input %")).toBe(50);
    expect(percentValue("Output %")).toBe(50);
    expectFrontierTable(
      ["Balanced Model", "High Quality Model"],
      ["Dominated Model"],
    );
    expectModelCellMatches(
      "High Quality Model",
      /cost|\bc\b/i,
      costPattern("5.5"),
    );
    expectNotComparedSummaryWithout(
      snapshot.notCompared.length,
      missingModel.name,
    );

    changePercent("Output %", 20);

    expect(percentValue("Input %")).toBe(80);
    expect(percentValue("Output %")).toBe(20);
    expectModelCellMatches(
      "High Quality Model",
      /cost|\bc\b/i,
      costPattern("8.2"),
    );
    expectNotComparedSummaryWithout(
      snapshot.notCompared.length,
      missingModel.name,
    );
  });

  it("supports the 0:100 and 100:0 edge ratios without changing eligibility", () => {
    render(<ParetoExplorer snapshot={snapshot} />);

    changePercent("Input %", 0);

    expect(percentValue("Input %")).toBe(0);
    expect(percentValue("Output %")).toBe(100);
    expectFrontierTable(
      ["High Quality Model"],
      ["Balanced Model", "Dominated Model"],
    );
    expectModelCellMatches(
      "High Quality Model",
      /cost|\bc\b/i,
      costPattern("1"),
    );
    expectNotComparedSummaryWithout(
      snapshot.notCompared.length,
      missingModel.name,
    );

    changePercent("Output %", 0);

    expect(percentValue("Input %")).toBe(100);
    expect(percentValue("Output %")).toBe(0);
    expectFrontierTable(
      ["Balanced Model", "High Quality Model"],
      ["Dominated Model"],
    );
    expectModelCellMatches(
      "High Quality Model",
      /cost|\bc\b/i,
      costPattern("10"),
    );
    expectNotComparedSummaryWithout(
      snapshot.notCompared.length,
      missingModel.name,
    );
  });

  it("keeps the ratio and other field unchanged while a percent field is blank and restores it on blur", () => {
    render(<ParetoExplorer snapshot={snapshot} />);

    const input = percentInput("Input %");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "" } });

    expect(input.value).toBe("");
    expect(percentValue("Output %")).toBe(25);
    expectModelCellMatches(
      "High Quality Model",
      /cost|\bc\b/i,
      costPattern("7.75"),
    );
    expectFrontierTable(
      ["Balanced Model", "High Quality Model"],
      ["Dominated Model"],
    );

    fireEvent.blur(input);

    expect(percentValue("Input %")).toBe(75);
    expect(percentValue("Output %")).toBe(25);
    expectModelCellMatches(
      "High Quality Model",
      /cost|\bc\b/i,
      costPattern("7.75"),
    );

    const output = percentInput("Output %");
    fireEvent.focus(output);
    fireEvent.change(output, { target: { value: "" } });

    expect(output.value).toBe("");
    expect(percentValue("Input %")).toBe(75);
    expectModelCellMatches(
      "High Quality Model",
      /cost|\bc\b/i,
      costPattern("7.75"),
    );
    expectFrontierTable(
      ["Balanced Model", "High Quality Model"],
      ["Dominated Model"],
    );

    fireEvent.blur(output);

    expect(percentValue("Input %")).toBe(75);
    expect(percentValue("Output %")).toBe(25);
  });

  it("normalizes decimal percentages without floating-point artifacts", () => {
    render(<ParetoExplorer snapshot={snapshot} />);

    const input = percentInput("Input %");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "99.99" } });

    expect(percentInput("Input %").value).toMatch(/^99\.99$/);
    const output = percentInput("Output %");
    expect(output.value).toMatch(/^\d+(?:\.\d{1,2})?$/);
    expect(Number(output.value)).toBe(0.01);

    fireEvent.blur(input);

    expect(percentInput("Input %").value).toMatch(/^99\.99$/);
    expect(Number(percentInput("Output %").value)).toBe(0.01);
  });

  it("clamps percent input to 0-100", () => {
    render(<ParetoExplorer snapshot={snapshot} />);

    const input = percentInput("Input %");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "150" } });
    fireEvent.blur(input);

    expect(percentValue("Input %")).toBe(100);
    expect(percentValue("Output %")).toBe(0);

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "-5" } });
    fireEvent.blur(input);

    expect(percentValue("Input %")).toBe(0);
    expect(percentValue("Output %")).toBe(100);
  });
});

describe("decimal percentage typing", () => {
  const ratioCostModel = comparableModel({
    id: "vendor/ratio-cost-model",
    name: "Ratio Cost Model",
    intelligence: INTELLIGENCE.frontier,
    promptPrice: PRICES_PER_TOKEN.hundred,
    completionPrice: PRICES_PER_TOKEN.zero,
  });
  const steadyModel = comparableModel({
    id: "vendor/steady-model",
    name: "Steady Model",
    intelligence: INTELLIGENCE.average,
    promptPrice: PRICES_PER_TOKEN.two,
    completionPrice: PRICES_PER_TOKEN.two,
  });
  const lowValueModel = comparableModel({
    id: "vendor/low-value-model",
    name: "Low Value Model",
    intelligence: INTELLIGENCE.low,
    promptPrice: PRICES_PER_TOKEN.five,
    completionPrice: PRICES_PER_TOKEN.five,
  });
  const snapshot = makeSnapshot({
    models: [ratioCostModel, steadyModel, lowValueModel],
  });

  const inputTypingCases = [
    {
      typed: "0.01",
      expectedInput: 0.01,
      expectedOutput: 99.99,
      expectedCost: "0.01",
      frontier: ["Ratio Cost Model"],
      notFrontier: ["Steady Model", "Low Value Model"],
    },
    {
      typed: "10.05",
      expectedInput: 10.05,
      expectedOutput: 89.95,
      expectedCost: "10.05",
      frontier: ["Ratio Cost Model", "Steady Model"],
      notFrontier: ["Low Value Model"],
    },
    {
      typed: "50.05",
      expectedInput: 50.05,
      expectedOutput: 49.95,
      expectedCost: "50.05",
      frontier: ["Ratio Cost Model", "Steady Model"],
      notFrontier: ["Low Value Model"],
    },
    {
      typed: "1.01",
      expectedInput: 1.01,
      expectedOutput: 98.99,
      expectedCost: "1.01",
      frontier: ["Ratio Cost Model"],
      notFrontier: ["Steady Model", "Low Value Model"],
    },
    {
      typed: "75.00",
      expectedInput: 75,
      expectedOutput: 25,
      expectedCost: "75",
      frontier: ["Ratio Cost Model", "Steady Model"],
      notFrontier: ["Low Value Model"],
    },
    {
      typed: "0.50",
      expectedInput: 0.5,
      expectedOutput: 99.5,
      expectedCost: "0.5",
      frontier: ["Ratio Cost Model"],
      notFrontier: ["Steady Model", "Low Value Model"],
    },
  ];

  it.each(inputTypingCases)(
    "keeps per-keystroke decimal typing intact for Input % $typed",
    async ({
      typed,
      expectedInput,
      expectedOutput,
      expectedCost,
      frontier,
      notFrontier,
    }) => {
      const user = userEvent.setup();
      render(<ParetoExplorer snapshot={snapshot} />);

      const input = percentInput("Input %");
      await user.clear(input);
      await user.type(input, typed);

      expectDisplayedPercent("Input %", expectedInput);
      expectDisplayedPercent("Output %", expectedOutput);
      expectModelCellMatches(
        "Ratio Cost Model",
        /cost|\bc\b/i,
        costPattern(expectedCost),
      );
      expectFrontierTable(frontier, notFrontier);
    },
  );

  it("keeps per-keystroke decimal typing intact for Output %", async () => {
    const user = userEvent.setup();
    render(<ParetoExplorer snapshot={snapshot} />);

    const output = percentInput("Output %");
    await user.clear(output);
    await user.type(output, "0.01");

    expectDisplayedPercent("Output %", 0.01);
    expectDisplayedPercent("Input %", 99.99);
    expectModelCellMatches(
      "Ratio Cost Model",
      /cost|\bc\b/i,
      costPattern("99.99"),
    );
    expectFrontierTable(
      ["Ratio Cost Model", "Steady Model"],
      ["Low Value Model"],
    );
  });
});

describe("zero cost and frontier presentation", () => {
  it("shows a Free lane for zero-cost comparable models", () => {
    const freeModel = comparableModel({
      id: "vendor/free-comparable",
      name: "Zero Cost Model",
      intelligence: INTELLIGENCE.good,
      promptPrice: PRICES_PER_TOKEN.zero,
      completionPrice: PRICES_PER_TOKEN.zero,
    });
    const paidModel = comparableModel({
      id: "vendor/paid",
      name: "Paid Model",
      intelligence: INTELLIGENCE.frontier,
      promptPrice: PRICES_PER_TOKEN.five,
      completionPrice: PRICES_PER_TOKEN.five,
    });

    render(
      <ParetoExplorer
        snapshot={makeSnapshot({ models: [freeModel, paidModel] })}
      />,
    );

    expect(
      screen.getAllByText(/^free(?:\s+lane)?$/i).length,
    ).toBeGreaterThan(0);
    expectFrontierTable(["Zero Cost Model", "Paid Model"], []);
    expectAllComparedTable(["Zero Cost Model", "Paid Model"]);
  });

  it("never treats an extreme positive cost as free", () => {
    const extremeCostModel = comparableModel({
      id: "vendor/extreme-positive-cost",
      name: "Extreme Cost Model",
      intelligence: INTELLIGENCE.high,
      promptPrice: EXTREME_POSITIVE_PRICE_PER_TOKEN,
      completionPrice: EXTREME_POSITIVE_PRICE_PER_TOKEN,
    });

    render(
      <ParetoExplorer
        snapshot={makeSnapshot({ models: [extremeCostModel] })}
      />,
    );

    expect(screen.queryAllByText(/^free(?:\s+lane)?$/i)).toHaveLength(0);
    expectFrontierTable(["Extreme Cost Model"], []);
    expectAllComparedTable(["Extreme Cost Model"]);
    expect(
      screen.getAllByRole("button", {
        name: /(?=[\s\S]*Extreme Cost Model)(?=[\s\S]*(?:frontier|nondominated))/i,
      }).length,
    ).toBeGreaterThan(0);
  });

  it("distinguishes frontier models from dominated models in the tables", () => {
    const frontierModel = comparableModel({
      id: "vendor/top",
      name: "Top Model",
      intelligence: INTELLIGENCE.frontier,
      promptPrice: PRICES_PER_TOKEN.one,
      completionPrice: PRICES_PER_TOKEN.one,
    });
    const dominatedModel = comparableModel({
      id: "vendor/lagging",
      name: "Lagging Model",
      intelligence: INTELLIGENCE.low,
      promptPrice: PRICES_PER_TOKEN.five,
      completionPrice: PRICES_PER_TOKEN.five,
    });

    render(
      <ParetoExplorer
        snapshot={makeSnapshot({
          models: [frontierModel, dominatedModel],
        })}
      />,
    );

    expectFrontierTable(["Top Model"], ["Lagging Model"]);
    expectAllComparedTable(["Top Model", "Lagging Model"]);
    expect(accessibleItemsContaining("Top Model").length).toBeGreaterThan(0);
    expect(
      accessibleItemsContaining("Lagging Model").length,
    ).toBeGreaterThan(0);
  });

  it("shows equivalent models with a shared visible count and details", () => {
    const equivalentAlpha = comparableModel({
      id: "vendor/equivalent-alpha",
      name: "Equivalent Alpha",
      intelligence: INTELLIGENCE.aboveAverage,
      promptPrice: PRICES_PER_TOKEN.two,
      completionPrice: PRICES_PER_TOKEN.six,
    });
    const equivalentBeta = comparableModel({
      id: "vendor/equivalent-beta",
      name: "Equivalent Beta",
      intelligence: INTELLIGENCE.aboveAverage,
      promptPrice: PRICES_PER_TOKEN.four,
      completionPrice: PRICES_PER_TOKEN.zero,
    });
    const otherModel = comparableModel({
      id: "vendor/other",
      name: "Other Model",
      intelligence: INTELLIGENCE.average,
      promptPrice: PRICES_PER_TOKEN.six,
      completionPrice: PRICES_PER_TOKEN.six,
    });

    render(
      <ParetoExplorer
        snapshot={makeSnapshot({
          models: [equivalentAlpha, equivalentBeta, otherModel],
          notCompared: [
            notComparedEntry({
              id: "vendor/missing",
              name: "Missing Row Model",
            }),
          ],
          excluded: 1,
        })}
      />,
    );

    expectFrontierTable(
      ["Equivalent Alpha", "Equivalent Beta"],
      ["Other Model"],
    );
    expectAllComparedTable([
      "Equivalent Alpha",
      "Equivalent Beta",
      "Other Model",
    ]);
    expectModelCellMatches(
      "Equivalent Alpha",
      /intelligence|\bq\b/i,
      /(?:^|[^0-9.])55(?:[^0-9]|$)/,
    );
    expectModelCellMatches(
      "Equivalent Beta",
      /cost|\bc\b/i,
      costPattern("3"),
    );
    expect(
      screen.queryAllByText(/^(?:×|x)?\s*2(?:\s+(?:models?|points?))?$/i)
        .length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText("Equivalent Alpha").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Equivalent Beta").length).toBeGreaterThan(0);
  });
});

describe("chart markers, details, and roving keyboard", () => {
  const equivalentAlpha = comparableModel({
    id: "vendor/chart-equivalent-alpha",
    name: "Equivalent Alpha",
    intelligence: INTELLIGENCE.aboveAverage,
    promptPrice: PRICES_PER_TOKEN.three,
    completionPrice: PRICES_PER_TOKEN.three,
  });
  const equivalentBeta = comparableModel({
    id: "vendor/chart-equivalent-beta",
    name: "Equivalent Beta",
    intelligence: INTELLIGENCE.aboveAverage,
    promptPrice: PRICES_PER_TOKEN.three,
    completionPrice: PRICES_PER_TOKEN.three,
  });
  const topTierModel = comparableModel({
    id: "vendor/chart-top-tier",
    name: "Top Tier Model",
    intelligence: INTELLIGENCE.frontier,
    promptPrice: PRICES_PER_TOKEN.ten,
    completionPrice: PRICES_PER_TOKEN.two,
  });
  const laggingModel = comparableModel({
    id: "vendor/chart-lagging",
    name: "Lagging Model",
    intelligence: INTELLIGENCE.low,
    promptPrice: PRICES_PER_TOKEN.twelve,
    completionPrice: PRICES_PER_TOKEN.forty,
  });
  const snapshot = makeSnapshot({
    models: [
      equivalentAlpha,
      equivalentBeta,
      topTierModel,
      laggingModel,
    ],
  });

  const markerDefinitions = {
    equivalent: {
      names: [equivalentAlpha.name, equivalentBeta.name],
      intelligence: equivalentAlpha.intelligence,
      cost: "3",
      status: /frontier|nondominated/i,
    },
    topTier: {
      names: [topTierModel.name],
      intelligence: topTierModel.intelligence,
      cost: "8",
      status: /frontier|nondominated/i,
    },
    lagging: {
      names: [laggingModel.name],
      intelligence: laggingModel.intelligence,
      cost: "19",
      status: /dominat/i,
    },
  };

  type MarkerKey = keyof typeof markerDefinitions;

  function chartMarker(key: MarkerKey): HTMLElement {
    return getMarkerButton(markerDefinitions[key]);
  }

  function allChartMarkers(): HTMLElement[] {
    return (Object.keys(markerDefinitions) as MarkerKey[]).map(chartMarker);
  }

  function expectedNavigationOrder(): HTMLElement[] {
    return (Object.keys(markerDefinitions) as MarkerKey[])
      .map((key) => ({
        key,
        cost: Number(markerDefinitions[key].cost),
        intelligence: markerDefinitions[key].intelligence,
      }))
      .sort(
        (a, b) =>
          a.cost - b.cost || a.intelligence - b.intelligence,
      )
      .map(({ key }) => chartMarker(key));
  }

  it("exposes accessible marker buttons and updates Selected coordinate details on click and keyboard", async () => {
    const user = userEvent.setup();
    render(<ParetoExplorer snapshot={snapshot} />);

    const equivalent = chartMarker("equivalent");
    const topTier = chartMarker("topTier");
    const lagging = chartMarker("lagging");

    const chartSurface = screen.getByRole("group", {
      name: /scatter plot/i,
    });
    const laggingCenter = markerClientCenter(lagging);
    pointerClick(chartSurface, laggingCenter.x, laggingCenter.y, "mouse");

    const laggingText = normalizedText(selectedDetailsRegion());
    expect(laggingText).toContain("Lagging Model");
    expect(laggingText).not.toContain("Top Tier Model");
    expect(laggingText).not.toContain("Equivalent Alpha");
    expect(laggingText).toMatch(/\b30\b/);
    expect(laggingText).toMatch(costPattern("19"));
    expect(laggingText).toMatch(/prompt/i);
    expect(laggingText).toMatch(/completion/i);
    expect(laggingText).toMatch(costPattern("12"));
    expect(laggingText).toMatch(costPattern("40"));
    expect(laggingText).toMatch(/dominat/i);

    equivalent.focus();
    await user.keyboard("{Enter}");

    const equivalentText = normalizedText(selectedDetailsRegion());
    expect(equivalentText).toContain("Equivalent Alpha");
    expect(equivalentText).toContain("Equivalent Beta");
    expect(equivalentText).not.toContain("Lagging Model");
    expect(equivalentText).toMatch(/\b55\b/);
    expect(equivalentText).toMatch(costPattern("3"));
    expect(equivalentText).toMatch(/frontier|nondominated/i);
    expect(equivalentText).toMatch(
      /(?:^|[^0-9.])2(?:\s*(?:models?|points?))?(?=[^0-9]|$)/i,
    );

    topTier.focus();
    await user.keyboard(" ");

    const topTierText = normalizedText(selectedDetailsRegion());
    expect(topTierText).toContain("Top Tier Model");
    expect(topTierText).not.toContain("Lagging Model");
    expect(topTierText).not.toContain("Equivalent Alpha");
    expect(topTierText).toMatch(/\b80\b/);
    expect(topTierText).toMatch(costPattern("8"));
    expect(topTierText).toMatch(costPattern("10"));
    expect(topTierText).toMatch(costPattern("2"));
    expect(topTierText).toMatch(/frontier|nondominated/i);
  });

  it("uses a single roving chart tab stop while keeping the rest of the page reachable", async () => {
    const user = userEvent.setup();
    render(
      <>
        <button type="button">Before chart</button>
        <ParetoExplorer snapshot={snapshot} />
        <button type="button">After chart</button>
      </>,
    );

    const before = screen.getByRole("button", { name: "Before chart" });
    const after = screen.getByRole("button", { name: "After chart" });
    const markers = allChartMarkers();

    before.focus();
    const visited: Element[] = [];
    for (let step = 0; step < 100; step += 1) {
      await user.tab();
      const active = document.activeElement;
      if (!active || active === document.body) break;
      visited.push(active);
      if (active === after) break;
    }

    expect(visited).toContain(after);
    expect(markers.filter((marker) => visited.includes(marker))).toHaveLength(
      1,
    );
  });

  it("moves marker focus in cost/Q order with arrows, Home, and End", async () => {
    const user = userEvent.setup();
    render(<ParetoExplorer snapshot={snapshot} />);

    const markers = expectedNavigationOrder();
    const first = markers[0];
    const second = markers[1];
    const third = markers[2];

    first.focus();
    expect(first).toHaveFocus();

    await user.keyboard("{ArrowRight}");
    expect(second).toHaveFocus();

    await user.keyboard("{ArrowDown}");
    expect(third).toHaveFocus();

    await user.keyboard("{ArrowLeft}");
    expect(second).toHaveFocus();

    await user.keyboard("{ArrowUp}");
    expect(first).toHaveFocus();

    await user.keyboard("{ArrowRight}");
    await user.keyboard("{ArrowLeft}");
    expect(first).toHaveFocus();

    third.focus();
    await user.keyboard("{Home}");
    expect(first).toHaveFocus();

    await user.keyboard("{End}");
    expect(third).toHaveFocus();
  });
});

describe("search", () => {
  const alphaModel = comparableModel({
    id: "vendor/alpha",
    name: "Alpha Model",
    intelligence: INTELLIGENCE.frontier,
    promptPrice: PRICES_PER_TOKEN.ten,
    completionPrice: PRICES_PER_TOKEN.zero,
  });
  const gammaModel = comparableModel({
    id: "vendor/gamma",
    name: "Gamma Model",
    intelligence: INTELLIGENCE.high,
    promptPrice: PRICES_PER_TOKEN.five,
    completionPrice: PRICES_PER_TOKEN.zero,
  });
  const betaModel = comparableModel({
    id: "vendor/beta",
    name: "Beta Model",
    intelligence: INTELLIGENCE.average,
    promptPrice: PRICES_PER_TOKEN.four,
    completionPrice: PRICES_PER_TOKEN.ten,
  });

  it("filters tables without changing frontier membership", async () => {
    const user = userEvent.setup();
    render(
      <ParetoExplorer
        snapshot={makeSnapshot({
          models: [alphaModel, gammaModel, betaModel],
        })}
      />,
    );

    expectFrontierTable(["Alpha Model", "Gamma Model"], ["Beta Model"]);
    expectAllComparedTable(["Alpha Model", "Gamma Model", "Beta Model"]);

    const search = screen.getByLabelText("Search models");
    await user.type(search, "Alpha");

    const filteredTableText = screen
      .getAllByRole("table")
      .map((table) => table.textContent ?? "")
      .join("\n");
    expect(filteredTableText).toMatch(/Alpha Model/);
    expect(filteredTableText).not.toMatch(/Gamma Model/);
    expect(filteredTableText).not.toMatch(/Beta Model/);

    await user.clear(search);

    expectFrontierTable(["Alpha Model", "Gamma Model"], ["Beta Model"]);
    expectAllComparedTable(["Alpha Model", "Gamma Model", "Beta Model"]);
  });

  it("does not make a dominated model part of the frontier while searching", async () => {
    const user = userEvent.setup();
    render(
      <ParetoExplorer
        snapshot={makeSnapshot({
          models: [alphaModel, gammaModel, betaModel],
        })}
      />,
    );

    const search = screen.getByLabelText("Search models");
    await user.type(search, "Beta");

    const filteredTableText = screen
      .getAllByRole("table")
      .map((table) => table.textContent ?? "")
      .join("\n");
    expect(filteredTableText).toMatch(/Beta Model/);
    expect(filteredTableText).not.toMatch(/Alpha Model/);
    expect(filteredTableText).not.toMatch(/Gamma Model/);

    await user.clear(search);

    expectFrontierTable(["Alpha Model", "Gamma Model"], ["Beta Model"]);
    expectAllComparedTable(["Alpha Model", "Gamma Model", "Beta Model"]);
  });
});

describe("not compared, coverage, method, and attribution", () => {
  const comparedModel = comparableModel({
    id: "vendor/compared",
    name: "Compared Model",
    intelligence: INTELLIGENCE.high,
    promptPrice: PRICES_PER_TOKEN.one,
    completionPrice: PRICES_PER_TOKEN.two,
  });
  const noIntelligence = notComparedEntry({
    id: "vendor/no-intelligence",
    name: "No Intelligence Model",
    missingFields: ["intelligence"],
  });
  const noPromptPrice = notComparedEntry({
    id: "vendor/no-prompt",
    name: "No Prompt Price Model",
    missingFields: ["promptPrice"],
  });
  const noCompletionPrice = notComparedEntry({
    id: "vendor/no-completion",
    name: "No Completion Price Model",
    missingFields: ["completionPrice"],
  });
  const brokenData = notComparedEntry({
    id: "vendor/broken",
    name: "Broken Data Model",
    missingFields: ["intelligence", "promptPrice"],
  });
  const notComparedEntries = [
    noIntelligence,
    noPromptPrice,
    noCompletionPrice,
    brokenData,
  ];
  const notComparedSnapshot = makeSnapshot({
    models: [comparedModel],
    notCompared: notComparedEntries,
    excluded: 2,
  });

  it("renders a Not compared section at the bottom with exact classifications", async () => {
    const user = userEvent.setup();
    render(
      <ParetoExplorer
        snapshot={makeSnapshot({
          models: [comparedModel],
          notCompared: [
            noIntelligence,
            noPromptPrice,
            noCompletionPrice,
            brokenData,
          ],
          excluded: 2,
        })}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Show not compared models" }),
    );

    const heading = screen.getByRole("heading", { name: /not compared/i });
    expect(heading).toBeInTheDocument();

    const comparedTable = tableMatching(["Compared Model"]);
    expect(comparedTable).toBeDefined();
    if (comparedTable) {
      expect(
        comparedTable.compareDocumentPosition(heading) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }

    const methodElement = findElementContainingAll([
      /batch/i,
      /tee/i,
      /dominat/i,
      /prompt/i,
      /completion/i,
    ]);
    expect(
      methodElement.compareDocumentPosition(heading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    for (const entry of [
      noIntelligence,
      noPromptPrice,
      noCompletionPrice,
      brokenData,
    ]) {
      expectAccessibleItem(entry.name);
    }

    const intelligenceItem = expectAccessibleItem(noIntelligence.name);
    expect(intelligenceItem.textContent).toMatch(/intelligence/i);
    expect(intelligenceItem.textContent).not.toMatch(/prompt\s*price/i);
    expect(intelligenceItem.textContent).not.toMatch(/completion\s*price/i);

    const promptItem = expectAccessibleItem(noPromptPrice.name);
    expect(promptItem.textContent).toMatch(/prompt\s*price/i);
    expect(promptItem.textContent).not.toMatch(/intelligence/i);
    expect(promptItem.textContent).not.toMatch(/completion\s*price/i);

    const completionItem = expectAccessibleItem(noCompletionPrice.name);
    expect(completionItem.textContent).toMatch(/completion\s*price/i);
    expect(completionItem.textContent).not.toMatch(/prompt\s*price/i);
    expect(completionItem.textContent).not.toMatch(/intelligence/i);

    const bothItem = expectAccessibleItem(brokenData.name);
    expect(bothItem.textContent).toMatch(/intelligence/i);
    expect(bothItem.textContent).toMatch(/prompt\s*price/i);
    expect(bothItem.textContent).not.toMatch(/completion\s*price/i);
  });

  it("is collapsed by default with one disclosure control and hidden content", () => {
    render(<ParetoExplorer snapshot={notComparedSnapshot} />);

    expect(
      screen.getByRole("heading", { name: "Not compared" }),
    ).toBeVisible();
    expect(
      screen.getByText(`${notComparedEntries.length} total`),
    ).toBeVisible();

    expect(
      screen.getAllByRole("button", { name: /not compared models/i }),
    ).toHaveLength(1);
    const disclosure = screen.getByRole("button", {
      name: "Show not compared models",
    });
    expect(disclosure).toHaveAttribute("aria-expanded", "false");
    const controlsId = disclosure.getAttribute("aria-controls");
    expect(controlsId).toBeTruthy();
    expect(document.getElementById(controlsId ?? "")).not.toBeNull();

    expectNotComparedContentHidden(notComparedEntries);
  });

  it("expands and collapses with group headings, entries, and exact fields", async () => {
    const user = userEvent.setup();
    render(<ParetoExplorer snapshot={notComparedSnapshot} />);

    await user.click(
      screen.getByRole("button", { name: "Show not compared models" }),
    );

    const hideButton = screen.getByRole("button", {
      name: "Hide not compared models",
    });
    expect(hideButton).toHaveAttribute("aria-expanded", "true");
    const controlsId = hideButton.getAttribute("aria-controls");
    expect(controlsId).toBeTruthy();
    const controlled = document.getElementById(controlsId ?? "");
    expect(controlled).not.toBeNull();

    const section = notComparedSection();
    const groups = expectedNotComparedGroups(notComparedEntries);
    const groupHeadings = within(section).getAllByRole("heading", {
      level: 3,
    });
    expect(groupHeadings).toHaveLength(groups.length);
    groups.forEach((group, index) => {
      const unit = group.entries.length === 1 ? "model" : "models";
      expect(groupHeadings[index]).toHaveAccessibleName(
        new RegExp(
          `${escapeRegExp(group.title)}\\s*\\(${group.entries.length} ${unit}\\)`,
        ),
      );
    });

    expect(within(section).getAllByRole("listitem")).toHaveLength(
      notComparedEntries.length,
    );
    for (const entry of notComparedEntries) {
      const item = expectNotComparedEntryAccessible(section, entry);
      const classification = normalizedText(item)
        .split("Missing or unusable:")[1]
        ?.trim();
      const expectedFields = entry.missingFields
        .map((field) => MISSING_FIELD_LABELS_FOR_TEST[field])
        .join(", ");
      expect(classification).toBe(expectedFields);
    }
    if (controlled) {
      expect(within(controlled).getAllByRole("listitem")).toHaveLength(
        notComparedEntries.length,
      );
    }

    await user.click(hideButton);

    const showButton = screen.getByRole("button", {
      name: "Show not compared models",
    });
    expect(showButton).toHaveAttribute("aria-expanded", "false");
    expectNotComparedContentHidden(notComparedEntries);
  });

  it.each([
    { label: "Enter", key: "{Enter}" },
    { label: "Space", key: " " },
  ])(
    "toggles expansion with $label keyboard activation",
    async ({ key }) => {
      const user = userEvent.setup();
      render(<ParetoExplorer snapshot={notComparedSnapshot} />);

      const showButton = screen.getByRole("button", {
        name: "Show not compared models",
      });
      showButton.focus();
      expect(showButton).toHaveFocus();

      await user.keyboard(key);

      let toggle = screen.getByRole("button", {
        name: "Hide not compared models",
      });
      expect(toggle).toHaveAttribute("aria-expanded", "true");
      expect(toggle).toHaveFocus();
      expect(
        within(notComparedSection()).getAllByRole("listitem"),
      ).toHaveLength(notComparedEntries.length);

      await user.keyboard(key);

      toggle = screen.getByRole("button", {
        name: "Show not compared models",
      });
      expect(toggle).toHaveAttribute("aria-expanded", "false");
      expect(toggle).toHaveFocus();
      expect(
        within(notComparedSection()).queryAllByRole("listitem"),
      ).toHaveLength(0);
    },
  );

  it("keeps the expanded state across ratio edits and search typing and resets on a fresh render", async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <ParetoExplorer snapshot={notComparedSnapshot} />,
    );

    expect(
      screen.getByRole("button", { name: "Show not compared models" }),
    ).toHaveAttribute("aria-expanded", "false");

    await user.click(
      screen.getByRole("button", { name: "Show not compared models" }),
    );

    const input = percentInput("Input %");
    await user.clear(input);
    await user.type(input, "50");

    expectDisplayedPercent("Input %", 50);
    expectDisplayedPercent("Output %", 50);
    expect(
      screen.getByRole("button", { name: "Hide not compared models" }),
    ).toHaveAttribute("aria-expanded", "true");
    for (const entry of notComparedEntries) {
      expectNotComparedEntryAccessible(notComparedSection(), entry);
    }

    const search = screen.getByLabelText("Search models");
    await user.type(search, "Compared");
    expect(search).toHaveValue("Compared");

    expect(
      screen.getByRole("button", { name: "Hide not compared models" }),
    ).toHaveAttribute("aria-expanded", "true");
    for (const entry of notComparedEntries) {
      expectNotComparedEntryAccessible(notComparedSection(), entry);
    }

    unmount();

    render(<ParetoExplorer snapshot={notComparedSnapshot} />);
    expect(
      screen.getByRole("button", { name: "Show not compared models" }),
    ).toHaveAttribute("aria-expanded", "false");
    expectNotComparedContentHidden(notComparedEntries);
  });

  it("shows the empty-state message without a disclosure control when there are no not-compared models", () => {
    render(
      <ParetoExplorer
        snapshot={makeSnapshot({
          models: [comparedModel],
          notCompared: [],
          excluded: 2,
        })}
      />,
    );

    expect(
      screen.queryAllByRole("button", { name: /not compared models/i }),
    ).toHaveLength(0);
    expect(
      screen.getByRole("heading", { name: "Not compared" }),
    ).toBeVisible();
    expect(screen.getByText("0 total")).toBeVisible();
    expect(
      screen.getByText(
        "All in-scope models have usable intelligence and pricing data, so none are listed here.",
      ),
    ).toBeVisible();
  });

  it("shows reconciled coverage counts, fetch time, and attribution", () => {
    const coverageModels = ["Aurora", "Boreal", "Cinder", "Drift", "Ember"].map(
      (suffix, index) =>
        comparableModel({
          id: `vendor/${suffix.toLowerCase()}`,
          name: `${suffix} Coverage Model`,
          intelligence: 31 + index * 10,
          promptPrice: PRICES_PER_TOKEN.one,
          completionPrice: PRICES_PER_TOKEN.two,
        }),
    );
    const missingEntries = ["Uno", "Dos", "Tres", "Cuatro"].map((suffix) =>
      notComparedEntry({
        id: `vendor/missing-${suffix.toLowerCase()}`,
        name: `Missing ${suffix}`,
        missingFields: ["intelligence"],
      }),
    );

    render(
      <ParetoExplorer
        snapshot={makeSnapshot({
          models: coverageModels,
          notCompared: missingEntries,
          excluded: 2,
        })}
      />,
    );

    const text = pageText();
    expect(text).toMatch(
      /(?:total(?:\s+entries)?[^0-9]{0,30}11\b|\b11[^0-9]{0,30}total)/i,
    );
    expect(text).toMatch(
      /(?:not\s+compared[^0-9]{0,30}4\b|\b4[^0-9]{0,30}not\s+compared)/i,
    );
    expect(text).toMatch(
      /(?:(?<!not\s)\bcompared[^0-9]{0,30}5\b|\b5[^0-9]{0,30}(?<!not\s)compared)/i,
    );
    expect(text).toMatch(
      /(?:excluded(?:\s+by\s+scope)?[^0-9]{0,40}2\b|\b2[^0-9]{0,40}excluded)/i,
    );

    expect(text).toMatch(
      /(?:2026-01-15|Jan(?:uary)?\s+15,?\s+2026|15\s+Jan(?:uary)?\s+2026|1\/15\/2026|15\/01\/2026|\b15\b[^0-9]{0,30}\b2026\b)/i,
    );
    expect(text).toMatch(/openrouter/i);
    expect(text).toMatch(/artificial\s+analysis/i);
  });

  it("explains scope, Q, dominance, and the cost formula at the current ratio", () => {
    render(
      <ParetoExplorer
        snapshot={makeSnapshot({
          models: [comparedModel],
          notCompared: [noIntelligence],
          excluded: 1,
        })}
      />,
    );

    const defaultNote = methodNoteText();
    expect(defaultNote).toMatch(/batch/i);
    expect(defaultNote).toMatch(/tee/i);
    expect(defaultNote).toMatch(/free/i);
    expect(defaultNote).toMatch(/(?:~|alias)/i);
    expect(defaultNote).toMatch(/intelligence/i);
    expect(defaultNote).toMatch(/prompt/i);
    expect(defaultNote).toMatch(/completion/i);
    expect(defaultNote).toMatch(/75|0\.75/);
    expect(defaultNote).toMatch(/25|0\.25/);
    expect(defaultNote).toMatch(/dominat/i);

    changePercent("Input %", 80);
    expect(percentValue("Output %")).toBe(20);

    const updatedNote = methodNoteText();
    expect(updatedNote).toMatch(/80|0\.8\b/);
    expect(updatedNote).toMatch(/20|0\.2\b/);
  });
});
