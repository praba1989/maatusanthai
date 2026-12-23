import React, { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

import { NO_FILTERS, type Filters } from './filters';

const FiltersContext = createContext<{ filters: Filters; setFilters: (filters: Filters) => void } | null>(null);

/** Search filters, kept while the app is open. */
export function FiltersProvider({ children }: { children: ReactNode }) {
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const value = useMemo(() => ({ filters, setFilters }), [filters]);
  return <FiltersContext.Provider value={value}>{children}</FiltersContext.Provider>;
}

export function useFilters() {
  const value = useContext(FiltersContext);
  if (!value) throw new Error('useFilters must be used inside FiltersProvider');
  return value;
}
