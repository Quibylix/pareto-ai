import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchModelsSnapshot } from "@/server/models";
import {
  FIXTURE_FETCHED_AT,
  INTELLIGENCE,
  OPENROUTER_MODELS_URL,
  PRICES_PER_TOKEN,
  jsonResponse,
  rawModel,
} from "@/test/fixtures";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  if (input instanceof Request) return input.url;
  return String(input);
}

describe("fetchModelsSnapshot", () => {
  it("fetches and normalizes the OpenRouter payload with a fetch timestamp", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(FIXTURE_FETCHED_AT));

    const payload = {
      data: [
        rawModel({
          id: "vendor/alpha",
          name: "Alpha Model",
          benchmarks: {
            artificial_analysis: {
              intelligence_index: INTELLIGENCE.frontier,
            },
          },
          pricing: {
            prompt: PRICES_PER_TOKEN.three,
            completion: PRICES_PER_TOKEN.fifteen,
          },
        }),
        rawModel({
          id: "vendor/no-intelligence",
          name: "No Intelligence",
          benchmarks: null,
          pricing: {
            prompt: PRICES_PER_TOKEN.one,
            completion: PRICES_PER_TOKEN.two,
          },
        }),
        rawModel({
          id: "vendor/free-variant:free",
          name: "Free Variant",
        }),
      ],
    };
    const fetchMock = vi.fn<
      (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
    >(async () => jsonResponse(payload));
    vi.stubGlobal("fetch", fetchMock);

    const snapshot = await fetchModelsSnapshot();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requestUrl(fetchMock.mock.calls[0][0])).toBe(
      OPENROUTER_MODELS_URL,
    );
    expect(snapshot.fetchedAt).toBe(FIXTURE_FETCHED_AT);
    expect(snapshot.models).toEqual([
      {
        id: "vendor/alpha",
        name: "Alpha Model",
        intelligence: INTELLIGENCE.frontier,
        promptPrice: PRICES_PER_TOKEN.three,
        completionPrice: PRICES_PER_TOKEN.fifteen,
      },
    ]);
    expect(snapshot.notCompared).toHaveLength(1);
    expect(snapshot.notCompared[0]).toMatchObject({
      id: "vendor/no-intelligence",
      name: "No Intelligence",
      category: "intelligence",
    });
    expect(snapshot.counts).toEqual({
      total: 3,
      compared: 1,
      notCompared: 1,
      excluded: 1,
    });
  });

  it("classifies entries with missing fields instead of failing the whole load", async () => {
    const payload = {
      data: [
        rawModel({
          id: "vendor/blank",
          name: "Blank Entry",
          benchmarks: undefined,
          pricing: undefined,
        }),
        rawModel({
          id: "vendor/no-prices",
          name: "No Prices",
          benchmarks: {
            artificial_analysis: { intelligence_index: INTELLIGENCE.average },
          },
          pricing: undefined,
        }),
        rawModel({
          id: "vendor/complete",
          name: "Complete Entry",
          benchmarks: {
            artificial_analysis: { intelligence_index: INTELLIGENCE.high },
          },
          pricing: {
            prompt: PRICES_PER_TOKEN.one,
            completion: PRICES_PER_TOKEN.two,
          },
        }),
      ],
    };
    const fetchMock = vi.fn(async () => jsonResponse(payload));
    vi.stubGlobal("fetch", fetchMock);

    const snapshot = await fetchModelsSnapshot();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(snapshot.models).toHaveLength(1);
    expect(snapshot.models[0].id).toBe("vendor/complete");
    expect(snapshot.notCompared).toHaveLength(2);
    expect(snapshot.notCompared.find((e) => e.id === "vendor/blank")).toMatchObject({
      name: "Blank Entry",
      category: "both",
    });
    expect(snapshot.notCompared.find((e) => e.id === "vendor/no-prices")).toMatchObject({
      name: "No Prices",
      category: "pricing",
    });
    expect(snapshot.counts).toEqual({
      total: 3,
      compared: 1,
      notCompared: 2,
      excluded: 0,
    });
    expect(Number.isNaN(Date.parse(snapshot.fetchedAt))).toBe(false);
  });

  it("fetches upstream without an in-process cache on each call", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: [] }));
    vi.stubGlobal("fetch", fetchMock);

    const first = await fetchModelsSnapshot();
    const second = await fetchModelsSnapshot();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(first.models).toEqual([]);
    expect(second.models).toEqual([]);
  });

  it.each([
    { label: "500", status: 500 },
    { label: "429", status: 429 },
    { label: "503", status: 503 },
  ])("fails clearly on a non-OK response ($label)", async ({ status }) => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ error: "upstream failure" }, status),
    );
    vi.stubGlobal("fetch", fetchMock);

    const error = await fetchModelsSnapshot().then(
      () => null,
      (caught: unknown) => caught,
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toMatch(/not implemented/i);
    expect((error as Error).message).toMatch(
      new RegExp(`${status}|status|failed|error|openrouter|response`, "i"),
    );
  });

  it("fails clearly on malformed JSON", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response("{not valid json", {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const error = await fetchModelsSnapshot().then(
      () => null,
      (caught: unknown) => caught,
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message.trim().length).toBeGreaterThan(0);
    expect((error as Error).message).not.toMatch(/not implemented/i);
  });

  it.each([
    { label: "missing data property", body: {} },
    { label: "data is not an array", body: { data: "not-an-array" } },
    { label: "null payload", body: null },
    { label: "array payload", body: [] },
    { label: "null data", body: { data: null } },
  ])("fails clearly on malformed top-level payload: $label", async ({
    body,
  }) => {
    const fetchMock = vi.fn(async () => jsonResponse(body));
    vi.stubGlobal("fetch", fetchMock);

    const error = await fetchModelsSnapshot().then(
      () => null,
      (caught: unknown) => caught,
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message.trim().length).toBeGreaterThan(0);
    expect((error as Error).message).not.toMatch(/not implemented/i);
  });

  it.each([
    { label: "null entry", entry: null },
    { label: "string entry", entry: "not-an-object" },
    { label: "number entry", entry: 42 },
    { label: "array entry", entry: [] },
    { label: "object missing id", entry: { name: "No Id Entry" } },
    { label: "empty string id", entry: { id: "", name: "Empty Id Entry" } },
    { label: "null id", entry: { id: null, name: "Null Id Entry" } },
    { label: "non-string id", entry: { id: 123, name: "Numeric Id Entry" } },
  ])(
    "fails clearly on a malformed entry: $label",
    async ({ entry }) => {
      const payload = {
        data: [
          rawModel({ id: "vendor/valid", name: "Valid Model" }),
          entry,
        ],
      };
      const fetchMock = vi.fn(async () => jsonResponse(payload));
      vi.stubGlobal("fetch", fetchMock);

      const error = await fetchModelsSnapshot().then(
        () => null,
        (caught: unknown) => caught,
      );

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message.trim().length).toBeGreaterThan(0);
      expect((error as Error).message).not.toMatch(/not implemented/i);
    },
  );

  it("fails clearly on an upstream network error", async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError("network unavailable");
    });
    vi.stubGlobal("fetch", fetchMock);

    const error = await fetchModelsSnapshot().then(
      () => null,
      (caught: unknown) => caught,
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message.trim().length).toBeGreaterThan(0);
    expect((error as Error).message).not.toMatch(/not implemented/i);
  });
});
