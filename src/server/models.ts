import { cacheLife } from "next/cache";
import type { ModelSnapshot, RawModel } from "@/lib/pareto";
import { buildSnapshot } from "@/lib/pareto";

const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

export async function fetchModelsSnapshot(): Promise<ModelSnapshot> {
  let response: Response;

  try {
    response = await fetch(OPENROUTER_MODELS_URL, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
  } catch (error) {
    throw new Error(
      `Failed to fetch OpenRouter models: network request failed (${describeError(error)}).`,
      { cause: error },
    );
  }

  if (!response.ok) {
    const statusText = response.statusText ? ` ${response.statusText}` : "";
    throw new Error(
      `Failed to fetch OpenRouter models: upstream responded with HTTP ${response.status}${statusText}.`,
    );
  }

  let payload: unknown;

  try {
    payload = await response.json();
  } catch (error) {
    throw new Error(
      `Failed to load OpenRouter models: response body was not valid JSON (${describeError(error)}).`,
      { cause: error },
    );
  }

  if (!isRecord(payload) || !Array.isArray(payload.data)) {
    throw new Error(
      'Failed to load OpenRouter models: malformed payload; expected a JSON object with a "data" array.',
    );
  }

  for (let index = 0; index < payload.data.length; index += 1) {
    if (!isRecord(payload.data[index])) {
      throw new Error(
        `Failed to load OpenRouter models: malformed payload; entry at index ${index} is not an object.`,
      );
    }
  }

  const fetchedAt = new Date().toISOString();

  return buildSnapshot(payload.data as RawModel[], fetchedAt);
}

export async function getModelsSnapshot(): Promise<ModelSnapshot> {
  "use cache";
  cacheLife({
    stale: 300,
    revalidate: 3600,
    expire: 86400,
  });

  return fetchModelsSnapshot();
}
