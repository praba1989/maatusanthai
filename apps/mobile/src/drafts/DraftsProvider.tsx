import NetInfo from '@react-native-community/netinfo';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { useAuth } from '../auth';
import { deleteFile } from '../lib/files';
import { loadJson, remove, saveJson } from '../lib/storage';
import { syncDraft } from './sync';
import { emptyDraft, isDraftList, isUntouched, type Draft } from './types';

/** Each account has its own drafts, so the next person to log in on this phone does not see them. */
const keyFor = (userId: number) => `drafts:${userId}`;
const OLD_KEY = 'drafts'; // before drafts were kept per account

interface DraftsState {
  ready: boolean;
  drafts: Draft[];
  /** The latest copy, also inside callbacks that started before a change. */
  get: (localId: string) => Draft | undefined;
  create: () => Draft;
  update: (localId: string, change: (draft: Draft) => Draft) => void;
  discard: (localId: string) => Promise<void>;
  /** retryFailed: the seller asked. Waits for an upload that is already running, then also sends files again that failed. */
  sync: (localId: string, retryFailed?: boolean) => Promise<void>;
}

const DraftsContext = createContext<DraftsState | null>(null);

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** A new account starts with a fresh provider, so nothing of the last account stays in memory. */
export function DraftsProvider({ children }: { children: ReactNode }) {
  const userId = useAuth().user?.id ?? 0; // 0: nobody is logged in
  return (
    <UserDrafts key={userId} userId={userId}>
      {children}
    </UserDrafts>
  );
}

/** Drafts live on the phone first. They are saved after every change and sent when there is internet. */
function UserDrafts({ children, userId }: { children: ReactNode; userId: number }) {
  const [ready, setReady] = useState(false);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const latest = useRef<Draft[]>([]);
  const loaded = useRef(false); // nothing is saved before the saved posts were read, or it would replace them
  const syncing = useRef(new Map<string, Promise<void>>());

  useEffect(() => {
    let current = true;
    void (async () => {
      const own = await loadJson(keyFor(userId), isDraftList);
      const saved = own ?? (userId === 0 ? null : await loadJson(OLD_KEY, isDraftList));
      if (!current) return;
      if (!own && saved) {
        await saveJson(keyFor(userId), saved);
        await remove(OLD_KEY);
      }
      // An upload cut off by closing the app starts again.
      const restored = (saved ?? []).filter((d) => !isUntouched(d)).map((d) => ({ ...d, media: d.media.map((m) => (m.state === 'uploading' ? { ...m, state: 'waiting' as const, progress: 0 } : m)) }));
      // A post started before the saved ones were read stays, and they are saved together.
      const started = latest.current;
      latest.current = [...started, ...restored.filter((d) => !started.some((s) => s.localId === d.localId))];
      setDrafts(latest.current);
      loaded.current = true;
      if (started.length) void saveJson(keyFor(userId), latest.current);
      setReady(true);
    })();
    return () => {
      current = false;
    };
  }, [userId]);

  const commit = useCallback(
    (next: Draft[]) => {
      latest.current = next;
      setDrafts(next);
      if (loaded.current) void saveJson(keyFor(userId), next);
    },
    [userId],
  );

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
      await Promise.all((draft?.media ?? []).filter((m) => m.path).map((m) => deleteFile(m.path)));
    },
    [commit],
  );

  const sync = useCallback(
    async (localId: string, retryFailed = false) => {
      for (let running = syncing.current.get(localId); running; running = syncing.current.get(localId)) {
        if (!retryFailed) return;
        await running;
      }
      const draft = latest.current.find((d) => d.localId === localId);
      if (!draft) return;
      const work = syncDraft(draft, update, retryFailed).finally(() => syncing.current.delete(localId));
      syncing.current.set(localId, work);
      await work;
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
