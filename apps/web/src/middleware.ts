import { defineMiddleware } from 'astro:middleware';
import { ApiUnavailable } from './lib/api.ts';

/** When the API is down, answer 503 with a plain page instead of an error. */
export const onRequest = defineMiddleware(async (context, next) => {
  try {
    return await next();
  } catch (error) {
    if (!(error instanceof ApiUnavailable)) throw error;
    console.error(error.message);
    if (context.url.pathname.endsWith('.xml')) return new Response(null, { status: 503, headers: { 'Retry-After': '120' } });
    return context.rewrite('/unavailable/');
  }
});
