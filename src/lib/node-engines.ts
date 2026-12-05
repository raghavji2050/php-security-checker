/**
 * package.json `engines.node` checker: which Node.js release lines does a range like ">=18",
 * "^18.17 || >=20" or "18.x" allow, and are any of them end of life?
 * Ranges follow npm's semver rules (partial versions act as X-ranges, so "<=18" allows every 18.x).
 * Release dates come from the official Node.js Release working group schedule.json.
 */
import { getOrLoad } from "@/lib/cache";
import { fetchJson } from "@/lib/http";

export const NODE_SCHEDULE_URL = "https://raw.githubusercontent.com/nodejs/Release/main/schedule.json";

/** Half-open interval [lo, hi) over encoded versions. */
export type Interval = [number, number];
const MAX = Number.POSITIVE_INFINITY;

export function encode(major: number, minor = 0, patch = 0): number {
  return major * 1_000_000 + minor * 1_000 + patch;
}

type Partial = { parts: number[] };

function parsePartial(input: string): Partial | null {
  // Drop prerelease/build tags (18.0.0-rc.1, 20.1.0+build): engines ranges are about stable lines.
  const raw = input.trim().replace(/^v/i, "").replace(/[-+][0-9a-z.-]*$/i, "");
  if (raw === "" || raw === "*" || raw.toLowerCase() === "x") return { parts: [] };
  const m = /^(\d{1,4})(?:\.(\d{1,4}|\*|x))?(?:\.(\d{1,4}|\*|x))?$/i.exec(raw);
  if (!m) return null;
  const parts: number[] = [];
  for (const p of m.slice(1, 4)) {
    if (p === undefined || p === "*" || p.toLowerCase() === "x") break;
    parts.push(Number(p));
  }
  return { parts };
}

function low(parts: number[]): number {
  return encode(parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0);
}

/** Exclusive upper bound of an X-range ("18" -> 19.0.0, "18.2" -> 18.3.0, "18.2.1" -> 18.2.2). */
function xEnd(parts: number[]): number {
  if (parts.length === 0) return MAX;
  if (parts.length === 1) return encode(parts[0] + 1);
  if (parts.length === 2) return encode(parts[0], parts[1] + 1);
  return encode(parts[0], parts[1], parts[2] + 1);
}

function term(input: string): Interval | null {
  const m = /^(>=|<=|>|<|=|\^|~>?)?\s*(.*)$/.exec(input.trim());
  if (!m) return null;
  const op = m[1] ?? "";
  const p = parsePartial(m[2]);
  if (!p) return null;
  const { parts } = p;
  const [a, b = 0, c = 0] = parts;
  const lo = low(parts);
  switch (op) {
    case "":
    case "=":
      return [lo, xEnd(parts)];
    case ">=":
      return [lo, MAX];
    case ">":
      return parts.length === 0 ? [0, 0] : [xEnd(parts), MAX];
    case "<":
      return [0, lo];
    case "<=":
      return [0, xEnd(parts)];
    case "^":
      if (parts.length === 0) return [0, MAX];
      if (a > 0 || parts.length === 1) return [lo, encode(a + 1)];
      if (b > 0 || parts.length === 2) return [lo, encode(0, b + 1)];
      return [lo, encode(0, 0, c + 1)];
    case "~":
    case "~>":
      if (parts.length === 0) return [0, MAX];
      if (parts.length === 1) return [lo, encode(a + 1)];
      return [lo, encode(a, b + 1)];
  }
  return null;
}

function intersect(x: Interval[], y: Interval): Interval[] {
  const out: Interval[] = [];
  for (const [a1, b1] of x) {
    const lo = Math.max(a1, y[0]);
    const hi = Math.min(b1, y[1]);
    if (lo < hi) out.push([lo, hi]);
  }
  return out;
}

function union(list: Interval[]): Interval[] {
  const sorted = [...list].sort((p, q) => p[0] - q[0]);
  const out: Interval[] = [];
  for (const iv of sorted) {
    const last = out[out.length - 1];
    if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
    else out.push([iv[0], iv[1]]);
  }
  return out;
}

