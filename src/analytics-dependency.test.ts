import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

interface PackageManifest {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

interface LockfilePackage {
  version?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

interface PackageLock {
  packages?: Record<string, LockfilePackage>;
}

const packageJsonPath = fileURLToPath(
  new URL("../package.json", import.meta.url),
);
const packageLockPath = fileURLToPath(
  new URL("../package-lock.json", import.meta.url),
);

function readJsonFile<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function readPackageManifest(): PackageManifest {
  return readJsonFile<PackageManifest>(packageJsonPath);
}

function readPackageLock(): PackageLock {
  return readJsonFile<PackageLock>(packageLockPath);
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

  it("locks @vercel/analytics to the declared 2.x runtime dependency", () => {
    const manifest = readPackageManifest();
    const lockfile = readPackageLock();
    const declared = manifest.dependencies?.["@vercel/analytics"];
    const rootPackage = lockfile.packages?.[""];
    const resolvedPackage = lockfile.packages?.["node_modules/@vercel/analytics"];

    expect(
      declared,
      "package.json dependencies must include @vercel/analytics",
    ).toBeTypeOf("string");
    expect(rootPackage).toBeDefined();
    expect(
      rootPackage?.dependencies?.["@vercel/analytics"],
      "package-lock.json root package dependency range must match package.json",
    ).toBe(declared);
    expect(rootPackage?.devDependencies?.["@vercel/analytics"]).toBeUndefined();
    expect(
      resolvedPackage,
      "package-lock.json must resolve node_modules/@vercel/analytics",
    ).toBeDefined();
    expect(resolvedPackage?.version).toMatch(/^2\.\d+\.\d+(?:[-+].*)?$/);
  });
});
