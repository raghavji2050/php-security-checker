import { describe, expect, it } from "vitest";
import { daysBetween, summarizeBranchRelease } from "@/lib/branch-release";
import type { PhpBranch } from "@/lib/types";

// Synthetic fixtures only (not real php.net dates).
const b = (branch: string, init: string | null, active: string | null, sec: string | null, state: PhpBranch["state"], patch: string | null = `${branch}.1`): PhpBranch => ({
  branch,
  initialReleaseDate: init,
  activeSupportEnd: active,
  securitySupportEnd: sec,
  state,
  latestPatch: patch,
  releases: [],
});

const catalog = [
  b("1.0", "2010-01-01", "2012-01-01", "2013-01-01", "eol"),
  b("2.0", "2018-01-01", "2020-01-01", "2021-06-01", "eol"),
  b("2.1", "2019-01-01", "2021-01-01", "2022-01-01", "security"),
  b("2.2", "2020-01-01", "2022-01-01", "2023-01-01", "active"),
  b("2.10", "2021-01-01", "2023-01-01", "2024-01-01", "active"),
];

describe("daysBetween", () => {
  it("counts whole UTC days", () => {
    expect(daysBetween("2021-01-01", "2021-01-31")).toBe(30);
    expect(daysBetween("2021-01-31", "2021-01-01")).toBe(-30);
  });
});

describe("summarizeBranchRelease", () => {
  it("returns null for a branch php.net does not list", () => {
    expect(summarizeBranchRelease(catalog, "9.9", "2021-06-01")).toBeNull();
  });

  it("reports a released branch with day counts", () => {
    const s = summarizeBranchRelease(catalog, "2.10", "2021-01-11")!;
    expect(s.released).toBe(true);
    expect(s.daysSinceRelease).toBe(10);
    expect(s.daysOfActiveSupportLeft).toBe(daysBetween("2021-01-11", "2023-01-01"));
    expect(s.daysOfSecuritySupportLeft).toBe(daysBetween("2021-01-11", "2024-01-01"));
  });

  it("is not released before the php.net release date or without a patch", () => {
    expect(summarizeBranchRelease(catalog, "2.10", "2020-12-31")!.released).toBe(false);
    expect(summarizeBranchRelease(catalog, "2.10", "2020-12-31")!.daysSinceRelease).toBeNull();
    const noPatch = [b("3.0", "2021-01-01", null, null, "active", null)];
    expect(summarizeBranchRelease(noPatch, "3.0", "2021-06-01")!.released).toBe(false);
  });

  it("lists older recent branches newest first (numeric order) with support gained", () => {
    const s = summarizeBranchRelease(catalog, "2.10", "2021-01-11")!;
    expect(s.moves.map((m) => m.branch)).toEqual(["2.2", "2.1", "2.0"]);
    expect(s.moves[0].extraSecurityDays).toBe(daysBetween("2023-01-01", "2024-01-01"));
  });

  it("keeps unpublished dates null instead of guessing", () => {
    const s = summarizeBranchRelease([...catalog, b("3.0", "2021-01-01", null, null, "active")], "3.0", "2021-06-01")!;
    expect(s.securitySupportEnd).toBeNull();
    expect(s.daysOfSecuritySupportLeft).toBeNull();
    expect(s.moves.every((m) => m.extraSecurityDays === null)).toBe(true);
  });
});
