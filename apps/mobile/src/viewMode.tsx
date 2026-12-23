import React, { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { loadJson, saveJson } from './lib/storage';

export type ViewMode = 'buy' | 'sell';
interface ViewState {
  mode: ViewMode;
  setMode: (mode: ViewMode) => void;
}

const KEY = 'viewMode';
const ViewContext = createContext<ViewState | null>(null);
const isMode = (value: unknown): value is ViewMode => value === 'buy' || value === 'sell';

/** The Buy / Sell switch. Every account can do both; this only changes what the app shows. */
export function ViewModeProvider({ children, initial = 'buy' }: { children: ReactNode; initial?: ViewMode }) {
  const [mode, setModeState] = useState<ViewMode>(initial);
  useEffect(() => {
    void loadJson(KEY, isMode).then((saved) => saved && setModeState(saved));
  }, []);
  const value = useMemo(
    () => ({
      mode,
      setMode: (next: ViewMode) => {
        setModeState(next);
        void saveJson(KEY, next);
      },
    }),
    [mode],
  );
  return <ViewContext.Provider value={value}>{children}</ViewContext.Provider>;
}

export function useViewMode(): ViewState {
  const value = useContext(ViewContext);
  if (!value) throw new Error('useViewMode must be used inside ViewModeProvider');
  return value;
}
