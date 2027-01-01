import type {
  ComparableModel,
  InputOutputRatio,
  MissingDataCategory,
  MissingField,
  ModelSnapshot,
  NotComparedEntry,
  RawModel,
} from "@/lib/pareto";

export const OPENROUTER_MODELS_URL =
  "https://openrouter.ai/api/v1/models";

export const FIXTURE_FETCHED_AT = "2026-01-15T12:00:00.000Z";

export const RATIOS = {
  default: { input: 75, output: 25 },
  inputOnly: { input: 100, output: 0 },
  outputOnly: { input: 0, output: 100 },
  balanced: { input: 50, output: 50 },
  eightyTwenty: { input: 80, output: 20 },
} as const satisfies Record<string, InputOutputRatio>;

export const PRICES_PER_TOKEN = {
  zero: "0",
  one: "0.000001",
  two: "0.000002",
  three: "0.000003",
  four: "0.000004",
  five: "0.000005",
  six: "0.000006",
  ten: "0.000010",
  twelve: "0.000012",
  fifteen: "0.000015",
  forty: "0.000040",
  hundred: "0.0001",
  tenth: "0.0000001",
  twoTenths: "0.0000002",
  threeTenths: "0.0000003",
} as const;

export const EXTREME_POSITIVE_PRICE_PER_TOKEN =
  "1" + "0".repeat(394);

export const INTELLIGENCE = {
  low: 30,
  belowAverage: 40,
  average: 50,
  aboveAverage: 55,
  good: 60,
  high: 70,
  frontier: 80,
} as const;

export function rawModel(overrides: Partial<RawModel> = {}): RawModel {
  return {
    id: "vendor/default-model",
    name: "Default Model",
    benchmarks: { artificial_analysis: { intelligence_index: 50 } },
    pricing: {
      prompt: PRICES_PER_TOKEN.one,
      completion: PRICES_PER_TOKEN.two,
    },
    ...overrides,
  };
}

export function comparableModel(
  overrides: Partial<ComparableModel> = {},
): ComparableModel {
  return {
    id: "vendor/default-model",
    name: "Default Model",
    intelligence: INTELLIGENCE.average,
    promptPrice: PRICES_PER_TOKEN.one,
    completionPrice: PRICES_PER_TOKEN.two,
    ...overrides,
  };
}

export function categoryForMissingFields(
  missingFields: MissingField[],
): MissingDataCategory {
  const missingIntelligence = missingFields.includes("intelligence");
  const missingPricing =
    missingFields.includes("promptPrice") ||
    missingFields.includes("completionPrice");
  if (missingIntelligence && missingPricing) return "both";
  if (missingIntelligence) return "intelligence";
  return "pricing";
}

export function notComparedEntry(
  overrides: Partial<NotComparedEntry> = {},
): NotComparedEntry {
  const missingFields = overrides.missingFields ?? ["intelligence"];
  return {
    id: "vendor/missing-model",
    name: "Missing Model",
    missingFields,
    category: categoryForMissingFields(missingFields),
    ...overrides,
  };
}

export function makeSnapshot(
  input: {
    models?: ComparableModel[];
    notCompared?: NotComparedEntry[];
    excluded?: number;
    fetchedAt?: string;
  } = {},
): ModelSnapshot {
  const models = input.models ?? [];
  const notCompared = input.notCompared ?? [];
  const excluded = input.excluded ?? 0;
  return {
    fetchedAt: input.fetchedAt ?? FIXTURE_FETCHED_AT,
    models,
    notCompared,
    counts: {
      total: models.length + notCompared.length + excluded,
      compared: models.length,
      notCompared: notCompared.length,
      excluded,
    },
  };
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}
