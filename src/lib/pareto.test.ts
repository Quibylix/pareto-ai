import { describe, expect, it } from "vitest";
import {
  DEFAULT_RATIO,
  buildComparison,
  buildSnapshot,
  dominates,
  isOutOfScope,
  weightedCostPerMillion,
  type ComparableModel,
  type MissingDataCategory,
  type MissingField,
} from "@/lib/pareto";
import {
  FIXTURE_FETCHED_AT,
  INTELLIGENCE,
  PRICES_PER_TOKEN,
  RATIOS,
  comparableModel,
  rawModel,
} from "@/test/fixtures";

function normalizeDecimal(value: string): string {
  expect(typeof value).toBe("string");
  const trimmed = value.trim();
  expect(trimmed).toMatch(/^\d+(?:\.\d+)?$/);
  const [whole, fraction = ""] = trimmed.split(".");
  const cleanWhole = whole.replace(/^0+(?=\d)/, "");
  const cleanFraction = fraction.replace(/0+$/, "");
  return cleanFraction ? `${cleanWhole}.${cleanFraction}` : cleanWhole;
}

function expectExactDecimal(actual: string, expected: string): void {
  expect(normalizeDecimal(actual)).toBe(normalizeDecimal(expected));
}

function expectSameMissingFields(
  actual: MissingField[],
  expected: MissingField[],
): void {
  expect([...actual].sort()).toEqual([...expected].sort());
}

function position(intelligence: number, cost: string) {
  return { intelligence, cost };
}

function modelAtInputCost(
  overrides: Partial<ComparableModel> & { cost: keyof typeof PRICES_PER_TOKEN },
): ComparableModel {
  const { cost, ...rest } = overrides;
  return comparableModel({
    completionPrice: PRICES_PER_TOKEN.zero,
    promptPrice: PRICES_PER_TOKEN[cost],
    ...rest,
  });
}

describe("scope exclusions", () => {
  it.each([
    "vendor/model:batch",
    "vendor/model:tee",
    "vendor/model:free",
    "~vendor/alias",
  ])("excludes %s by id", (id) => {
    expect(isOutOfScope(rawModel({ id }))).toBe(true);
  });

  it("excludes entries with a non-null alias_target", () => {
    expect(
      isOutOfScope(
        rawModel({
          id: "vendor/public-name",
          alias_target: "vendor/alias-target",
        }),
      ),
    ).toBe(true);
  });

  it("keeps standard entries with a null or absent alias_target", () => {
    expect(isOutOfScope(rawModel({ id: "vendor/standard" }))).toBe(false);
    expect(
      isOutOfScope(rawModel({ id: "vendor/standard", alias_target: null })),
    ).toBe(false);
  });

  it("applies scope exclusions before missing-data checks and counts combined matches once", () => {
    const rawModels = [
      rawModel({ id: "vendor/valid", name: "Valid Model" }),
      rawModel({
        id: "vendor/broken:free",
        name: "Broken Free Variant",
        benchmarks: null,
        pricing: null,
      }),
      rawModel({
        id: "~vendor/alias:batch",
        name: "Aliased Batch Variant",
        alias_target: "vendor/valid",
        benchmarks: null,
        pricing: null,
      }),
      rawModel({
        id: "vendor/missing-q",
        name: "Missing Q",
        benchmarks: null,
      }),
    ];

    const snapshot = buildSnapshot(rawModels, FIXTURE_FETCHED_AT);

    expect(snapshot.counts).toEqual({
      total: rawModels.length,
      compared: 1,
      notCompared: 1,
      excluded: 2,
    });
    expect(snapshot.models.map((model) => model.name)).toEqual(["Valid Model"]);
    expect(snapshot.notCompared.map((entry) => entry.name)).toEqual([
      "Missing Q",
    ]);
  });
});

