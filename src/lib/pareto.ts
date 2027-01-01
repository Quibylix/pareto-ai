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

export function isOutOfScope(model: RawModel): boolean {
  throw new Error("Not implemented");
}

export function buildSnapshot(
  rawModels: RawModel[],
  fetchedAt: string,
): ModelSnapshot {
  throw new Error("Not implemented");
}

export function weightedCostPerMillion(
  model: ComparableModel,
  ratio: InputOutputRatio,
): string {
  throw new Error("Not implemented");
}

export function dominates(
  a: { intelligence: number; cost: string },
  b: { intelligence: number; cost: string },
): boolean {
  throw new Error("Not implemented");
}

export function buildComparison(
  models: ComparableModel[],
  ratio: InputOutputRatio,
): ComparisonPoint[] {
  throw new Error("Not implemented");
}
