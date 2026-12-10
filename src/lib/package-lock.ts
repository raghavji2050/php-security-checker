/** Client- and server-safe package-lock.json parsing. Never executes or uploads anything. */

export const MAX_NPM_LOCK_BYTES = 5 * 1024 * 1024;
export const MAX_NPM_PACKAGES = 1500;

export type NpmLockPackage = {
  name: string;
  version: string;
  isDev: boolean;
};

export type ParseNpmLockOk = {
  ok: true;
  packages: NpmLockPackage[];
  lockfileVersion: number | null;
  packageCount: number;
  devPackageCount: number;
  /** Entries skipped because they are links, git/file sources or have no usable version. */
  skippedCount: number;
};

export type ParseNpmLockErr = {
  ok: false;
  code:
    | "empty"
    | "too_large"
    | "invalid_json"
    | "not_package_lock"
    | "composer_lock"
    | "no_packages"
    | "too_many_packages";
  message: string;
};

export type ParseNpmLockResult = ParseNpmLockOk | ParseNpmLockErr;

/** npm package names: optional @scope/, lowercase letters, digits, -, _, ., ~. Old mixed-case names are accepted. */
const NPM_NAME = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/i;

/** Exact semver as written in lock files (optional leading v, pre-release, build metadata). */
const NPM_VERSION = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export function isValidNpmPackageName(name: string): boolean {
  return typeof name === "string" && name.length > 0 && name.length <= 214 && NPM_NAME.test(name);
}

export function normalizeNpmVersion(version: string): string | null {
  const v = version.trim();
  if (!v || v.length > 64 || !NPM_VERSION.test(v)) return null;
  return v.startsWith("v") || v.startsWith("V") ? v.slice(1) : v;
}

/** Package name from a lock `packages` key such as `node_modules/a/node_modules/@scope/b`. */
export function nameFromLockPath(path: string): string | null {
  const marker = "node_modules/";
  const idx = path.lastIndexOf(marker);
  if (idx === -1) return null;
  const rest = path.slice(idx + marker.length);
  if (!rest) return null;
  const parts = rest.split("/");
  if (parts[0].startsWith("@")) {
    if (parts.length < 2 || !parts[1]) return null;
    return `${parts[0]}/${parts[1]}`;
  }
  return parts[0] || null;
}

type Collector = {
  map: Map<string, NpmLockPackage>;
  skipped: number;
};

function add(collector: Collector, name: string | null, versionRaw: unknown, isDev: boolean) {
  if (!name || !isValidNpmPackageName(name) || typeof versionRaw !== "string") {
    collector.skipped += 1;
    return;
  }
  const version = normalizeNpmVersion(versionRaw);
  if (!version) {
    collector.skipped += 1;
    return;
  }
  const key = `${name}\u0000${version}`;
  const existing = collector.map.get(key);
  if (existing) {
    // Production wins if the same name@version is both a prod and a dev dependency.
    if (existing.isDev && !isDev) existing.isDev = false;
    return;
  }
  if (collector.map.size >= MAX_NPM_PACKAGES + 1) return;
  collector.map.set(key, { name, version, isDev });
}

function readPackagesObject(packages: Record<string, unknown>, collector: Collector) {
  for (const [path, value] of Object.entries(packages)) {
    if (path === "") continue; // the root project itself
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const rec = value as Record<string, unknown>;
    if (rec.link === true) {
      collector.skipped += 1;
      continue;
    }
    const pathName = nameFromLockPath(path);
    if (!pathName) {
      // Workspace folders (e.g. "packages/app") are the project's own code, not installed packages.
      collector.skipped += 1;
      continue;
    }
    const name = typeof rec.name === "string" && isValidNpmPackageName(rec.name) ? rec.name : pathName;
    add(collector, name, rec.version, rec.dev === true);
  }
}

function readV1Dependencies(deps: unknown, inheritedDev: boolean, collector: Collector, depth = 0) {
  if (!deps || typeof deps !== "object" || Array.isArray(deps) || depth > 50) return;
  for (const [name, value] of Object.entries(deps as Record<string, unknown>)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const rec = value as Record<string, unknown>;
    const isDev = inheritedDev || rec.dev === true;
    add(collector, name, rec.version, isDev);
    if (rec.dependencies) readV1Dependencies(rec.dependencies, isDev, collector, depth + 1);
  }
}

/** Parse a package-lock.json (lockfileVersion 1, 2 or 3) or npm-shrinkwrap.json string. */
export function parsePackageLock(text: string): ParseNpmLockResult {
  if (typeof text !== "string" || text.trim() === "") {
    return { ok: false, code: "empty", message: "Paste or upload a package-lock.json file." };
  }
  if (text.length > MAX_NPM_LOCK_BYTES) {
    return {
      ok: false,
      code: "too_large",
      message: `package-lock.json is too large (max ${Math.floor(MAX_NPM_LOCK_BYTES / (1024 * 1024))} MB).`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, code: "invalid_json", message: "That is not valid JSON." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, code: "not_package_lock", message: "That JSON does not look like a package-lock.json." };
  }

  const lock = parsed as Record<string, unknown>;
  if (Array.isArray(lock.packages) || Array.isArray(lock["packages-dev"]) || typeof lock["content-hash"] === "string") {
    return {
      ok: false,
      code: "composer_lock",
      message: "That looks like a composer.lock. Use the composer.lock scanner at /composer instead.",
    };
  }

  const hasPackagesObject = !!lock.packages && typeof lock.packages === "object" && !Array.isArray(lock.packages);
  const hasDependenciesObject =
    !!lock.dependencies && typeof lock.dependencies === "object" && !Array.isArray(lock.dependencies);
  const lockfileVersion = typeof lock.lockfileVersion === "number" ? lock.lockfileVersion : null;

  if (!hasPackagesObject && !(hasDependenciesObject && lockfileVersion !== null)) {
    return {
      ok: false,
      code: "not_package_lock",
      message: "Expected a package-lock.json with a packages object (npm 7+) or a dependencies object (npm 5–6).",
    };
  }

  const collector: Collector = { map: new Map(), skipped: 0 };
  if (hasPackagesObject) {
    readPackagesObject(lock.packages as Record<string, unknown>, collector);
  } else {
    readV1Dependencies(lock.dependencies, false, collector);
  }

  const packages = [...collector.map.values()];
  if (packages.length === 0) {
    return { ok: false, code: "no_packages", message: "No installed npm packages with a version were found in this lock file." };
  }
  if (packages.length > MAX_NPM_PACKAGES) {
    return {
      ok: false,
      code: "too_many_packages",
      message: `Too many packages (${packages.length}; max ${MAX_NPM_PACKAGES}).`,
    };
  }

  return {
    ok: true,
    packages,
    lockfileVersion,
    packageCount: packages.filter((p) => !p.isDev).length,
    devPackageCount: packages.filter((p) => p.isDev).length,
    skippedCount: collector.skipped,
  };
}
