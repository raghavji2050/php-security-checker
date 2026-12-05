import { describe, expect, it } from "vitest";
import { allowsMajor, allowsNewerThanMajor, extractNodeRange, parseNodeRange, parseNodeSchedule } from "@/lib/node-engines";

const MAJORS = [16, 18, 20, 21, 22, 23, 24];

function allowed(r: string): number[] {
  const p = parseNodeRange(r);
  if (!p.ok) throw new Error(p.error);
  return MAJORS.filter((m) => allowsMajor(p.intervals, m));
}

describe("parseNodeRange (npm semver)", () => {
  it.each([
    [">=18", [18, 20, 21, 22, 23, 24]],
    [">=18.17.0", [18, 20, 21, 22, 23, 24]],
    ["^20.11", [20]],
    ["^18 || ^20 || >=22", [18, 20, 22, 23, 24]],
    ["18.x", [18]],
    ["20", [20]],
    ["~22.3", [22]],
    ["<=18", [16, 18]],
    ["<20", [16, 18]],
    [">18", [20, 21, 22, 23, 24]],
    [">=16 <21", [16, 18, 20]],
    [">= 16 < 21", [16, 18, 20]],
    ["18 - 20", [18, 20]],
    ["*", MAJORS],
    ["", MAJORS],
    [">=20.0.0-rc.1", [20, 21, 22, 23, 24]],
    ["v22", [22]],
  ])("%s", (range, expected) => {
    if (range === "") {
      expect(parseNodeRange(range).ok).toBe(false);
      return;
    }
    expect(allowed(range)).toEqual(expected);
  });

  it("rejects garbage", () => {
    expect(parseNodeRange("lts/iron").ok).toBe(false);
    expect(parseNodeRange("x".repeat(250)).ok).toBe(false);
  });

  it("extracts from package.json snippets", () => {
    expect(extractNodeRange('"engines": { "node": ">=20.9.0" }')).toBe(">=20.9.0");
    expect(extractNodeRange('"node": "^18 || >=20",')).toBe("^18 || >=20");
    expect(extractNodeRange('">=22"')).toBe(">=22");
  });

  it("detects future majors", () => {
    const p = parseNodeRange(">=20");
    const q = parseNodeRange("^20 || ^22");
    if (!p.ok || !q.ok) throw new Error("parse failed");
    expect(allowsNewerThanMajor(p.intervals, 25)).toBe(true);
    expect(allowsNewerThanMajor(q.intervals, 25)).toBe(false);
  });
});

describe("parseNodeSchedule", () => {
  const sample = {
    "v0.12": { start: "2015-02-06", end: "2016-12-31" },
    v18: { start: "2022-04-19", lts: "2022-10-25", maintenance: "2023-10-18", end: "2025-04-30", codename: "Hydrogen" },
    v22: { start: "2024-04-24", lts: "2024-10-29", maintenance: "2025-10-21", end: "2027-04-30", codename: "Jod" },
    v23: { start: "2024-10-16", maintenance: "2025-04-01", end: "2025-06-01" },
    v24: { start: "2025-05-06", lts: "2025-10-28", maintenance: "2026-10-20", end: "2028-04-30", codename: "" },
    v99: { start: "2030-01-01", end: "bad" },
  };

  it("derives states for a given day, newest first, skipping bad entries", () => {
    const lines = parseNodeSchedule(sample, "2025-11-01");
    expect(lines.map((l) => [l.major, l.state])).toEqual([
      [24, "active-lts"],
      [23, "eol"],
      [22, "maintenance"],
      [18, "eol"],
    ]);
    expect(lines.find((l) => l.major === 24)?.codename).toBeNull();
    expect(lines.find((l) => l.major === 22)?.codename).toBe("Jod");
  });

  it("marks current and planned lines", () => {
    const lines = parseNodeSchedule({ v26: { start: "2026-04-22", lts: "2026-10-28", maintenance: "2027-10-20", end: "2029-04-30" }, v27: { start: "2027-04-20", end: "2027-06-01" } }, "2026-05-01");
    expect(lines.map((l) => l.state)).toEqual(["planned", "current"]);
  });

  it("handles junk input", () => {
    expect(parseNodeSchedule(null, "2026-01-01")).toEqual([]);
    expect(parseNodeSchedule("x", "2026-01-01")).toEqual([]);
  });
});
