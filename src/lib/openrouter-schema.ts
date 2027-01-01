import { z } from "zod";

const ALIAS_TARGET_MARKER = "__alias_target__";

const finiteNumberSchema = z.number().refine(Number.isFinite);

const intelligenceIndexSchema = finiteNumberSchema.optional().catch(undefined);

const artificialAnalysisSchema = z
  .object({
    intelligence_index: intelligenceIndexSchema,
  })
  .optional()
  .catch(undefined);

const benchmarksSchema = z
  .object({
    artificial_analysis: artificialAnalysisSchema,
  })
  .optional()
  .catch(undefined);

const priceSchema = z.string().optional().catch(undefined);

const pricingSchema = z
  .object({
    prompt: priceSchema,
    completion: priceSchema,
  })
  .optional()
  .catch(undefined);

const aliasTargetSchema = z.unknown().transform((value) => {
  if (value === null || value === undefined) {
    return undefined;
  }

  return ALIAS_TARGET_MARKER;
});

const openRouterModelSchema = z.object({
  id: z.string().min(1),
  name: z.string().optional().catch(undefined),
  alias_target: aliasTargetSchema.optional(),
  benchmarks: benchmarksSchema,
  pricing: pricingSchema,
});

export const openRouterModelsResponseSchema = z.object({
  data: z.array(openRouterModelSchema),
});

export type OpenRouterModel = z.infer<typeof openRouterModelSchema>;
export type OpenRouterModelsResponse = z.infer<
  typeof openRouterModelsResponseSchema
>;
