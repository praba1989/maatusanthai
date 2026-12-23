import { path } from './urls.ts';

export interface SitemapPage {
  page: string;
  changed?: string | null;
}

/** One entry per language, each naming the other language's page. */
export function sitemapXml(site: URL, pages: SitemapPage[]): string {
  const full = (value: string) => new URL(value, site).href;
  const entries = pages.flatMap(({ page, changed }) => {
    const [ta, en] = [full(path('ta', page)), full(path('en', page))];
    const links =
      `<xhtml:link rel="alternate" hreflang="ta" href="${ta}"/>` +
      `<xhtml:link rel="alternate" hreflang="en" href="${en}"/>` +
      `<xhtml:link rel="alternate" hreflang="x-default" href="${ta}"/>`;
    const date = changed ? `<lastmod>${changed}</lastmod>` : '';
    return [ta, en].map((url) => `<url><loc>${url}</loc>${date}${links}</url>`);
  });
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
    `${entries.join('\n')}\n</urlset>\n`
  );
}
