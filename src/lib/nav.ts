/** Primary navigation. Only include pages that exist. */
export type NavLink = { href: string; label: string };

export type NavGroup = {
  id: string;
  label: string;
  links: NavLink[];
};

export const NAV_GROUPS: NavGroup[] = [
  {
    id: "version",
    label: "Version",
    links: [
      { href: "/", label: "Check a version" },
      { href: "/php-v", label: "Paste php -v" },
      { href: "/php-versions", label: "Support timeline" },
      { href: "/versions", label: "Branch table" },
      { href: "/changes", label: "What changed" },
    ],
  },
  {
    id: "vulnerabilities",
    label: "Vulnerabilities",
    links: [
      { href: "/cves", label: "CVE explorer" },
      { href: "/vulnerabilities", label: "CVE list" },
    ],
  },
  {
    id: "tools",
    label: "Tools",
    links: [
      { href: "/composer", label: "composer.lock" },
      { href: "/composer/php-constraint", label: "require.php constraint" },
      { href: "/composer/audit", label: "composer audit viewer" },
      { href: "/php-ini", label: "php.ini audit" },
      { href: "/extensions", label: "Extensions" },
      { href: "/audit", label: "Server audit summary" },
      { href: "/laravel", label: "Laravel" },
      { href: "/symfony", label: "Symfony" },
      { href: "/wordpress", label: "WordPress core" },
      { href: "/headers", label: "Security headers" },
      { href: "/docker", label: "Docker / PHP" },
      { href: "/password-hashing", label: "Password hashing" },
      { href: "/code-scan", label: "Code scan" },
    ],
  },
  {
    id: "news",
    label: "News",
    links: [{ href: "/news", label: "Security news" }],
  },
  {
    id: "docs",
    label: "Docs",
    links: [
      { href: "/how-it-works", label: "How it works" },
      { href: "/github-action", label: "GitHub Action + badge" },
      { href: "/widget", label: "Status widget" },
      { href: "/about", label: "About" },
    ],
  },
  {
    id: "api",
    label: "API",
    links: [
      { href: "/openapi.json", label: "OpenAPI" },
      { href: "/llms.txt", label: "llms.txt" },
    ],
  },
];

export function toolLinks(): NavLink[] {
  return NAV_GROUPS.find((group) => group.id === "tools")?.links ?? [];
}
