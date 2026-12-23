import NetInfo from '@react-native-community/netinfo';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { deleteFile } from '../lib/files';
import { loadJson, saveJson } from '../lib/storage';
import { syncDraft } from './sync';
import { emptyDraft, isDraftList, type Draft } from './types';

const KEY = 'drafts';

interface DraftsState {
  ready: boolean;
  drafts: Draft[];
  /** The latest copy, also inside callbacks that started before a change. */
  get: (localId: string) => Draft | undefined;
  create: () => Draft;
  update: (localId: string, change: (draft: Draft) => Draft) => void;
  discard: (localId: string) => Promise<void>;
  sync: (localId: string) => Promise<void>;
}

const DraftsContext = createContext<DraftsState | null>(null);

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Drafts live on the phone first. They are saved after every change and sent when there is internet. */
export function DraftsProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const latest = useRef<Draft[]>([]);
  const syncing = useRef(new Set<string>());

  useEffect(() => {
    void loadJson(KEY, isDraftList).then((saved) => {
      // An upload cut off by closing the app starts again.
      const restored = (saved ?? []).map((d) => ({ ...d, media: d.media.map((m) => (m.state === 'uploading' ? { ...m, state: 'waiting' as const, progress: 0 } : m)) }));
      latest.current = restored;
      setDrafts(restored);
      setReady(true);
    });
  }, []);

  const commit = useCallback((next: Draft[]) => {
    latest.current = next;
    setDrafts(next);
    void saveJson(KEY, next);
  }, []);

  const update = useCallback(
    (localId: string, change: (draft: Draft) => Draft) => {
      commit(latest.current.map((d) => (d.localId === localId ? { ...change(d), updatedAt: new Date().toISOString() } : d)));
    },
    [commit],
  );

  const create = useCallback(() => {
    const draft = emptyDraft(newId());
    commit([draft, ...latest.current]);
    return draft;
  }, [commit]);

  const discard = useCallback(
    async (localId: string) => {
      const draft = latest.current.find((d) => d.localId === localId);
      commit(latest.current.filter((d) => d.localId !== localId));
      await Promise.all((draft?.media ?? []).map((m) => deleteFile(m.path)));
    },
    [commit],
  );

  const sync = useCallback(
    async (localId: string) => {
      if (syncing.current.has(localId)) return;
      const draft = latest.current.find((d) => d.localId === localId);
      if (!draft) return;
      syncing.current.add(localId);
      try {
        await syncDraft(draft, update);
      } finally {
        syncing.current.delete(localId);
      }
    },
    [update],
  );

  // When the internet comes back, send every draft.
  useEffect(
    () =>
      NetInfo.addEventListener((state) => {
        if (state.isConnected) for (const d of latest.current) void sync(d.localId);
      }),
    [sync],
  );

  const get = useCallback((localId: string) => latest.current.find((d) => d.localId === localId), []);
  const value = useMemo(() => ({ ready, drafts, get, create, update, discard, sync }), [ready, drafts, get, create, update, discard, sync]);
  return <DraftsContext.Provider value={value}>{children}</DraftsContext.Provider>;
}

export function useDrafts(): DraftsState {
  const value = useContext(DraftsContext);
  if (!value) throw new Error('useDrafts must be used inside DraftsProvider');
  return value;
}

export { newId };
