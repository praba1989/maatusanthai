import { existsSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { cardView, typeCodes } from '../src/lib/animals.ts';
import { ApiUnavailable, createClient, type AnimalType, type Card } from '../src/lib/api.ts';
import { sampleViews } from '../src/lib/samples.ts';
import { sitemapXml } from '../src/lib/sitemap.ts';
import { langFrom, path, safeJson, slug } from '../src/lib/urls.ts';

describe('addresses', () => {
  it('uses no prefix for Tamil and /en/ for English', () => {
    expect(path('ta')).toBe('/');
    expect(path('ta', 'animals/cow')).toBe('/animals/cow/');
    expect(path('en')).toBe('/en/');
    expect(path('en', '/animal/5/')).toBe('/en/animal/5/');
  });
  it('knows only the two languages', () => {
    expect([langFrom(undefined), langFrom('en'), langFrom('ta'), langFrom('en/x')]).toEqual(['ta', 'en', null, null]);
  });
  it('makes plain names for districts', () => {
    expect(slug('The Nilgiris')).toBe('the-nilgiris');
    expect(slug('//evil.com')).toBe('evil-com');
  });
  it('never lets seller text close a script element', () => {
    const out = safeJson({ text: '</script><script>alert(1)</script>' });
    expect(out).not.toContain('<');
    expect(JSON.parse(out)).toEqual({ text: '</script><script>alert(1)</script>' });
  });
});

describe('sitemap', () => {
  it('lists both languages and links them to each other', () => {
    const xml = sitemapXml(new URL('https://example.test'), [{ page: 'animal/7', changed: '2026-12-01' }]);
    expect(xml).toContain('<loc>https://example.test/animal/7/</loc><lastmod>2026-12-01</lastmod>');
    expect(xml).toContain('<loc>https://example.test/en/animal/7/</loc>');
    expect(xml.match(/hreflang="x-default" href="https:\/\/example.test\/animal\/7\/"/g)).toHaveLength(2);
  });
});

describe('animal card', () => {
  const types: AnimalType[] = [
    { id: 1, code: 'cow', name_en: 'Cow', name_ta: 'பசு', breeds: [{ id: 9, code: 'gir', name_en: 'Gir', name_ta: 'கிர்' }] },
    { id: 4, code: 'goat', name_en: 'Goat', name_ta: 'வெள்ளாடு', breeds: [] },
  ];
  const card: Card = {
    id: 3, animal_type_id: 1, breed_id: 9, sex: 'female', age_months: 40, milk_litres_per_day: '8.0', price_paise: 6_500_000,
    district_id: 1, taluk_en: 'Bhavani', taluk_ta: 'பவானி', district_en: 'Erode', district_ta: 'ஈரோடு', photo: null, by_broker: false,
  };
  it('shows breed, price, age, milk and place', () => {
    const view = cardView(card, types, 'en');
    expect(view).toMatchObject({ name: 'Gir cow', price: '₹65,000', place: 'Bhavani, Erode' });
    expect(view.facts).toEqual(['3 years old', '8 litres a day']);
    expect(cardView({ ...card, by_broker: true }, types, 'en').facts).toContain('Sold by a broker');
    expect(cardView(card, types, 'ta').place).toBe('பவானி, ஈரோடு');
  });
  it('copes with missing details and does not repeat a place name', () => {
    const view = cardView(
      { ...card, animal_type_id: 4, breed_id: null, age_months: 7, milk_litres_per_day: null, price_paise: null, taluk_en: 'Erode' },
      types,
      'en',
    );
    expect(view).toMatchObject({ code: 'goat', heading: 'Goat', price: 'Ask for the price', place: 'Erode' });
    expect(view.facts).toEqual(['7 months old', 'Female']);
  });
});

describe('API client', () => {
  const answer = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

  it('asks once for many visitors, and again after a minute', async () => {
    let time = 0;
    const fetcher = vi.fn(() => answer({ n: 1 }));
    const client = createClient('http://api', fetcher, () => time);
    await Promise.all([client.get('/a'), client.get('/a'), client.get('/a')]);
    time = 59_000;
    await client.get('/a');
    expect(fetcher).toHaveBeenCalledTimes(1);
    time = 61_000;
    await client.get('/a');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('forgets a sold animal: a 404 replaces the old answer', async () => {
    let time = 0;
    const fetcher = vi.fn().mockImplementationOnce(() => answer({ id: 1 })).mockImplementation(() => answer({}, 404));
    const client = createClient('http://api', fetcher, () => time);
    expect(await client.get('/public/animals/1')).toEqual({ id: 1 });
    time = 61_000;
    expect(await client.get('/public/animals/1')).toBeNull();
  });
  it('uses a recent answer while the API is down, then reports it', async () => {
    let time = 0;
    const fetcher = vi.fn().mockImplementationOnce(() => answer([1])).mockImplementation(() => answer({}, 500));
    const client = createClient('http://api', fetcher, () => time);
    await client.get('/a');
    time = 5 * 60_000;
    expect(await client.get('/a')).toEqual([1]);
    time = 11 * 60_000;
    await expect(client.get('/a')).rejects.toBeInstanceOf(ApiUnavailable);
  });
});

describe('example animals', () => {
  it('has five for each animal, and every photo exists', () => {
    for (const lang of ['ta', 'en'] as const) {
      expect(sampleViews(lang)).toHaveLength(typeCodes.length * 5);
      expect(sampleViews(lang, undefined, 1).map((x) => x.image)).toEqual(typeCodes.map((c) => `/images/${c}-1.webp`));
    }
    for (const { image } of sampleViews('en')) expect(existsSync(new URL(`../public${image}`, import.meta.url)), image).toBe(true);
    expect(sampleViews('en', 'cow')).toHaveLength(5);
    expect(sampleViews('en', 'cow')[0]).toMatchObject({ heading: 'Cow', price: '₹45,000', place: 'Erode' });
  });
});
