import { describe, expect, it } from 'vitest';

import { messages } from '../i18n/index.js';

function keys(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
}

describe('translations', () => {
  it('Tamil and English have the same keys', () => {
    expect(keys(messages.ta).sort()).toEqual(keys(messages.en).sort());
  });

  it('no text is empty', () => {
    for (const lang of Object.values(messages)) {
      const flat = JSON.stringify(lang);
      expect(flat).not.toContain('""');
    }
  });
});
