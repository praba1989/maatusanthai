import type { Language } from '@maatusanthai/shared';

/** Tamil is the main language and has no prefix; English pages start with /en/. */
export function path(lang: Language, page = ''): string {
  const clean = page.replace(/^\/+|\/+$/g, '');
  const prefix = lang === 'en' ? '/en/' : '/';
  return clean ? `${prefix}${clean}/` : prefix;
}

/** The [...lang] part of the address: nothing for Tamil, "en" for English, anything else is not a page. */
export function langFrom(param: string | undefined): Language | null {
  if (param === undefined || param === '') return 'ta';
  return param === 'en' ? 'en' : null;
}

export const langParams = [
  { param: undefined, lang: 'ta' },
  { param: 'en', lang: 'en' },
] as const;

export function slug(name: string): string {
  return name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** JSON that is safe inside a <script> element, whatever text a seller wrote. */
export function safeJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}
