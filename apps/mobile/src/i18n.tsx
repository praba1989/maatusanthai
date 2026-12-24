import { messages, type Language, type Messages } from '@maatusanthai/shared';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { loadJson, saveJson } from './lib/storage';

interface I18n {
  language: Language;
  t: Messages;
  app: Messages['app'];
  /** False for a moment while the saved language is read. */
  ready: boolean;
  /** True once the user has chosen a language on this phone. */
  chosen: boolean;
  setLanguage: (language: Language) => void;
}

const KEY = 'language';
const I18nContext = createContext<I18n | null>(null);
const isLanguage = (value: unknown): value is Language => value === 'ta' || value === 'en';

export function I18nProvider({ children, initial }: { children: ReactNode; initial?: Language }) {
  const [language, setLanguageState] = useState<Language>(initial ?? 'ta');
  const [chosen, setChosen] = useState(initial !== undefined);
  const [ready, setReady] = useState(initial !== undefined);

  useEffect(() => {
    if (initial !== undefined) return;
    void loadJson(KEY, isLanguage).then((saved) => {
      if (saved) {
        setLanguageState(saved);
        setChosen(true);
      }
      setReady(true);
    });
  }, [initial]);

  const setLanguage = useCallback((next: Language) => {
    setLanguageState(next);
    setChosen(true);
    void saveJson(KEY, next);
  }, []);

  const value = useMemo(
    () => ({ language, t: messages[language], app: messages[language].app, ready, chosen, setLanguage }),
    [language, ready, chosen, setLanguage],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n must be used inside I18nProvider');
  return value;
}

/** Fills {name} placeholders. */
export { fill } from '@maatusanthai/shared';
