import { messages, type Language, type Messages } from '@maatusanthai/shared';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

interface I18n {
  language: Language;
  t: Messages;
  setLanguage: (language: Language) => void;
}

const I18nContext = createContext<I18n | null>(null);

const SAVED = 'ms_admin_language';

/** English, until this person chooses Tamil. The choice is kept in this browser. */
function savedLanguage(): Language {
  try {
    return localStorage.getItem(SAVED) === 'ta' ? 'ta' : 'en';
  } catch {
    return 'en'; // the browser blocks storage
  }
}

export function I18nProvider({ children, initial }: { children: ReactNode; initial?: Language }) {
  const [language, setLanguage] = useState<Language>(() => initial ?? savedLanguage());
  const value = useMemo(
    () => ({
      language,
      t: messages[language],
      setLanguage: (next: Language) => {
        setLanguage(next);
        try {
          localStorage.setItem(SAVED, next);
        } catch {
          /* the choice then lasts until the page is closed */
        }
      },
    }),
    [language],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n must be used inside I18nProvider');
  return value;
}
