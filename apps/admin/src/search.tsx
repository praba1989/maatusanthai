import { useEffect, useState } from 'react';

import { useI18n } from './i18n';

export interface SearchState {
  /** What is in the box now. Use it to filter a list that is already loaded. */
  value: string;
  /** The same text a moment after the typing stops. Use it to ask the API. */
  term: string;
  set: (value: string) => void;
}

export function useSearch(): SearchState {
  const [value, set] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setTerm(value.trim()), 300);
    return () => clearTimeout(timer);
  }, [value]);
  return { value, term: value.trim() === '' ? '' : term, set };
}

export function SearchBox({ search, hint }: { search: SearchState; hint: string }) {
  const { t } = useI18n();
  return <input type="search" className="search" placeholder={hint} title={hint} aria-label={t.admin.common.search} value={search.value} onChange={(e) => search.set(e.target.value)} />;
}

/** True when any of the texts holds the words. An empty search matches everything. */
export function matches(search: string, ...texts: (string | null | undefined)[]): boolean {
  const words = search.trim().toLowerCase();
  return texts.some((text) => text?.toLowerCase().includes(words)) || words === '';
}
