import Decimal from "decimal.js";

export type InputOutputRatio = {
  input: number;
  output: number;
};

export const DEFAULT_RATIO: InputOutputRatio = { input: 75, output: 25 };

export type RawModel = {
  id: string;
  name?: string;
  alias_target?: string | null;
  benchmarks?: {
    artificial_analysis?: {
      intelligence_index?: unknown;
    } | null;
  } | null;
  pricing?: {
    prompt?: unknown;
    completion?: unknown;
  } | null;
};

export type ComparableModel = {
  id: string;
  name: string;
  intelligence: number;
  promptPrice: string;
  completionPrice: string;
};

export type MissingField = "intelligence" | "promptPrice" | "completionPrice";

export type MissingDataCategory = "intelligence" | "pricing" | "both";

export type NotComparedEntry = {
  id: string;
  name: string;
  missingFields: MissingField[];
  category: MissingDataCategory;
};

export type SnapshotCounts = {
  total: number;
  compared: number;
  notCompared: number;
  excluded: number;
};

export type ModelSnapshot = {
  fetchedAt: string;
  models: ComparableModel[];
  notCompared: NotComparedEntry[];
  counts: SnapshotCounts;
};

export type ComparisonPoint = {
  intelligence: number;
  cost: string;
  models: ComparableModel[];
  isFrontier: boolean;
};

const ExactDecimal = Decimal.clone({ precision: 100 });

const OUT_OF_SCOPE_SUFFIXES = [":batch", ":tee", ":free"] as const;
const DECIMAL_PATTERN =
  /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function getModelId(model: RawModel | null | undefined): string {
  return typeof model?.id === "string" ? model.id : "";
}

function getModelName(model: RawModel | null | undefined): string {
  if (typeof model?.name === "string" && model.name.length > 0) {
    return model.name;
  }
  return getModelId(model);
}

function usablePrice(value: unknown): string | null {
  if (typeof value !== "string" || !DECIMAL_PATTERN.test(value)) {
    return null;
  }
  try {
    const parsed = new ExactDecimal(value);
    if (!parsed.isFinite() || parsed.lt(0)) {
      return null;
    }
  } catch {
    return null;
  }
  return value;
}

function usableIntelligence(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function computeCost(model: ComparableModel, ratio: InputOutputRatio): Decimal {
  const promptPerMillion = new ExactDecimal(model.promptPrice).times(1_000_000);
  const completionPerMillion = new ExactDecimal(model.completionPrice).times(
    1_000_000,
  );
  return promptPerMillion
    .times(new ExactDecimal(ratio.input))
    .plus(completionPerMillion.times(new ExactDecimal(ratio.output)))
    .div(100);
}

function formatCost(value: Decimal): string {
  return value.isZero() ? "0" : value.toFixed();
}

export function isOutOfScope(model: RawModel): boolean {
  if (model == null) {
    return false;
  }
  if (model.alias_target !== null && model.alias_target !== undefined) {
    return true;
  }
  const id = model.id;
  if (typeof id !== "string") {
    return false;
  }
  return (
    id.startsWith("~") ||
    OUT_OF_SCOPE_SUFFIXES.some((suffix) => id.endsWith(suffix))
  );
}

export function buildSnapshot(
  rawModels: RawModel[],
  fetchedAt: string,
): ModelSnapshot {
  const models: ComparableModel[] = [];
  const notCompared: NotComparedEntry[] = [];
  let excluded = 0;

  for (const model of rawModels) {
    if (isOutOfScope(model)) {
      excluded += 1;
      continue;
    }

    const intelligence = usableIntelligence(
      model?.benchmarks?.artificial_analysis?.intelligence_index,
    );
    const promptPrice = usablePrice(model?.pricing?.prompt);
    const completionPrice = usablePrice(model?.pricing?.completion);

    if (
      intelligence !== null &&
      promptPrice !== null &&
      completionPrice !== null
    ) {
      models.push({
        id: getModelId(model),
        name: getModelName(model),
        intelligence,
        promptPrice,
        completionPrice,
      });
      continue;
    }

    const missingFields: MissingField[] = [];
    if (intelligence === null) missingFields.push("intelligence");
    if (promptPrice === null) missingFields.push("promptPrice");
    if (completionPrice === null) missingFields.push("completionPrice");

    const missingIntelligence = intelligence === null;
    const missingPricing = promptPrice === null || completionPrice === null;
    let category: MissingDataCategory;
    if (missingIntelligence && missingPricing) {
      category = "both";
    } else if (missingIntelligence) {
      category = "intelligence";
    } else {
      category = "pricing";
    }

    notCompared.push({
      id: getModelId(model),
      name: getModelName(model),
      missingFields,
      category,
    });
  }

  return {
    fetchedAt,
    models,
    notCompared,
    counts: {
      total: rawModels.length,
      compared: models.length,
      notCompared: notCompared.length,
      excluded,
    },
  };
}

export function weightedCostPerMillion(
  model: ComparableModel,
  ratio: InputOutputRatio,
): string {
  return formatCost(computeCost(model, ratio));
}

export function dominates(
  a: { intelligence: number; cost: string },
  b: { intelligence: number; cost: string },
): boolean {
  const costA = new ExactDecimal(a.cost);
  const costB = new ExactDecimal(b.cost);
  if (a.intelligence < b.intelligence || costA.gt(costB)) {
    return false;
  }
  return a.intelligence > b.intelligence || costA.lt(costB);
}

type ComparisonGroup = {
  intelligence: number;
  cost: string;
  costDecimal: Decimal;
  models: ComparableModel[];
};

export function buildComparison(
  models: ComparableModel[],
  ratio: InputOutputRatio,
): ComparisonPoint[] {
  const groupsByIntelligence = new Map<
    number,
    Map<string, ComparisonGroup>
  >();

  for (const model of models) {
    const costDecimal = computeCost(model, ratio);
    const cost = formatCost(costDecimal);
    let groupsByCost = groupsByIntelligence.get(model.intelligence);
    if (!groupsByCost) {
      groupsByCost = new Map();
      groupsByIntelligence.set(model.intelligence, groupsByCost);
    }
    let group = groupsByCost.get(cost);
    if (!group) {
      group = {
        intelligence: model.intelligence,
        cost,
        costDecimal,
        models: [],
      };
      groupsByCost.set(cost, group);
    }
    group.models.push(model);
  }

  const groups: ComparisonGroup[] = [];
  for (const groupsByCost of groupsByIntelligence.values()) {
    for (const group of groupsByCost.values()) {
      groups.push(group);
    }
  }

  const frontier = new Set<ComparisonGroup>();
  const byCostThenIntelligenceDesc = [...groups].sort((a, b) => {
    const costOrder = a.costDecimal.comparedTo(b.costDecimal);
    if (costOrder !== 0) return costOrder;
    return b.intelligence - a.intelligence;
  });
  let bestIntelligence = -Infinity;
  for (const group of byCostThenIntelligenceDesc) {
    if (group.intelligence > bestIntelligence) {
      frontier.add(group);
      bestIntelligence = group.intelligence;
    }
  }

  return groups
    .sort((a, b) => {
      const costOrder = a.costDecimal.comparedTo(b.costDecimal);
      if (costOrder !== 0) return costOrder;
      return a.intelligence - b.intelligence;
    })
    .map((group) => ({
      intelligence: group.intelligence,
      cost: group.cost,
      models: group.models,
      isFrontier: frontier.has(group),
    }));
}