describe("eligibility and missing-data classification", () => {
  const cases: Array<{
    label: string;
    model: ReturnType<typeof rawModel>;
    missingFields: MissingField[];
    category: MissingDataCategory;
  }> = [
    {
      label: "absent intelligence",
      model: rawModel({
        id: "vendor/no-benchmarks",
        name: "No Benchmarks",
        benchmarks: null,
      }),
      missingFields: ["intelligence"],
      category: "intelligence",
    },
    {
      label: "non-numeric intelligence",
      model: rawModel({
        id: "vendor/text-intelligence",
        name: "Text Intelligence",
        benchmarks: { artificial_analysis: { intelligence_index: "80" } },
      }),
      missingFields: ["intelligence"],
      category: "intelligence",
    },
    {
      label: "non-finite intelligence",
      model: rawModel({
        id: "vendor/nan-intelligence",
        name: "NaN Intelligence",
        benchmarks: { artificial_analysis: { intelligence_index: Number.NaN } },
      }),
      missingFields: ["intelligence"],
      category: "intelligence",
    },
    {
      label: "missing prompt price",
      model: rawModel({
        id: "vendor/no-prompt",
        name: "No Prompt Price",
        pricing: { completion: PRICES_PER_TOKEN.two },
      }),
      missingFields: ["promptPrice"],
      category: "pricing",
    },
    {
      label: "negative completion price",
      model: rawModel({
        id: "vendor/negative-completion",
        name: "Negative Completion",
        pricing: {
          prompt: PRICES_PER_TOKEN.one,
          completion: "-0.000002",
        },
      }),
      missingFields: ["completionPrice"],
      category: "pricing",
    },
    {
      label: "non-decimal prompt price",
      model: rawModel({
        id: "vendor/text-prompt",
        name: "Text Prompt Price",
        pricing: { prompt: "free", completion: PRICES_PER_TOKEN.two },
      }),
      missingFields: ["promptPrice"],
      category: "pricing",
    },
    {
      label: "empty prompt price",
      model: rawModel({
        id: "vendor/empty-prompt",
        name: "Empty Prompt Price",
        pricing: { prompt: "", completion: PRICES_PER_TOKEN.two },
      }),
      missingFields: ["promptPrice"],
      category: "pricing",
    },
    {
      label: "absent pricing object",
      model: rawModel({
        id: "vendor/no-pricing",
        name: "No Pricing",
        pricing: null,
      }),
      missingFields: ["promptPrice", "completionPrice"],
      category: "pricing",
    },
    {
      label: "missing intelligence and pricing",
      model: rawModel({
        id: "vendor/nothing-useful",
        name: "Nothing Useful",
        benchmarks: null,
        pricing: null,
      }),
      missingFields: ["intelligence", "promptPrice", "completionPrice"],
      category: "both",
    },
    {
      label: "unusable intelligence and completion price",
      model: rawModel({
        id: "vendor/q-and-completion",
        name: "Q and Completion",
        benchmarks: { artificial_analysis: { intelligence_index: null } },
        pricing: { prompt: PRICES_PER_TOKEN.one },
      }),
      missingFields: ["intelligence", "completionPrice"],
      category: "both",
    },
  ];

  it.each(cases)("classifies $label", ({ model, missingFields, category }) => {
    const snapshot = buildSnapshot([model], FIXTURE_FETCHED_AT);

    expect(snapshot.models).toEqual([]);
    expect(snapshot.counts).toEqual({
      total: 1,
      compared: 0,
      notCompared: 1,
      excluded: 0,
    });
    expect(snapshot.notCompared).toHaveLength(1);
    const entry = snapshot.notCompared[0];
    expect(entry.id).toBe(model.id);
    expect(entry.name).toBe(model.name);
    expect(entry.category).toBe(category);
    expectSameMissingFields(entry.missingFields, missingFields);
  });

  it("keeps zero intelligence and zero prices eligible", () => {
    const rawModels = [
      rawModel({
        id: "vendor/zero-q-zero-cost",
        name: "Zero Q Zero Cost",
        benchmarks: { artificial_analysis: { intelligence_index: 0 } },
        pricing: { prompt: "0", completion: "0" },
      }),
      rawModel({
        id: "vendor/zero-prompt",
        name: "Zero Prompt",
        benchmarks: {
          artificial_analysis: { intelligence_index: INTELLIGENCE.frontier },
        },
        pricing: { prompt: "0", completion: PRICES_PER_TOKEN.two },
      }),
      rawModel({
        id: "vendor/zero-completion",
        name: "Zero Completion",
        benchmarks: {
          artificial_analysis: { intelligence_index: INTELLIGENCE.good },
        },
        pricing: { prompt: PRICES_PER_TOKEN.three, completion: "0" },
      }),
    ];

    const snapshot = buildSnapshot(rawModels, FIXTURE_FETCHED_AT);

    expect(snapshot.notCompared).toEqual([]);
    expect(snapshot.counts).toEqual({
      total: 3,
      compared: 3,
      notCompared: 0,
      excluded: 0,
    });
    const byId = new Map(
      snapshot.models.map((model) => [model.id, model] as const),
    );
    expect(snapshot.models).toHaveLength(3);
    expect(byId.get("vendor/zero-q-zero-cost")).toEqual({
      id: "vendor/zero-q-zero-cost",
      name: "Zero Q Zero Cost",
      intelligence: 0,
      promptPrice: "0",
      completionPrice: "0",
    });
    expect(byId.get("vendor/zero-prompt")).toEqual({
      id: "vendor/zero-prompt",
      name: "Zero Prompt",
      intelligence: INTELLIGENCE.frontier,
      promptPrice: "0",
      completionPrice: PRICES_PER_TOKEN.two,
    });
    expect(byId.get("vendor/zero-completion")).toEqual({
      id: "vendor/zero-completion",
      name: "Zero Completion",
      intelligence: INTELLIGENCE.good,
      promptPrice: PRICES_PER_TOKEN.three,
      completionPrice: "0",
    });
  });

  it("reconciles counts with every raw entry classified once", () => {
    const rawModels = [
      rawModel({ id: "vendor/compared-a", name: "Compared A" }),
      rawModel({ id: "vendor/compared-b", name: "Compared B" }),
      rawModel({ id: "vendor/no-q", name: "No Q", benchmarks: null }),
      rawModel({
        id: "vendor/no-price",
        name: "No Price",
        pricing: { prompt: PRICES_PER_TOKEN.one },
      }),
      rawModel({
        id: "vendor/no-anything",
        name: "No Anything",
        benchmarks: null,
        pricing: null,
      }),
      rawModel({ id: "vendor/a:tee", name: "Tee" }),
      rawModel({ id: "~vendor/b", name: "Tilde" }),
      rawModel({
        id: "vendor/c",
        name: "Aliased",
        alias_target: "vendor/compared-a",
      }),
    ];

    const snapshot = buildSnapshot(rawModels, FIXTURE_FETCHED_AT);

    expect(snapshot.fetchedAt).toBe(FIXTURE_FETCHED_AT);
    expect(snapshot.counts.total).toBe(rawModels.length);
    expect(snapshot.counts.compared).toBe(snapshot.models.length);
    expect(snapshot.counts.notCompared).toBe(snapshot.notCompared.length);
    expect(snapshot.counts.total).toBe(
      snapshot.counts.compared +
        snapshot.counts.notCompared +
        snapshot.counts.excluded,
    );
    expect(snapshot.counts).toEqual({
      total: rawModels.length,
      compared: 2,
      notCompared: 3,
      excluded: 3,
    });
  });
});

