/**
 * Build a CycloneDX 1.5 JSON SBOM from packages parsed out of a composer.lock.
 * Runs in the browser; only uses the name/version list the user already pasted.
 * Spec: https://cyclonedx.org/docs/1.5/json/ · purl type "composer": https://github.com/package-url/purl-spec
 */
import type { LockPackage } from "@/lib/composer-lock";

export type CycloneDxComponent = {
  type: "library";
  "bom-ref": string;
  group: string;
  name: string;
  version: string;
  purl: string;
  scope: "required" | "excluded";
};

export type CycloneDxBom = {
  bomFormat: "CycloneDX";
  specVersion: "1.5";
  serialNumber: string;
  version: 1;
  metadata: {
    timestamp: string;
    tools: { components: { type: "application"; name: string; externalReferences: { type: "website"; url: string }[] }[] };
    properties: { name: string; value: string }[];
  };
  components: CycloneDxComponent[];
};

/** purl for a Composer package, e.g. pkg:composer/symfony/http-foundation@v5.4.50 */
export function composerPurl(name: string, version: string): string {
  const [vendor, pkg] = name.toLowerCase().split("/");
  return `pkg:composer/${encodeURIComponent(vendor)}/${encodeURIComponent(pkg)}@${encodeURIComponent(version)}`;
}

export type SbomOptions = {
  serialUuid: string;
  timestamp: Date;
  toolUrl: string;
  lockContentHash?: string;
};

/**
 * Dev packages (packages-dev) get scope "excluded" (not needed at runtime, per the CycloneDX spec).
 * Duplicate name@version entries are dropped; a prod entry wins over a dev entry.
 */
export function composerLockToCycloneDx(packages: LockPackage[], opts: SbomOptions): CycloneDxBom {
  const seen = new Map<string, CycloneDxComponent>();
  for (const p of packages) {
    const purl = composerPurl(p.name, p.version);
    const existing = seen.get(purl);
    if (existing) {
      if (!p.isDev) existing.scope = "required";
      continue;
    }
    const [group, name] = p.name.toLowerCase().split("/");
    seen.set(purl, {
      type: "library",
      "bom-ref": purl,
      group,
      name,
      version: p.version,
      purl,
      scope: p.isDev ? "excluded" : "required",
    });
  }
  const properties = opts.lockContentHash && !opts.lockContentHash.startsWith("packages:")
    ? [{ name: "composer:lock:content-hash", value: opts.lockContentHash }]
    : [];
  return {
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    serialNumber: `urn:uuid:${opts.serialUuid}`,
    version: 1,
    metadata: {
      timestamp: opts.timestamp.toISOString(),
      tools: {
        components: [
          { type: "application", name: "PHP Security Checker", externalReferences: [{ type: "website", url: opts.toolUrl }] },
        ],
      },
      properties,
    },
    components: [...seen.values()],
  };
}
