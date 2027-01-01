import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchModelsSnapshot } from "@/server/models";
import {
  INTELLIGENCE,
  PRICES_PER_TOKEN,
  jsonResponse,
  rawModel,
} from "@/test/fixtures";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function modelEntry(
  id: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return { ...rawModel({ id }), ...overrides };
}

function stubJsonFetch(body: unknown) {
  const fetchMock = vi.fn(async () => jsonResponse(body));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function stubRawJsonFetch(body: string) {
  const fetchMock = vi.fn(
    async () =>
      new Response(body, {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function captureRejection(): Promise<unknown> {
  return fetchModelsSnapshot().then(
    () => null,
    (caught: unknown) => caught,
  );
}

function expectMalformedLocation(error: unknown, location: string): void {
  expect(error).toBeInstanceOf(Error);
  const message = (error as Error).message;
  const expectedPrefix = `Failed to load OpenRouter models: malformed payload at ${location}.`;
  expect(message.slice(0, expectedPrefix.length)).toBe(expectedPrefix);
}

describe("fetchModelsSnapshot payload validation", () => {
  it("accepts an empty data array", async () => {
    const fetchMock = stubJsonFetch({ data: [] });

    const snapshot = await fetchModelsSnapshot();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(snapshot.models).toEqual([]);
    expect(snapshot.notCompared).toEqual([]);
    expect(snapshot.counts).toEqual({
      total: 0,
      compared: 0,
      notCompared: 0,
      excluded: 0,
    });
    expect(Number.isNaN(Date.parse(snapshot.fetchedAt))).toBe(false);
  });

  it("counts entries with only an id as not compared", async () => {
    const payload = {
      data: [
        modelEntry("vendor/id-only", {
          name: undefined,
          benchmarks: undefined,
          pricing: undefined,
        }),
      ],
    };
    const fetchMock = stubJsonFetch(payload);

    const snapshot = await fetchModelsSnapshot();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(snapshot.models).toEqual([]);
    expect(snapshot.notCompared).toEqual([
      {
        id: "vendor/id-only",
        name: "vendor/id-only",
        missingFields: ["intelligence", "promptPrice", "completionPrice"],
        category: "both",
      },
    ]);
    expect(snapshot.counts).toEqual({
      total: 1,
      compared: 0,
      notCompared: 1,
      excluded: 0,
    });
  });

  it("ignores unknown fields at the envelope, entry, benchmark, and pricing levels", async () => {
    const payload = {
      extraEnvelopeField: { anything: true },
      data: [
        modelEntry("vendor/extra-fields", {
          name: "Extra Fields",
          extraEntryField: { ignored: "entry" },
          benchmarks: {
            extraBenchmarksField: "ignored",
            artificial_analysis: {
              intelligence_index: INTELLIGENCE.frontier,
              extraAnalysisField: [1, 2, 3],
            },
          },
          pricing: {
            prompt: PRICES_PER_TOKEN.three,
            completion: PRICES_PER_TOKEN.fifteen,
            extraPricingField: { ignored: true },
          },
        }),
      ],
    };
    const fetchMock = stubJsonFetch(payload);

    const snapshot = await fetchModelsSnapshot();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(snapshot.models).toEqual([
      {
        id: "vendor/extra-fields",
        name: "Extra Fields",
        intelligence: INTELLIGENCE.frontier,
        promptPrice: PRICES_PER_TOKEN.three,
        completionPrice: PRICES_PER_TOKEN.fifteen,
      },
    ]);
    expect(snapshot.notCompared).toEqual([]);
    expect(snapshot.counts).toEqual({
      total: 1,
      compared: 1,
      notCompared: 0,
      excluded: 0,
    });
  });

  describe("malformed optional data is classified as absent", () => {
    it.each([
      { label: "missing benchmarks", benchmarks: undefined },
      { label: "null benchmarks", benchmarks: null },
      { label: "string benchmarks", benchmarks: "not-an-object" },
      { label: "number benchmarks", benchmarks: 42 },
      { label: "boolean benchmarks", benchmarks: false },
      { label: "array benchmarks", benchmarks: ["not-an-object"] },
      {
        label: "object without artificial_analysis",
        benchmarks: {},
      },
      {
        label: "null artificial_analysis",
        benchmarks: { artificial_analysis: null },
      },
      {
        label: "string artificial_analysis",
        benchmarks: { artificial_analysis: "not-an-object" },
      },
      {
        label: "array artificial_analysis",
        benchmarks: { artificial_analysis: [] },
      },
    ])(
      "treats $label as missing intelligence without failing the snapshot",
      async ({ benchmarks }) => {
        const payload = {
          data: [
            modelEntry("vendor/missing-intelligence", { benchmarks }),
          ],
        };
        const fetchMock = stubJsonFetch(payload);

        const snapshot = await fetchModelsSnapshot();

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(snapshot.models).toEqual([]);
        expect(snapshot.notCompared).toEqual([
          {
            id: "vendor/missing-intelligence",
            name: "Default Model",
            missingFields: ["intelligence"],
            category: "intelligence",
          },
        ]);
        expect(snapshot.counts).toEqual({
          total: 1,
          compared: 0,
          notCompared: 1,
          excluded: 0,
        });
      },
    );

    it.each([
      { label: "string", value: "80" },
      { label: "boolean", value: true },
      { label: "null", value: null },
      { label: "object", value: { score: 80 } },
      { label: "array", value: [80] },
      { label: "missing", value: undefined },
    ])(
      "treats wrong-typed intelligence_index ($label) as absent",
      async ({ value }) => {
        const payload = {
          data: [
            modelEntry("vendor/bad-intelligence", {
              benchmarks: {
                artificial_analysis: { intelligence_index: value },
              },
            }),
          ],
        };
        const fetchMock = stubJsonFetch(payload);

        const snapshot = await fetchModelsSnapshot();

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(snapshot.models).toEqual([]);
        expect(snapshot.notCompared).toEqual([
          {
            id: "vendor/bad-intelligence",
            name: "Default Model",
            missingFields: ["intelligence"],
            category: "intelligence",
          },
        ]);
      },
    );

    it.each([
      { label: "positive overflow", literal: "1e400" },
      { label: "negative overflow", literal: "-1e400" },
    ])(
      "treats non-finite intelligence_index ($label) as absent",
      async ({ literal }) => {
        const body = `{"data":[{"id":"vendor/non-finite-intelligence","name":"Non Finite","benchmarks":{"artificial_analysis":{"intelligence_index":${literal}}},"pricing":{"prompt":"${PRICES_PER_TOKEN.one}","completion":"${PRICES_PER_TOKEN.two}"}}]}`;
        const fetchMock = stubRawJsonFetch(body);

        const snapshot = await fetchModelsSnapshot();

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(snapshot.models).toEqual([]);
        expect(snapshot.notCompared).toEqual([
          {
            id: "vendor/non-finite-intelligence",
            name: "Non Finite",
            missingFields: ["intelligence"],
            category: "intelligence",
          },
        ]);
        expect(snapshot.counts).toEqual({
          total: 1,
          compared: 0,
          notCompared: 1,
          excluded: 0,
        });
      },
    );

    it.each([
      { label: "number", value: 123 },
      { label: "boolean", value: false },
      { label: "null", value: null },
      { label: "object", value: { label: "Name" } },
      { label: "array", value: ["Name"] },
      { label: "empty string", value: "" },
      { label: "missing", value: undefined },
    ])("falls back to id when name is $label", async ({ value }) => {
      const id = "vendor/name-fallback";
      const payload = {
        data: [modelEntry(id, { name: value })],
      };
      const fetchMock = stubJsonFetch(payload);

      const snapshot = await fetchModelsSnapshot();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(snapshot.models).toEqual([
        {
          id,
          name: id,
          intelligence: INTELLIGENCE.average,
          promptPrice: PRICES_PER_TOKEN.one,
          completionPrice: PRICES_PER_TOKEN.two,
        },
      ]);
      expect(snapshot.notCompared).toEqual([]);
      expect(snapshot.counts).toEqual({
        total: 1,
        compared: 1,
        notCompared: 0,
        excluded: 0,
      });
    });

    it.each([
      { label: "missing pricing", pricing: undefined },
      { label: "null pricing", pricing: null },
      { label: "string pricing", pricing: "not-an-object" },
      { label: "number pricing", pricing: 42 },
      { label: "boolean pricing", pricing: true },
      { label: "array pricing", pricing: [] },
      { label: "empty pricing object", pricing: {} },
    ])(
      "treats $label as missing pricing without failing the snapshot",
      async ({ pricing }) => {
        const payload = {
          data: [modelEntry("vendor/missing-pricing", { pricing })],
        };
        const fetchMock = stubJsonFetch(payload);

        const snapshot = await fetchModelsSnapshot();

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(snapshot.models).toEqual([]);
        expect(snapshot.notCompared).toEqual([
          {
            id: "vendor/missing-pricing",
            name: "Default Model",
            missingFields: ["promptPrice", "completionPrice"],
            category: "pricing",
          },
        ]);
        expect(snapshot.counts).toEqual({
          total: 1,
          compared: 0,
          notCompared: 1,
          excluded: 0,
        });
      },
    );

    const wrongTypedPricingValues = [
      { label: "number", value: 123 },
      { label: "boolean", value: true },
      { label: "null", value: null },
      { label: "object", value: { amount: 1 } },
      { label: "array", value: [1] },
    ] as const;

    it.each(
      (["prompt", "completion"] as const).flatMap((field) =>
        wrongTypedPricingValues.map(({ label, value }) => ({
          field,
          label,
          value,
        })),
      ),
    )(
      "treats wrong-typed pricing.$field ($label) as absent",
      async ({ field, value }) => {
        const missingField =
          field === "prompt" ? "promptPrice" : "completionPrice";
        const payload = {
          data: [
            modelEntry("vendor/bad-price-type", {
              pricing: {
                prompt:
                  field === "prompt" ? value : PRICES_PER_TOKEN.one,
                completion:
                  field === "completion" ? value : PRICES_PER_TOKEN.two,
              },
            }),
          ],
        };
        const fetchMock = stubJsonFetch(payload);

        const snapshot = await fetchModelsSnapshot();

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(snapshot.models).toEqual([]);
        expect(snapshot.notCompared).toEqual([
          {
            id: "vendor/bad-price-type",
            name: "Default Model",
            missingFields: [missingField],
            category: "pricing",
          },
        ]);
      },
    );

    it.each([
      { label: "non-decimal text", value: "not-a-number" },
      { label: "negative decimal", value: "-0.000001" },
      { label: "infinite literal", value: "Infinity" },
    ])(
      "leaves unusable price string ($label) to existing domain classification",
      async ({ value }) => {
        const payload = {
          data: [
            modelEntry("vendor/bad-price-string", {
              pricing: {
                prompt: value,
                completion: PRICES_PER_TOKEN.two,
              },
            }),
          ],
        };
        const fetchMock = stubJsonFetch(payload);

        const snapshot = await fetchModelsSnapshot();

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(snapshot.models).toEqual([]);
        expect(snapshot.notCompared).toEqual([
          {
            id: "vendor/bad-price-string",
            name: "Default Model",
            missingFields: ["promptPrice"],
            category: "pricing",
          },
        ]);
      },
    );

    it.each([
      { label: "string", value: "vendor/alias-source" },
      { label: "empty string", value: "" },
      { label: "zero", value: 0 },
      { label: "false", value: false },
      { label: "array", value: [] },
      { label: "object", value: { target: "vendor/other" } },
    ])(
      "excludes models with non-nullish alias_target ($label)",
      async ({ value }) => {
        const payload = {
          data: [modelEntry("vendor/alias", { alias_target: value })],
        };
        const fetchMock = stubJsonFetch(payload);

        const snapshot = await fetchModelsSnapshot();

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(snapshot.models).toEqual([]);
        expect(snapshot.notCompared).toEqual([]);
        expect(snapshot.counts).toEqual({
          total: 1,
          compared: 0,
          notCompared: 0,
          excluded: 1,
        });
      },
    );

    it.each([
      { label: "null", value: null },
      { label: "missing", value: undefined },
    ])(
      "does not exclude models when alias_target is $label",
      async ({ value }) => {
        const payload = {
          data: [modelEntry("vendor/not-alias", { alias_target: value })],
        };
        const fetchMock = stubJsonFetch(payload);

        const snapshot = await fetchModelsSnapshot();

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(snapshot.models).toEqual([
          {
            id: "vendor/not-alias",
            name: "Default Model",
            intelligence: INTELLIGENCE.average,
            promptPrice: PRICES_PER_TOKEN.one,
            completionPrice: PRICES_PER_TOKEN.two,
          },
        ]);
        expect(snapshot.notCompared).toEqual([]);
        expect(snapshot.counts).toEqual({
          total: 1,
          compared: 1,
          notCompared: 0,
          excluded: 0,
        });
      },
    );
  });

  describe("structural failures include stable locations", () => {
    it.each([
      { label: "null", body: null },
      { label: "array", body: [] },
      { label: "string", body: "not-an-object" },
      { label: "number", body: 42 },
      { label: "boolean", body: true },
    ])(
      "reports top-level $label payload at location payload",
      async ({ body }) => {
        const fetchMock = stubJsonFetch(body);

        const error = await captureRejection();

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expectMalformedLocation(error, "payload");
      },
    );

    it.each([
      { label: "missing data property", body: {} },
      { label: "null data", body: { data: null } },
      { label: "string data", body: { data: "not-an-array" } },
      { label: "number data", body: { data: 42 } },
      { label: "boolean data", body: { data: false } },
      { label: "object data", body: { data: { entries: [] } } },
    ])("reports $label at location data", async ({ body }) => {
      const fetchMock = stubJsonFetch(body);

      const error = await captureRejection();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expectMalformedLocation(error, "data");
    });

    it.each([
      { label: "null", entry: null },
      { label: "string", entry: "not-an-object" },
      { label: "number", entry: 42 },
      { label: "boolean", entry: false },
      { label: "array", entry: [] },
    ])(
      "reports non-object entry ($label) at location data[2]",
      async ({ entry }) => {
        const payload = {
          data: [
            rawModel({ id: "vendor/first", name: "First" }),
            rawModel({ id: "vendor/second", name: "Second" }),
            entry,
          ],
        };
        const fetchMock = stubJsonFetch(payload);

        const error = await captureRejection();

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expectMalformedLocation(error, "data[2]");
      },
    );

    it.each([
      { label: "missing id", id: undefined },
      { label: "empty string id", id: "" },
      { label: "null id", id: null },
      { label: "number id", id: 123 },
      { label: "boolean id", id: true },
      { label: "object id", id: { value: "id" } },
      { label: "array id", id: ["id"] },
    ])("reports $label at location data[1].id", async ({ id }) => {
      const payload = {
        data: [
          rawModel({ id: "vendor/valid", name: "Valid" }),
          modelEntry("vendor/invalid-id", { id }),
        ],
      };
      const fetchMock = stubJsonFetch(payload);

      const error = await captureRejection();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expectMalformedLocation(error, "data[1].id");
    });

    it("omits raw upstream values from structural error messages", async () => {
      const cases = [
        {
          body: "top-level-secret-sentinel",
          location: "payload",
          forbidden: "top-level-secret-sentinel",
        },
        {
          body: { data: "data-secret-sentinel" },
          location: "data",
          forbidden: "data-secret-sentinel",
        },
        {
          body: { data: ["entry-secret-sentinel"] },
          location: "data[0]",
          forbidden: "entry-secret-sentinel",
        },
        {
          body: {
            data: [
              modelEntry("vendor/bad-id", {
                id: { secret: "id-secret-sentinel" },
              }),
            ],
          },
          location: "data[0].id",
          forbidden: "id-secret-sentinel",
        },
      ];

      for (const { body, location, forbidden } of cases) {
        const fetchMock = stubJsonFetch(body);

        const error = await captureRejection();

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expectMalformedLocation(error, location);
        expect((error as Error).message).not.toContain(forbidden);
      }
    });
  });

  it("keeps malformed JSON as the separate response-body failure", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response("{not valid json", {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const error = await captureRejection();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(
      message.startsWith(
        "Failed to load OpenRouter models: response body was not valid JSON",
      ),
    ).toBe(true);
    expect(message).not.toContain("malformed payload at");
  });
});
