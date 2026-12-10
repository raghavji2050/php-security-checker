import { beforeEach, describe, expect, it, vi } from "vitest";

const auditNpmPackages = vi.fn();
vi.mock("@/lib/osv-npm", () => ({
  auditNpmPackages: (...args: unknown[]) => auditNpmPackages(...args),
  MAX_NPM_API_PACKAGES: 1500,
}));

import { GET, POST } from "@/app/api/npm-advisories/route";
import { resetRateLimits } from "@/lib/rate-limit";

const post = (body: unknown, ip = "5.6.7.8") =>
  new Request("https://example.test/api/npm-advisories", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });

describe("POST /api/npm-advisories", () => {
  beforeEach(() => {
    resetRateLimits();
    auditNpmPackages.mockReset();
  });

  it("accepts a name@version map and a list", async () => {
    auditNpmPackages.mockResolvedValue({ packageCount: 1, affectedCount: 0, advisoryCount: 0, findings: [] });
    const mapRes = await POST(post({ packages: { lodash: "4.17.20" } }));
    expect(mapRes.status).toBe(200);
    const listRes = await POST(post({ packages: [{ name: "@babel/core", version: "7.20.0", isDev: true }] }));
    expect(listRes.status).toBe(200);
    expect(auditNpmPackages).toHaveBeenLastCalledWith([{ name: "@babel/core", version: "7.20.0", isDev: true }]);
  });

  it("rejects a raw package-lock.json passed as packages", async () => {
    const res = await POST(post({ packages: { "": { version: "1.0.0" }, "node_modules/lodash": { version: "4.17.20" } } }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("raw_lock_not_accepted");
    expect(auditNpmPackages).not.toHaveBeenCalled();
  });

  it("returns 400 for missing packages and on GET", async () => {
    expect((await POST(post({}))).status).toBe(400);
    const get = await GET();
    expect(get.status).toBe(400);
    expect(((await get.json()) as { code: string }).code).toBe("missing_packages");
  });

  it("rate limits after 10 requests from one address", async () => {
    auditNpmPackages.mockResolvedValue({ findings: [] });
    for (let i = 0; i < 10; i += 1) expect((await POST(post({ packages: { a: "1.0.0" } }, "9.9.9.9"))).status).toBe(200);
    expect((await POST(post({ packages: { a: "1.0.0" } }, "9.9.9.9"))).status).toBe(429);
  });
});
