import { describe, expect, it } from 'vitest';
import { text } from '../src/i18n/index.ts';

function flatten(value: unknown, at = ''): [string, string][] {
  if (typeof value === 'string') return [[at, value]];
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) => flatten(child, `${at}/${key}`));
}
const en = flatten(text.en);
const ta = new Map(flatten(text.ta));
const holes = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();

describe('website text', () => {
  it('has the same entries, lists and placeholders in both languages', () => {
    expect([...ta.keys()]).toEqual(en.map(([key]) => key));
    for (const [key, value] of en) expect(holes(ta.get(key) ?? ''), key).toEqual(holes(value));
  });
  it('is really Tamil in the Tamil file', () => {
    for (const [key, value] of ta) {
      if (key === '/otherLanguage' || value === '' || /^[{}\w\s:/,.]*$/.test(value)) continue;
      expect(value, key).toMatch(/[\u0B80-\u0BFF]/);
    }
  });
  it('has titles and descriptions of a useful length for search results', () => {
    for (const lang of ['ta', 'en'] as const) {
      for (const [name, page] of Object.entries(text[lang].pages)) {
        expect(page.title.length, `${lang} ${name}`).toBeGreaterThan(8);
        expect(page.description.length, `${lang} ${name}`).toBeGreaterThan(40);
      }
    }
  });
});
