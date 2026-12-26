import type { APIRoute } from 'astro';
import { business, hiddenPages } from '../business.ts';
import { getDistricts, getGroups, getSitemap, getTypes } from '../lib/api.ts';
import { sitemapXml, type SitemapPage } from '../lib/sitemap.ts';
import { slug } from '../lib/urls.ts';

const FIXED = ['', 'sell', 'buy', 'safety', 'faq', 'contact', 'privacy', 'terms', 'delete-account'].filter((page) => !hiddenPages(business).includes(page));

/** Only pages worth finding: lists that have animals now, and every live animal. */
export const GET: APIRoute = async ({ site, url }) => {
  const [animals, groups, types, districts] = await Promise.all([getSitemap(), getGroups(), getTypes(), getDistricts()]);
  const lists = new Set<string>();
  if (groups.length > 0) lists.add('animals');
  for (const group of groups) {
    const type = types.find((x) => x.id === group.animal_type_id);
    const district = districts.find((x) => x.id === group.district_id);
    if (type) lists.add(`animals/${type.code}`);
    if (district) lists.add(`animals/all/${slug(district.name_en)}`);
    if (type && district) lists.add(`animals/${type.code}/${slug(district.name_en)}`);
  }
  const pages: SitemapPage[] = [
    ...[...FIXED, ...[...lists].sort()].map((page) => ({ page })),
    ...animals.map((a) => ({ page: `animal/${a.id}`, changed: a.live_since })),
  ];
  return new Response(sitemapXml(site ?? new URL(url.origin), pages), {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=600' },
  });
};
