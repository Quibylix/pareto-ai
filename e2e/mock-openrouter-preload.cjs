/* eslint-disable @typescript-eslint/no-require-imports */
"use strict";

const fs = require("node:fs");

const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";
const originalFetch = globalThis.fetch;

if (typeof originalFetch !== "function") {
  throw new Error("global fetch is unavailable for the OpenRouter mock preload");
}

function requestUrl(input) {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  if (input && typeof input.url === "string") return input.url;
  return String(input);
}

globalThis.fetch = async function mockOpenRouterFetch(input, init) {
  const url = requestUrl(input);
  if (url === OPENROUTER_MODELS_URL) {
    const payloadFile = process.env.PARETO_E2E_PAYLOAD_FILE;
    const callLogFile = process.env.PARETO_E2E_CALL_LOG;
    if (!payloadFile || !callLogFile) {
      throw new Error(
        "PARETO_E2E_PAYLOAD_FILE and PARETO_E2E_CALL_LOG are required for the OpenRouter mock",
      );
    }
    fs.appendFileSync(callLogFile, `${url}\n`, "utf8");
    const payload = fs.readFileSync(payloadFile, "utf8");
    return new Response(payload, {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }
  return originalFetch.call(globalThis, input, init);
};