describe("weighted cost", () => {
  const pricedModel = comparableModel({
    intelligence: INTELLIGENCE.frontier,
    promptPrice: PRICES_PER_TOKEN.three,
    completionPrice: PRICES_PER_TOKEN.fifteen,
  });

  it.each([
    { label: "default 75:25", ratio: DEFAULT_RATIO, expected: "6" },
    { label: "80:20", ratio: RATIOS.eightyTwenty, expected: "5.4" },
    { label: "50:50", ratio: RATIOS.balanced, expected: "9" },
    { label: "100:0", ratio: RATIOS.inputOnly, expected: "3" },
    { label: "0:100", ratio: RATIOS.outputOnly, expected: "15" },
  ])("computes exact decimal cost for $label", ({ ratio, expected }) => {
    expectExactDecimal(weightedCostPerMillion(pricedModel, ratio), expected);
  });

  it("handles decimal prices exactly for equal costs", () => {
    const first = comparableModel({
      id: "vendor/first",
      name: "First",
      promptPrice: PRICES_PER_TOKEN.tenth,
      completionPrice: PRICES_PER_TOKEN.twoTenths,
    });
    const second = comparableModel({
      id: "vendor/second",
      name: "Second",
      promptPrice: PRICES_PER_TOKEN.threeTenths,
      completionPrice: PRICES_PER_TOKEN.zero,
    });

    expectExactDecimal(
      weightedCostPerMillion(first, RATIOS.balanced),
      "0.15",
    );
    expectExactDecimal(
      weightedCostPerMillion(second, RATIOS.balanced),
      "0.15",
    );
    expect(
      normalizeDecimal(weightedCostPerMillion(first, RATIOS.balanced)),
    ).toBe(normalizeDecimal(weightedCostPerMillion(second, RATIOS.balanced)));
  });
});

