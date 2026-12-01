import Link from "next/link";
import { breadcrumbJsonLd, type Crumb } from "@/lib/breadcrumbs";
import { jsonLdString } from "@/lib/faq";
import { SITE_URL } from "@/lib/site";

// Visible breadcrumb trail plus matching BreadcrumbList JSON-LD.
export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-4 text-sm text-muted-foreground" data-testid="breadcrumbs">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(breadcrumbJsonLd(items, SITE_URL)) }} />
      <ol className="flex flex-wrap items-center gap-1">
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <li key={item.path} className="flex items-center gap-1">
              {last ? (
                <span aria-current="page" className="font-mono text-foreground">{item.name}</span>
              ) : (
                <>
                  <Link className="underline-offset-4 hover:underline" href={item.path}>{item.name}</Link>
                  <span aria-hidden="true">/</span>
                </>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
