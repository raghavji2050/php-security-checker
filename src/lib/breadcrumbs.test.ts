import { describe, expect, it } from "vitest";
import { breadcrumbJsonLd, checkCrumbs, cveCrumbs } from "@/lib/breadcrumbs";
import { jsonLdString } from "@/lib/faq";

const SITE = "https://php-security-checker.vercel.app";

describe("breadcrumb structured data", () => {
  it("builds a BreadcrumbList with 1-based positions and absolute URLs", () => {
    const ld = breadcrumbJsonLd(checkCrumbs("8.1.12"), SITE);
    expect(ld["@type"]).toBe("BreadcrumbList");
    expect(ld.itemListElement.map((i) => i.position)).toEqual([1, 2, 3]);
    expect(ld.itemListElement[0].item).toBe(`${SITE}/`);
    expect(ld.itemListElement[1]).toMatchObject({ name: "PHP versions", item: `${SITE}/php-versions` });
    expect(ld.itemListElement[2]).toMatchObject({ name: "PHP 8.1.12", item: `${SITE}/check/8.1.12` });
  });

  it("links CVE pages under the CVE explorer", () => {
    const ld = breadcrumbJsonLd(cveCrumbs("CVE-2026-109618"), SITE);
    expect(ld.itemListElement.map((i) => i.name)).toEqual(["Home", "PHP CVEs", "CVE-2026-109618"]);
    expect(ld.itemListElement[2].item).toBe(`${SITE}/cve/CVE-2026-109618`);
  });

  it("serialises safely inside a script tag", () => {
    const text = jsonLdString(breadcrumbJsonLd([{ name: "</script>", path: "/" }], SITE));
    expect(text).not.toContain("</script>");
  });
});
