import type { APIRoute } from 'astro';

export const prerender = true;

/** Everything is blocked until WEB_ALLOW_INDEXING=true, so a test site never shows up in Google. */
export const GET: APIRoute = ({ site }) => {
  const rules = __ALLOW_INDEXING__
    ? `User-agent: *\nDisallow: /find/\nDisallow: /en/find/\n\nSitemap: ${new URL('/sitemap.xml', site).href}\n`
    : 'User-agent: *\nDisallow: /\n';
  return new Response(rules, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