function group(input: string): Interval[] | null {
  const text = input.trim();
  if (!text) return [[0, MAX]];
  const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(text);
  if (hyphen) {
    const from = parsePartial(hyphen[1]);
    const to = parsePartial(hyphen[2]);
    if (!from || !to) return null;
    const lo = low(from.parts);
    const hi = to.parts.length >= 3 ? low(to.parts) + 1 : xEnd(to.parts);
    return lo < hi ? [[lo, hi]] : [];
  }
  const tokens = text.replace(/(>=|<=|>|<|=|\^|~>?)\s+/g, "$1").split(/\s*,\s*|\s+/).filter(Boolean);
  let acc: Interval[] = [[0, MAX]];
  for (const token of tokens) {
    const t = term(token);
    if (!t) return null;
    acc = intersect(acc, t);
  }
  return acc;
}

export type ParsedRange = { ok: true; intervals: Interval[] } | { ok: false; error: string };

/** Accepts a bare range (>=18) or a package.json snippet ("engines": { "node": ">=18" }). */
export function extractNodeRange(input: string): string {
  const text = input.trim().slice(0, 1000);
  const json = /"node"\s*:\s*"([^"]*)"/.exec(text);
  if (json) return json[1].trim();
  return text.replace(/^["']|["'],?$/g, "").trim();
}

export function parseNodeRange(input: string): ParsedRange {
  const range = extractNodeRange(input);
  if (!range) return { ok: false, error: 'Enter a range like >=18 or ^20.11 || >=22.' };
  if (range.length > 200) return { ok: false, error: "That range is too long." };
  const all: Interval[] = [];
  for (const part of range.split(/\s*\|\|\s*/)) {
    const g = group(part);
    if (!g) return { ok: false, error: `Could not read "${part.trim() || range}" as an npm semver range.` };
    all.push(...g);
  }
  return { ok: true, intervals: union(all) };
}

/** True when any release in the Node.js major line is allowed. */
export function allowsMajor(intervals: Interval[], major: number): boolean {
  const lo = encode(major);
  const hi = encode(major + 1);
  return intervals.some(([a, b]) => a < hi && b > lo);
}

export function allowsNewerThanMajor(intervals: Interval[], major: number): boolean {
  const after = encode(major + 1);
  return intervals.some(([, b]) => b > after);
}

export type NodeLineState = "current" | "active-lts" | "maintenance" | "eol" | "planned";

export type NodeLine = {
  major: number;
  codename: string | null;
  start: string;
  lts: string | null;
  maintenance: string | null;
  end: string;
  state: NodeLineState;
};

type ScheduleEntry = { start?: string; lts?: string; maintenance?: string; end?: string; codename?: string };

const ISO = /^\d{4}-\d{2}-\d{2}$/;

function stateOn(entry: { start: string; lts: string | null; maintenance: string | null; end: string }, today: string): NodeLineState {
  if (today < entry.start) return "planned";
  if (today >= entry.end) return "eol";
  if (entry.maintenance && today >= entry.maintenance) return "maintenance";
  if (entry.lts && today >= entry.lts) return "active-lts";
  return "current";
}

/** Parse schedule.json into major lines (v4 and newer), newest first. Entries without valid dates are skipped. */
export function parseNodeSchedule(json: unknown, today: string): NodeLine[] {
  if (!json || typeof json !== "object") return [];
  const lines: NodeLine[] = [];
  for (const [key, value] of Object.entries(json as Record<string, ScheduleEntry>)) {
    const m = /^v(\d+)$/.exec(key);
    if (!m || !value || typeof value !== "object") continue;
    const { start, end } = value;
    if (!start || !end || !ISO.test(start) || !ISO.test(end)) continue;
    const lts = value.lts && ISO.test(value.lts) ? value.lts : null;
    const maintenance = value.maintenance && ISO.test(value.maintenance) ? value.maintenance : null;
    const base = { start, end, lts, maintenance };
    lines.push({
      major: Number(m[1]),
      codename: typeof value.codename === "string" && value.codename ? value.codename : null,
      ...base,
      state: stateOn(base, today),
    });
  }
  return lines.sort((x, y) => y.major - x.major);
}

export async function loadNodeSchedule(today = new Date().toISOString().slice(0, 10)): Promise<{ lines: NodeLine[]; retrievedAt: string }> {
  const loaded = await getOrLoad({
    key: "node-release-schedule",
    ttlMs: 12 * 60 * 60 * 1000,
    allowStale: true,
    load: () => fetchJson<unknown>(NODE_SCHEDULE_URL, {}, { retries: 2, timeoutMs: 15_000 }),
  });
  return { lines: parseNodeSchedule(loaded.data, today), retrievedAt: loaded.storedAt };
}
