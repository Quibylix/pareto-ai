import { cacheLife } from "next/cache";
import type { ModelSnapshot, RawModel } from "@/lib/pareto";
import { buildSnapshot } from "@/lib/pareto";

const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";
const UPSTREAM_TIMEOUT_MS = 10_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

function isAbortOrTimeoutError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("name" in error)) {
    return false;
  }

  const name = (error as { name?: unknown }).name;
  return name === "AbortError" || name === "TimeoutError";
}

function createNetworkError(error: unknown): Error {
  return new Error(
    `Failed to fetch OpenRouter models: network request failed or timed out (${describeError(error)}).`,
    { cause: error },
  );
}

export async function fetchModelsSnapshot(): Promise<ModelSnapshot> {
  let response: Response;

  try {
    response = await fetch(OPENROUTER_MODELS_URL, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (error) {
    throw createNetworkError(error);
  }

  if (!response.ok) {
    const statusText = (response.statusText ?? "").trim();
    const statusSuffix = statusText ? ` ${statusText}` : "";
    throw new Error(
      `Failed to fetch OpenRouter models: upstream responded with HTTP ${response.status}${statusSuffix}.`,
    );
  }

  let payload: unknown;

  try {
    payload = await response.json();
  } catch (error) {
    if (isAbortOrTimeoutError(error)) {
      throw createNetworkError(error);
    }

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
    const entry = payload.data[index];

    if (!isRecord(entry)) {
      throw new Error(
        `Failed to load OpenRouter models: malformed payload; entry at index ${index} is not an object.`,
      );
    }

    if (typeof entry.id !== "string" || entry.id.length === 0) {
      throw new Error(
        `Failed to load OpenRouter models: malformed payload; entry at index ${index} is missing a valid id.`,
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
