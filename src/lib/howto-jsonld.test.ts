import { describe, expect, it } from "vitest";
import { jsonLdString } from "@/lib/faq";
import { upgradeHowToJsonLd } from "@/lib/howto-jsonld";
import type { CheckResult } from "@/lib/types";
import { upgradeCommands } from "@/lib/upgrade-commands";

const result = (over: Partial<CheckResult> & { latestPatch?: string | null } = {}): CheckResult => {
  const { latestPatch = "8.1.33", ...rest } = over;
  return {
    version: "8.1.12",
    support: { branch: "8.1", label: "End of life", latestPatch },
    minimumFixedVersion: "8.1.33",
    recommendedVersion: "8.5.12",
    ...rest,
  } as unknown as CheckResult;
};

describe("upgradeHowToJsonLd", () => {
  it("mirrors the visible upgrade command blocks in order", () => {
    const r = result({});
    const visible = upgradeCommands({ recommended: "8.5.12", minimumFixed: "8.1.33", branchLatest: "8.1.33" });
    const ld = upgradeHowToJsonLd(r);
    expect(ld["@type"]).toBe("HowTo");
    expect(ld.name).toBe("How to upgrade PHP 8.1.12 to PHP 8.5.12");
    expect(ld.url).toMatch(/\/check\/8\.1\.12$/);
    expect(ld.step.map((s) => s.name)).toEqual(visible.map((c) => c.title));
    ld.step.forEach((s, i) => {
      expect(s.position).toBe(i + 1);
      expect(s.text).toContain(visible[i].command);
      expect(s.text).toContain(visible[i].note);
    });
  });

  it("falls back to the branch's latest patch when no recommendation exists", () => {
    const ld = upgradeHowToJsonLd(result({ recommendedVersion: null, minimumFixedVersion: null, latestPatch: "8.1.34" }));
    expect(ld.name).toBe("How to upgrade PHP 8.1.12 to PHP 8.1.34");
  });

  it("does not name an upgrade target when no version is known", () => {
    const ld = upgradeHowToJsonLd(result({ recommendedVersion: null, minimumFixedVersion: null, latestPatch: null }));
    expect(ld.name).toBe("How to check the installed PHP version (PHP 8.1.12 report)");
    expect(ld.step).toHaveLength(1);
    expect(ld.step[0].text).toContain("php -v");
  });

  it("is safe to embed in a script tag", () => {
    const out = jsonLdString(upgradeHowToJsonLd(result({})));
    expect(out).not.toContain("</script>");
    expect(JSON.parse(out)["@type"]).toBe("HowTo");
  });
});
