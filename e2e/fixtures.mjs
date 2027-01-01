export const E2E_OPENROUTER_URL =
  "https://openrouter.ai/api/v1/models";

export const E2E_MODELS = {
  frontier: {
    id: "e2e/frontier-model",
    name: "E2E Frontier Model",
    intelligence: 81,
    promptPrice: "0.000003",
    completionPrice: "0.000015",
  },
  dominated: {
    id: "e2e/dominated-model",
    name: "E2E Dominated Model",
    intelligence: 32,
    promptPrice: "0.000012",
    completionPrice: "0.000040",
  },
  missing: {
    id: "e2e/missing-data-model",
    name: "E2E Missing Data Model",
    promptPrice: "0.000001",
    completionPrice: "0.000002",
  },
  excluded: {
    id: "e2e/excluded-free-model:free",
    name: "E2E Excluded Free Model",
    intelligence: 70,
    promptPrice: "0.000001",
    completionPrice: "0.000001",
  },
};

export const E2E_MODEL_NAMES = {
  frontier: E2E_MODELS.frontier.name,
  dominated: E2E_MODELS.dominated.name,
  missing: E2E_MODELS.missing.name,
  excluded: E2E_MODELS.excluded.name,
};

export function buildOpenRouterEntry(spec) {
  const benchmarks =
    spec.intelligence === undefined
      ? {}
      : {
          artificial_analysis: {
            intelligence_index: spec.intelligence,
          },
        };
  return {
    id: spec.id,
    name: spec.name,
    benchmarks,
    pricing: {
      prompt: spec.promptPrice,
      completion: spec.completionPrice,
    },
  };
}

export function buildOpenRouterPayload() {
  return {
    data: [
      buildOpenRouterEntry(E2E_MODELS.frontier),
      buildOpenRouterEntry(E2E_MODELS.dominated),
      buildOpenRouterEntry(E2E_MODELS.missing),
      buildOpenRouterEntry(E2E_MODELS.excluded),
    ],
  };
}