describe("dominance", () => {
  it("detects strict dominance with at least one strict inequality", () => {
    expect(dominates(position(80, "2"), position(70, "2"))).toBe(true);
    expect(dominates(position(70, "1"), position(70, "2"))).toBe(true);
    expect(dominates(position(80, "1"), position(70, "2"))).toBe(true);
  });

  it("does not treat equivalents as dominating each other", () => {
    expect(dominates(position(70, "2"), position(70, "2"))).toBe(false);
    expect(dominates(position(70, "2"), position(70, "2.0"))).toBe(false);
    expect(dominates(position(70, "0.15"), position(70, "0.150"))).toBe(false);
  });

  it("requires both quality and cost to be at least as good", () => {
    expect(dominates(position(60, "3"), position(70, "2"))).toBe(false);
    expect(dominates(position(80, "3"), position(70, "2"))).toBe(false);
    expect(dominates(position(60, "1"), position(70, "2"))).toBe(false);
    expect(dominates(position(70, "2"), position(70, "1"))).toBe(false);
    expect(dominates(position(70, "2"), position(80, "2"))).toBe(false);
  });
});

describe("frontier and coordinate grouping", () => {
  it("returns every nondominated coordinate sorted by increasing cost and intelligence", () => {
    const models = [
      modelAtInputCost({
        id: "vendor/dominated-expensive",
        name: "Dominated Expensive",
        intelligence: 25,
        cost: "ten",
      }),
      modelAtInputCost({
        id: "vendor/frontier-mid",
        name: "Frontier Mid",
        intelligence: 20,
        cost: "two",
      }),
      modelAtInputCost({
        id: "vendor/dominated-close",
        name: "Dominated Close",
        intelligence: 15,
        cost: "five",
      }),
      modelAtInputCost({
        id: "vendor/frontier-low",
        name: "Frontier Low",
        intelligence: 10,
        cost: "one",
      }),
      modelAtInputCost({
        id: "vendor/frontier-high",
        name: "Frontier High",
        intelligence: 30,
        cost: "three",
      }),
    ];

    const points = buildComparison(models, RATIOS.inputOnly);
    const frontier = points.filter((point) => point.isFrontier);

    expect(points).toHaveLength(models.length);
    expect(frontier.map((point) => point.intelligence)).toEqual([10, 20, 30]);
    frontier.forEach((point, index) => {
      if (index > 0) {
        expect(Number(point.cost)).toBeGreaterThan(
          Number(frontier[index - 1].cost),
        );
        expect(point.intelligence).toBeGreaterThan(
          frontier[index - 1].intelligence,
        );
      }
    });

    const frontierNames = frontier.flatMap((point) =>
      point.models.map((model) => model.name),
    );
    expect(frontierNames).toEqual([
      "Frontier Low",
      "Frontier Mid",
      "Frontier High",
    ]);

    const dominatedNames = points
      .filter((point) => !point.isFrontier)
      .flatMap((point) => point.models.map((model) => model.name));
    expect(dominatedNames.sort()).toEqual(
      ["Dominated Close", "Dominated Expensive"].sort(),
    );
  });

  it("equal quality with lower cost dominates the more expensive model", () => {
    const models = [
      modelAtInputCost({
        id: "vendor/equal-q-expensive",
        name: "Equal Q Expensive",
        intelligence: INTELLIGENCE.average,
        cost: "two",
      }),
      modelAtInputCost({
        id: "vendor/equal-q-cheap",
        name: "Equal Q Cheap",
        intelligence: INTELLIGENCE.average,
        cost: "one",
      }),
    ];

    const points = buildComparison(models, RATIOS.inputOnly);
    const frontier = points.filter((point) => point.isFrontier);

    expect(frontier).toHaveLength(1);
    expect(frontier[0].models.map((model) => model.name)).toEqual([
      "Equal Q Cheap",
    ]);
    const expensive = points.find((point) =>
      point.models.some((model) => model.name === "Equal Q Expensive"),
    );
    expect(expensive?.isFrontier).toBe(false);
  });

  it("equal cost with higher quality dominates the lower-quality model", () => {
    const models = [
      modelAtInputCost({
        id: "vendor/equal-c-low",
        name: "Equal C Low",
        intelligence: INTELLIGENCE.good,
        cost: "two",
      }),
      modelAtInputCost({
        id: "vendor/equal-c-high",
        name: "Equal C High",
        intelligence: INTELLIGENCE.frontier,
        cost: "two",
      }),
    ];

    const points = buildComparison(models, RATIOS.inputOnly);
    const frontier = points.filter((point) => point.isFrontier);

    expect(frontier).toHaveLength(1);
    expect(frontier[0].models.map((model) => model.name)).toEqual([
      "Equal C High",
    ]);
    const low = points.find((point) =>
      point.models.some((model) => model.name === "Equal C Low"),
    );
    expect(low?.isFrontier).toBe(false);
  });

  it("groups identical coordinates and keeps equivalents mutually nondominated", () => {
    const models = [
      modelAtInputCost({
        id: "vendor/equivalent-a",
        name: "Equivalent A",
        intelligence: INTELLIGENCE.good,
        cost: "two",
      }),
      modelAtInputCost({
        id: "vendor/equivalent-b",
        name: "Equivalent B",
        intelligence: INTELLIGENCE.good,
        cost: "two",
      }),
    ];

    const points = buildComparison(models, RATIOS.inputOnly);

    expect(points).toHaveLength(1);
    expect(points[0].intelligence).toBe(INTELLIGENCE.good);
    expectExactDecimal(points[0].cost, "2");
    expect(points[0].isFrontier).toBe(true);
    expect(points[0].models.map((model) => model.name).sort()).toEqual([
      "Equivalent A",
      "Equivalent B",
    ]);
    expect(
      points[0].models.every(
        (model) => model.intelligence === INTELLIGENCE.good,
      ),
    ).toBe(true);
  });

  it("keeps grouped equivalents off the frontier when a better coordinate dominates them", () => {
    const models = [
      modelAtInputCost({
        id: "vendor/equivalent-a",
        name: "Equivalent A",
        intelligence: INTELLIGENCE.good,
        cost: "two",
      }),
      modelAtInputCost({
        id: "vendor/equivalent-b",
        name: "Equivalent B",
        intelligence: INTELLIGENCE.good,
        cost: "two",
      }),
      modelAtInputCost({
        id: "vendor/dominator",
        name: "Dominator",
        intelligence: INTELLIGENCE.frontier,
        cost: "one",
      }),
    ];

    const points = buildComparison(models, RATIOS.inputOnly);

    expect(points).toHaveLength(2);
    const equivalentPoint = points.find((point) =>
      point.models.some((model) => model.name === "Equivalent A"),
    );
    expect(equivalentPoint?.isFrontier).toBe(false);
    expect(equivalentPoint?.models.map((model) => model.name).sort()).toEqual([
      "Equivalent A",
      "Equivalent B",
    ]);

    const frontier = points.filter((point) => point.isFrontier);
    expect(frontier).toHaveLength(1);
    expect(frontier[0].models.map((model) => model.name)).toEqual([
      "Dominator",
    ]);
  });

  it("groups mathematically equal costs despite different decimal price combinations", () => {
    const models = [
      comparableModel({
        id: "vendor/decimal-a",
        name: "Decimal A",
        intelligence: INTELLIGENCE.good,
        promptPrice: PRICES_PER_TOKEN.tenth,
        completionPrice: PRICES_PER_TOKEN.twoTenths,
      }),
      comparableModel({
        id: "vendor/decimal-b",
        name: "Decimal B",
        intelligence: INTELLIGENCE.good,
        promptPrice: PRICES_PER_TOKEN.threeTenths,
        completionPrice: PRICES_PER_TOKEN.zero,
      }),
      comparableModel({
        id: "vendor/different-q",
        name: "Different Q",
        intelligence: INTELLIGENCE.high,
        promptPrice: PRICES_PER_TOKEN.tenth,
        completionPrice: PRICES_PER_TOKEN.twoTenths,
      }),
    ];

    const points = buildComparison(models, RATIOS.balanced);

    expect(points).toHaveLength(2);
    const equivalentPoint = points.find((point) =>
      point.models.some((model) => model.name === "Decimal A"),
    );
    expect(equivalentPoint?.models.map((model) => model.name).sort()).toEqual([
      "Decimal A",
      "Decimal B",
    ]);
    expectExactDecimal(equivalentPoint?.cost ?? "", "0.15");
    expect(equivalentPoint?.isFrontier).toBe(false);

    const higherQualityPoint = points.find((point) =>
      point.models.some((model) => model.name === "Different Q"),
    );
    expect(higherQualityPoint?.isFrontier).toBe(true);
    expectExactDecimal(higherQualityPoint?.cost ?? "", "0.15");
  });
});
