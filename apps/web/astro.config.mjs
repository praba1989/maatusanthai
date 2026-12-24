import node from '@astrojs/node';
import { defineConfig, passthroughImageService } from 'astro/config';
import { missingDetails } from './src/business.ts';

// SITE_URL is the public address, for example https://example.in. It goes into canonical links and the sitemap.
const site = process.env.SITE_URL || 'http://localhost:4321';
const allowIndexing = process.env.WEB_ALLOW_INDEXING === 'true';

// Search engines may read the site only when it is really ready.
if (allowIndexing && missingDetails.length > 0) {
  throw new Error(`Fill in src/business.ts before turning on WEB_ALLOW_INDEXING: ${missingDetails.join(', ')}`);
}
if (allowIndexing && !site.startsWith('https://')) {
  throw new Error('Set SITE_URL to the https:// address before turning on WEB_ALLOW_INDEXING.');
}

export default defineConfig({
  site,
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  trailingSlash: 'always',
  server: { port: 4321 },
  devToolbar: { enabled: false },
  image: { service: passthroughImageService() }, // photos come ready in three sizes from the API's worker
  vite: {
    // Scripts stay in their own files: the live server's security policy blocks scripts written into the page.
    build: { assetsInlineLimit: 0 },
    define: { __ALLOW_INDEXING__: JSON.stringify(allowIndexing) },
    // The server image then needs only dist/, without node_modules. Build only: it makes `astro dev` hang.
    ssr: process.argv.includes('build') ? { noExternal: true } : {},
  },
});
