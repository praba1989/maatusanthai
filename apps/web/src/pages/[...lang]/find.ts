import type { APIRoute } from 'astro';
import { isTypeCode } from '../../lib/animals.ts';
import { langFrom, path, slug } from '../../lib/urls.ts';

/** The search form works without JavaScript: it comes here and goes on to the clean address of the list. */
export const GET: APIRoute = ({ params, url, redirect }) => {
  const lang = langFrom(params.lang) ?? 'ta';
  const wanted = url.searchParams.get('animal') ?? '';
  const type = isTypeCode(wanted) ? wanted : null;
  const district = slug((url.searchParams.get('district') ?? '').slice(0, 80));
  if (district) return redirect(path(lang, `animals/${type ?? 'all'}/${district}`), 302);
  return redirect(path(lang, type ? `animals/${type}` : 'animals'), 302);
};
