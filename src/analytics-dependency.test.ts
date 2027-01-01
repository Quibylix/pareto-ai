import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

interface PackageManifest {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

const packageJsonPath = fileURLToPath(
  new URL("../package.json", import.meta.url),
);

function readPackageManifest(): PackageManifest {
  return JSON.parse(readFileSync(packageJsonPath, "utf8")) as PackageManifest;
}

function declaresTwoX(range: string): boolean {
  const trimmed = range.trim();
  const match = /^(?:\^|~|=)?v?(\d+)(?:\.(?:\d+|[xX*]))?(?:\.(?:\d+|[xX*]))?$/.exec(
    trimmed,
  );
  return match !== null && Number(match[1]) === 2;
}

describe("analytics dependency contract", () => {
  it("declares @vercel/analytics as a runtime dependency in the 2.x range", () => {
    const manifest = readPackageManifest();
    const declared = manifest.dependencies?.["@vercel/analytics"];

    expect(
      declared,
      "package.json dependencies must include @vercel/analytics",
    ).toBeTypeOf("string");
    expect(
      declaresTwoX(declared as string),
      `@vercel/analytics must be declared in the 2.x range, got ${JSON.stringify(declared)}`,
    ).toBe(true);
    expect(manifest.devDependencies?.["@vercel/analytics"]).toBeUndefined();
  });
});
