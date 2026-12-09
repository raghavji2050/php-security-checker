import { describe, expect, it } from "vitest";
import { analyzeEnvExposure, envKeysIn, lastHttpStatus, ROTATION_STEPS } from "./env-exposure";

describe("lastHttpStatus", () => {
  it("reads HTTP/1.1 and HTTP/2 status lines and takes the last one", () => {
    expect(lastHttpStatus("HTTP/1.1 301 Moved\nLocation: https://x/.env\n\nHTTP/2 404\n")).toBe(404);
  });
  it("reads the curl -w HTTP_STATUS line", () => {
    expect(lastHttpStatus("body\nHTTP_STATUS:403\n")).toBe(403);
  });
  it("returns null without a status", () => {
    expect(lastHttpStatus("APP_KEY=x")).toBeNull();
  });
});

describe("envKeysIn", () => {
  it("returns key names only, de-duplicated, including export prefix", () => {
    expect(envKeysIn("APP_NAME=Laravel\nexport APP_KEY=base64:abc\nAPP_KEY=again\n# DB_PASSWORD=no")).toEqual([
      "APP_NAME",
      "APP_KEY",
    ]);
  });
});

describe("analyzeEnvExposure", () => {
  it("flags a 200 response with .env contents as exposed", () => {
    const r = analyzeEnvExposure(
      "HTTP/2 200\ncontent-type: text/plain\n\nAPP_NAME=Laravel\nAPP_ENV=production\nAPP_KEY=base64:secret\nDB_PASSWORD=hunter2\nHTTP_STATUS:200\n",
    );
    expect(r.verdict).toBe("exposed");
    expect(r.status).toBe(200);
    expect(r.keys).toContain("APP_KEY");
    expect(r.secretKeys).toEqual(expect.arrayContaining(["APP_KEY", "DB_PASSWORD"]));
    expect(JSON.stringify(r)).not.toContain("hunter2");
    expect(JSON.stringify(r)).not.toContain("base64:secret");
  });

  it("flags pasted .env contents without headers as exposed", () => {
    expect(analyzeEnvExposure("APP_KEY=base64:abc\nAPP_DEBUG=true\n").verdict).toBe("exposed");
  });

  it("treats 403 and 404 as not served", () => {
    expect(analyzeEnvExposure("HTTP/1.1 403 Forbidden\nHTTP_STATUS:403").verdict).toBe("not_served");
    expect(analyzeEnvExposure("HTTP/2 404\n<html><body>Not Found</body></html>").verdict).toBe("not_served");
  });

  it("is unclear for a 200 HTML page without env lines", () => {
    const r = analyzeEnvExposure("HTTP/2 200\ncontent-type: text/html\n\n<!doctype html><html><body>Page not found</body></html>");
    expect(r.verdict).toBe("unclear");
  });

  it("is unclear for empty input", () => {
    expect(analyzeEnvExposure("").verdict).toBe("unclear");
  });

  it("mentions APP_PREVIOUS_KEYS in the rotation steps", () => {
    expect(ROTATION_STEPS.some((s) => s.body.includes("APP_PREVIOUS_KEYS"))).toBe(true);
  });
});
