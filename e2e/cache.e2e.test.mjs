import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  E2E_MODEL_NAMES,
  E2E_OPENROUTER_URL,
  buildOpenRouterPayload,
} from "./fixtures.mjs";

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const nextBin = path.join(
  rootDir,
  "node_modules",
  "next",
  "dist",
  "bin",
  "next",
);
const preloadPath = path.join(
  rootDir,
  "e2e",
  "mock-openrouter-preload.cjs",
);

function readMockCalls(logFile) {
  if (!existsSync(logFile)) return [];
  return readFileSync(logFile, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function expectCollapsedNotComparedHtml(html) {
  // Next embeds serialized client props in inline scripts, so inspect only the
  // server-rendered markup when checking what the page exposes.
  const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
  // The Not compared list is collapsed by default, so SSR exposes only its
  // section heading and disclosure control, not the entry details.
  expect(markup).toContain("Not compared");
  expect(markup).toContain("Show not compared models");
  expect(markup).not.toContain(E2E_MODEL_NAMES.missing);
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port =
        address && typeof address === "object" ? address.port : 0;
      server.close((error) => {
        if (error) reject(error);
        else resolve(port);
      });
    });
  });
}

function childHasExited(child) {
  return !child || child.exitCode !== null || child.signalCode !== null;
}

function waitForPort(port, timeoutMs, child, getOutput) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;

    const attempt = () => {
      if (childHasExited(child)) {
        reject(
          new Error(
            `Next server exited early (code ${child.exitCode}, signal ${child.signalCode})\n${getOutput()}`,
          ),
        );
        return;
      }
      const socket = net.connect({ port, host: "127.0.0.1" });
      socket.once("connect", () => {
        socket.destroy();
        resolve();
      });
      socket.once("error", () => {
        socket.destroy();
        if (Date.now() >= deadline) {
          reject(
            new Error(
              `Timed out waiting for Next server on port ${port}\n${getOutput()}`,
            ),
          );
          return;
        }
        setTimeout(attempt, 100);
      });
    };

    attempt();
  });
}

async function stopProcess(child) {
  if (childHasExited(child)) return;
  await new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        try {
          child.kill("SIGKILL");
        } catch {
          // Process already gone.
        }
      }
      resolve();
    }, 5000);
    child.once("exit", finish);
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      try {
        child.kill("SIGTERM");
      } catch {
        finish();
      }
    }
  });
}

describe("production cache and build", () => {
  it("builds without upstream calls and caches snapshot generation across requests", async () => {
    const tempDir = mkdtempSync(path.join(os.tmpdir(), "pareto-e2e-"));
    const payloadFile = path.join(tempDir, "openrouter-payload.json");
    const callLogFile = path.join(tempDir, "openrouter-calls.log");
    writeFileSync(
      payloadFile,
      JSON.stringify(buildOpenRouterPayload()),
      "utf8",
    );

    const env = {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: "1",
      NODE_OPTIONS: [
        process.env.NODE_OPTIONS,
        `--require=${preloadPath}`,
      ]
        .filter(Boolean)
        .join(" "),
      PARETO_E2E_OPENROUTER_URL: E2E_OPENROUTER_URL,
      PARETO_E2E_PAYLOAD_FILE: payloadFile,
      PARETO_E2E_CALL_LOG: callLogFile,
    };

    let server = null;
    const killServerOnExit = () => {
      if (!childHasExited(server)) {
        try {
          process.kill(-server.pid, "SIGKILL");
        } catch {
          try {
            server.kill("SIGKILL");
          } catch {
            // Process already gone.
          }
        }
      }
    };
    process.once("exit", killServerOnExit);

    try {
      // This black-box test builds the app fresh and takes ownership of .next.
      rmSync(path.join(rootDir, ".next"), { recursive: true, force: true });
      const build = spawnSync(process.execPath, [nextBin, "build"], {
        cwd: rootDir,
        env,
        encoding: "utf8",
        timeout: 240_000,
        maxBuffer: 20 * 1024 * 1024,
      });
      expect(
        build.status,
        `Production build failed\n${build.stdout ?? ""}\n${build.stderr ?? ""}`,
      ).toBe(0);
      expect(readMockCalls(callLogFile)).toHaveLength(0);

      const port = await getFreePort();
      server = spawn(
        process.execPath,
        [
          nextBin,
          "start",
          "-H",
          "127.0.0.1",
          "-p",
          String(port),
        ],
        {
          cwd: rootDir,
          env,
          detached: true,
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      let serverOutput = "";
      server.stdout?.on("data", (chunk) => {
        serverOutput += String(chunk);
      });
      server.stderr?.on("data", (chunk) => {
        serverOutput += String(chunk);
      });

      await waitForPort(port, 60_000, server, () => serverOutput);

      const firstResponse = await fetch(
        `http://127.0.0.1:${port}/`,
      );
      const firstHtml = await firstResponse.text();
      expect(firstResponse.status, serverOutput).toBe(200);
      expect(firstHtml).toContain(E2E_MODEL_NAMES.frontier);
      expect(firstHtml).toContain(E2E_MODEL_NAMES.dominated);
      expectCollapsedNotComparedHtml(firstHtml);

      const secondResponse = await fetch(
        `http://127.0.0.1:${port}/`,
      );
      const secondHtml = await secondResponse.text();
      expect(secondResponse.status, serverOutput).toBe(200);
      expect(secondHtml).toContain(E2E_MODEL_NAMES.frontier);
      expect(secondHtml).toContain(E2E_MODEL_NAMES.dominated);
      expectCollapsedNotComparedHtml(secondHtml);

      expect(readMockCalls(callLogFile)).toHaveLength(1);
    } finally {
      process.removeListener("exit", killServerOnExit);
      await stopProcess(server);
      rmSync(tempDir, { recursive: true, force: true });
    }
  }, 300_000);
});
