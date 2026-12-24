import type { Messages } from '@maatusanthai/shared';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';

import { api } from '../auth';
import { ConfirmButton, Empty, ErrorNotice, Loading, Table } from '../components';
import { useI18n } from '../i18n';
import { unwrap } from '../query';

export function accountTypeText(code: string, t: Messages): string {
  return (t.admin.field.accountTypes as Record<string, string>)[code] ?? code;
}

type AccountType = 'farmer' | 'trader' | 'broker';
const TYPES: AccountType[] = ['farmer', 'trader', 'broker'];

export function UsersPage() {
  const client = useQueryClient();
  const [type, setType] = useState<AccountType | ''>('');
  const { t, language } = useI18n();
  const [draft, setDraft] = useState('');
  const [q, setQ] = useState('');
  const pages = useInfiniteQuery({
    queryKey: ['users', q, type],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      unwrap(api.GET('/admin/users', { params: { query: { ...(q ? { q } : {}), ...(type ? { account_type: type } : {}), ...(pageParam ? { cursor: pageParam } : {}) } } })),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
  const decide = useMutation({
    mutationFn: ({ id, stop }: { id: number; stop: boolean }) =>
      stop
        ? unwrap(api.POST('/admin/users/{user_id}/broker-reject', { params: { path: { user_id: id } } }))
        : unwrap(api.POST('/admin/users/{user_id}/broker-restore', { params: { path: { user_id: id } } })),
    onSettled: () => void client.invalidateQueries({ queryKey: ['users'] }),
  });
  const rows = pages.data?.pages.flatMap((p) => p.items) ?? [];
  const date = (iso: string) => new Date(iso).toLocaleDateString(language === 'ta' ? 'ta-IN' : 'en-IN', { timeZone: 'Asia/Kolkata' });

  function search(event: FormEvent) {
    event.preventDefault();
    setQ(draft.trim());
  }

  return (
    <div>
      <form className="filter" onSubmit={search}>
        <input aria-label={t.admin.common.search} value={draft} onChange={(e) => setDraft(e.target.value)} />
        <button type="submit">{t.admin.common.search}</button>
        <select aria-label={t.admin.field.accountType} value={type} onChange={(e) => setType(TYPES.find((x) => x === e.target.value) ?? '')}>
          <option value="">{t.admin.broker.all}</option>
          {TYPES.map((x) => (
            <option key={x} value={x}>
              {t.admin.field.accountTypes[x]}
            </option>
          ))}
        </select>
      </form>
      {decide.isError && <ErrorNotice />}
      {pages.isPending && <Loading />}
      {pages.isError && <ErrorNotice onRetry={() => void pages.refetch()} />}
      {pages.isSuccess && rows.length === 0 && <Empty>{t.common.empty}</Empty>}
      {rows.length > 0 && (
        <Table
          head={['#', t.admin.field.name, t.admin.field.phoneLast4, t.admin.field.accountType, t.admin.field.district, t.admin.field.posts, t.admin.field.created, '']}
        >
          {rows.map((u) => (
            <tr key={u.id} className={u.deleted ? 'muted' : ''}>
              <td>{u.id}</td>
              <td>{u.deleted ? t.admin.common.deleted : u.name}</td>
              <td>{u.phone_last4 ? `****${u.phone_last4}` : '—'}</td>
              <td>
                {accountTypeText(u.account_type, t)}
                {u.broker_rejected && ` · ${t.admin.broker.stopped}`}
              </td>
              <td>{u.district ?? '—'}</td>
              <td>{u.posts}</td>
              <td>{date(u.created_at)}</td>
              <td>
                {!u.deleted && u.account_type === 'broker' && (
                  <ConfirmButton
                    label={u.broker_rejected ? t.admin.broker.restore : t.admin.broker.stop}
                    className={u.broker_rejected ? '' : 'danger'}
                    disabled={decide.isPending}
                    onYes={() => decide.mutate({ id: u.id, stop: !u.broker_rejected })}
                  />
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {pages.hasNextPage && (
        <button type="button" onClick={() => void pages.fetchNextPage()}>
          {t.admin.common.loadMore}
        </button>
      )}
    </div>
  );
}
