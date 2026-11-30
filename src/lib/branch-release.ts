import { compareBranches } from "@/lib/version";
import type { PhpBranch, SupportState } from "@/lib/types";

export type MoveRow = {
  branch: string;
  state: SupportState;
  latestPatch: string | null;
  securitySupportEnd: string | null;
  /** Extra days of security support gained by moving to the new branch. Null when either date is unpublished. */
  extraSecurityDays: number | null;
};

export type BranchReleaseSummary = {
  branch: string;
  /** True only when php.net lists a release date on or before today and a patch version. */
  released: boolean;
  initialReleaseDate: string | null;
  latestPatch: string | null;
  activeSupportEnd: string | null;
  securitySupportEnd: string | null;
  state: SupportState;
  daysSinceRelease: number | null;
  daysOfActiveSupportLeft: number | null;
  daysOfSecuritySupportLeft: number | null;
  /** Older branches, newest first, that ended security support at most `lookbackYears` ago or are still supported. */
  moves: MoveRow[];
};

export function daysBetween(from: string, to: string): number {
  const toUtc = (iso: string) => {
    const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(to) - toUtc(from)) / 86_400_000);
}

/**
 * Status of one new PHP branch (e.g. 8.6) from the official php.net branch catalog, plus how much
 * security support each older branch gains by moving to it. Every value comes from the catalog;
 * unpublished dates stay null instead of being guessed.
 */
export function summarizeBranchRelease(
  branches: PhpBranch[],
  target: string,
  today: string,
  lookbackYears = 3,
): BranchReleaseSummary | null {
  const current = branches.find((b) => b.branch === target);
  if (!current) return null;
  const released = Boolean(current.initialReleaseDate && current.latestPatch && current.initialReleaseDate.slice(0, 10) <= today);
  const minEndYear = Number(today.slice(0, 4)) - lookbackYears;
  const moves = branches
    .filter((b) => compareBranches(b.branch, target) < 0)
    .filter((b) => b.state === "active" || b.state === "security" || (b.securitySupportEnd !== null && Number(b.securitySupportEnd.slice(0, 4)) >= minEndYear))
    .sort((a, b) => compareBranches(b.branch, a.branch))
    .map((b) => ({
      branch: b.branch,
      state: b.state,
      latestPatch: b.latestPatch,
      securitySupportEnd: b.securitySupportEnd,
      extraSecurityDays:
        b.securitySupportEnd && current.securitySupportEnd ? daysBetween(b.securitySupportEnd, current.securitySupportEnd) : null,
    }));
  return {
    branch: current.branch,
    released,
    initialReleaseDate: current.initialReleaseDate,
    latestPatch: current.latestPatch,
    activeSupportEnd: current.activeSupportEnd,
    securitySupportEnd: current.securitySupportEnd,
    state: current.state,
    daysSinceRelease: released && current.initialReleaseDate ? daysBetween(current.initialReleaseDate, today) : null,
    daysOfActiveSupportLeft: current.activeSupportEnd ? daysBetween(today, current.activeSupportEnd) : null,
    daysOfSecuritySupportLeft: current.securitySupportEnd ? daysBetween(today, current.securitySupportEnd) : null,
    moves,
  };
}
