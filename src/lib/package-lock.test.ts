import { describe, expect, it } from "vitest";
import { nameFromLockPath, parsePackageLock } from "@/lib/package-lock";

describe("nameFromLockPath", () => {
  it("reads plain, scoped and nested paths", () => {
    expect(nameFromLockPath("node_modules/lodash")).toBe("lodash");
    expect(nameFromLockPath("node_modules/@babel/core")).toBe("@babel/core");
    expect(nameFromLockPath("node_modules/a/node_modules/b")).toBe("b");
    expect(nameFromLockPath("node_modules/a/node_modules/@scope/b")).toBe("@scope/b");
    expect(nameFromLockPath("packages/app")).toBeNull();
    expect(nameFromLockPath("")).toBeNull();
  });
});

describe("parsePackageLock", () => {
  it("parses lockfileVersion 3 packages, keeps dev flag and uses alias name", () => {
    const lock = {
      name: "app",
      lockfileVersion: 3,
      packages: {
        "": { name: "app", version: "1.0.0" },
        "node_modules/lodash": { version: "4.17.20" },
        "node_modules/@babel/core": { version: "7.20.0" },
        "node_modules/minimatch": { version: "3.0.4", dev: true },
        "node_modules/string-width-cjs": { name: "string-width", version: "4.2.0" },
        "packages/workspace-a": { name: "workspace-a", version: "0.1.0" },
        "node_modules/workspace-a": { resolved: "packages/workspace-a", link: true },
      },
    };
    const result = parsePackageLock(JSON.stringify(lock));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.lockfileVersion).toBe(3);
    expect(result.packages).toEqual([
      { name: "lodash", version: "4.17.20", isDev: false },
      { name: "@babel/core", version: "7.20.0", isDev: false },
      { name: "minimatch", version: "3.0.4", isDev: true },
      { name: "string-width", version: "4.2.0", isDev: false },
    ]);
    expect(result.packageCount).toBe(3);
    expect(result.devPackageCount).toBe(1);
    expect(result.skippedCount).toBe(2);
  });

  it("parses lockfileVersion 1 nested dependencies", () => {
    const lock = {
      lockfileVersion: 1,
      dependencies: {
        express: {
          version: "4.18.2",
          dependencies: { qs: { version: "6.11.0" } },
        },
        vitest: { version: "1.0.0", dev: true },
        "git-dep": { version: "git+https://github.com/x/y.git#abc" },
      },
    };
    const result = parsePackageLock(JSON.stringify(lock));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.packages).toEqual([
      { name: "express", version: "4.18.2", isDev: false },
      { name: "qs", version: "6.11.0", isDev: false },
      { name: "vitest", version: "1.0.0", isDev: true },
    ]);
  });

  it("dedupes the same name@version and lets production win over dev", () => {
    const lock = {
      lockfileVersion: 2,
      packages: {
        "node_modules/a/node_modules/ms": { version: "2.1.3", dev: true },
        "node_modules/ms": { version: "2.1.3" },
        "node_modules/ms-other": { version: "2.0.0" },
      },
    };
    const result = parsePackageLock(JSON.stringify(lock));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.packages.find((p) => p.name === "ms")).toEqual({ name: "ms", version: "2.1.3", isDev: false });
    expect(result.packages.filter((p) => p.name === "ms")).toHaveLength(1);
  });

  it("rejects composer.lock, invalid JSON and empty input with clear codes", () => {
    expect(parsePackageLock("")).toMatchObject({ ok: false, code: "empty" });
    expect(parsePackageLock("{nope")).toMatchObject({ ok: false, code: "invalid_json" });
    expect(parsePackageLock(JSON.stringify({ packages: [{ name: "a/b", version: "1.0.0" }] }))).toMatchObject({
      ok: false,
      code: "composer_lock",
    });
    expect(parsePackageLock(JSON.stringify({ name: "x" }))).toMatchObject({ ok: false, code: "not_package_lock" });
    expect(parsePackageLock(JSON.stringify({ lockfileVersion: 3, packages: { "": { name: "x" } } }))).toMatchObject({
      ok: false,
      code: "no_packages",
    });
  });
});
