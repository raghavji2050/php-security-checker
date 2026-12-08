import { describe, expect, it } from "vitest";
import { normalizeYii2Version, parseYii2Releases, yii2Position } from "@/lib/yii2-releases";
import { versionSatisfies } from "@/lib/composer-constraint";

const feed = {
  packages: {
    "yiisoft/yii2": [
      { version: "2.0.55", time: "2026-05-09T14:50:57+00:00" },
      { version: "2.0.54", time: "2026-01-09T22:24:11+00:00" },
      { version: "2.0.12.1", time: "2018-03-20T00:00:00+00:00" },
      { version: "2.0.0-rc", time: "2014-08-01T00:00:00+00:00" },
      { version: "dev-master" },
    ],
  },
};

describe("Yii2 releases", () => {
  it("normalises two- and four-part versions and rejects junk", () => {
    expect(normalizeYii2Version("v2.0.49")).toBe("2.0.49");
    expect(normalizeYii2Version("2.0.12.1")).toBe("2.0.12.1");
    expect(normalizeYii2Version("2.0")).toBeNull();
    expect(normalizeYii2Version("2.0.49; rm -rf /")).toBeNull();
    expect(normalizeYii2Version("dev-master")).toBeNull();
  });

  it("keeps only stable releases, newest first", () => {
    const releases = parseYii2Releases(feed);
    expect(releases.map((r) => r.version)).toEqual(["2.0.55", "2.0.54", "2.0.12.1"]);
    expect(parseYii2Releases({})).toEqual([]);
  });

  it("reports position against published releases without guessing", () => {
    const releases = parseYii2Releases(feed);
    expect(yii2Position("2.0.55", releases)).toMatchObject({ isLatest: true, listed: true, newerCount: 0 });
    expect(yii2Position("2.0.54", releases)).toMatchObject({ isLatest: false, newerCount: 1, releasedAt: "2026-01-09T22:24:11+00:00" });
    expect(yii2Position("2.0.99", releases)).toMatchObject({ isLatest: false, listed: false, releasedAt: null });
  });

  it("matches four-part Packagist advisory ranges", () => {
    const range = "<2.0.12.1|>=2.0.13,<2.0.13.2|>=2.0.14,<2.0.15";
    expect(versionSatisfies("2.0.12", range)).toBe(true);
    expect(versionSatisfies("2.0.12.1", range)).toBe(false);
    expect(versionSatisfies("2.0.13.1", range)).toBe(true);
    expect(versionSatisfies("2.0.15", range)).toBe(false);
  });
});
