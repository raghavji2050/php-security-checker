import { describe, expect, it } from "vitest";
import { parseComposerLock } from "@/lib/composer-lock";
import { composerLockToCycloneDx, composerPurl } from "@/lib/sbom";

const opts = {
  serialUuid: "3e671687-395b-41f5-a30f-a58921a69b79",
  timestamp: new Date("2026-12-06T05:30:00Z"),
  toolUrl: "https://php-security-checker.vercel.app/composer",
  lockContentHash: "abc123",
};

describe("composerPurl", () => {
  it("builds a lowercase composer purl and encodes the version", () => {
    expect(composerPurl("Symfony/Http-Foundation", "v5.4.50")).toBe("pkg:composer/symfony/http-foundation@v5.4.50");
    expect(composerPurl("acme/lib", "dev-main#abc")).toBe("pkg:composer/acme/lib@dev-main%23abc");
  });
});

describe("composerLockToCycloneDx", () => {
  const parsed = parseComposerLock(
    JSON.stringify({
      "content-hash": "abc123",
      packages: [
        { name: "guzzlehttp/psr7", version: "2.4.0" },
        { name: "symfony/http-foundation", version: "v5.4.50" },
      ],
      "packages-dev": [
        { name: "phpunit/phpunit", version: "9.6.0" },
        { name: "guzzlehttp/psr7", version: "2.4.0" },
      ],
    }),
  );
  if (!parsed.ok) throw new Error("fixture should parse");
  const bom = composerLockToCycloneDx(parsed.packages, opts);

  it("emits valid CycloneDX 1.5 metadata", () => {
    expect(bom.bomFormat).toBe("CycloneDX");
    expect(bom.specVersion).toBe("1.5");
    expect(bom.serialNumber).toMatch(/^urn:uuid:[0-9a-f-]{36}$/);
    expect(bom.metadata.timestamp).toBe("2026-12-06T05:30:00.000Z");
    expect(bom.metadata.properties).toEqual([{ name: "composer:lock:content-hash", value: "abc123" }]);
  });

  it("lists each package once with purl, group and scope", () => {
    expect(bom.components).toHaveLength(3);
    expect(bom.components[0]).toEqual({
      type: "library",
      "bom-ref": "pkg:composer/guzzlehttp/psr7@2.4.0",
      group: "guzzlehttp",
      name: "psr7",
      version: "2.4.0",
      purl: "pkg:composer/guzzlehttp/psr7@2.4.0",
      scope: "required",
    });
    expect(bom.components.find((c) => c.group === "phpunit")?.scope).toBe("excluded");
  });

  it("skips the content-hash property when the lock had none", () => {
    const b = composerLockToCycloneDx(parsed.packages, { ...opts, lockContentHash: "packages:4" });
    expect(b.metadata.properties).toEqual([]);
  });
});
