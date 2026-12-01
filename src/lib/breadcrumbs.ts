// BreadcrumbList structured data (schema.org) for deep pages, so search results can show
// "Home › PHP CVEs › CVE-…" instead of a raw URL. The same items drive the visible trail.

export type Crumb = { name: string; path: string };

export function breadcrumbJsonLd(items: Crumb[], siteUrl: string) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: new URL(item.path, siteUrl).toString(),
    })),
  };
}

export function checkCrumbs(version: string): Crumb[] {
  return [
    { name: "Home", path: "/" },
    { name: "PHP versions", path: "/php-versions" },
    { name: `PHP ${version}`, path: `/check/${version}` },
  ];
}

export function cveCrumbs(id: string): Crumb[] {
  return [
    { name: "Home", path: "/" },
    { name: "PHP CVEs", path: "/cves" },
    { name: id, path: `/cve/${id}` },
  ];
}
