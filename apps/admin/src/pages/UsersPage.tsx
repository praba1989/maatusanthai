import { useInfiniteQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';

import { api } from '../auth';
import { Empty, ErrorNotice, Loading, Table } from '../components';
import { useI18n } from '../i18n';
import { unwrap } from '../query';

export function UsersPage() {
  const { t, language } = useI18n();
  const [draft, setDraft] = useState('');
  const [q, setQ] = useState('');
  const pages = useInfiniteQuery({
    queryKey: ['users', q],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      unwrap(api.GET('/admin/users', { params: { query: { ...(q ? { q } : {}), ...(pageParam ? { cursor: pageParam } : {}) } } })),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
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
      </form>
      {pages.isPending && <Loading />}
      {pages.isError && <ErrorNotice onRetry={() => void pages.refetch()} />}
      {pages.isSuccess && rows.length === 0 && <Empty>{t.common.empty}</Empty>}
      {rows.length > 0 && (
        <Table
          head={['#', t.admin.field.name, t.admin.field.phoneLast4, t.admin.field.accountType, t.admin.field.district, t.admin.field.posts, t.admin.field.created]}
        >
          {rows.map((u) => (
            <tr key={u.id} className={u.deleted ? 'muted' : ''}>
              <td>{u.id}</td>
              <td>{u.deleted ? t.admin.common.deleted : u.name}</td>
              <td>{u.phone_last4 ? `****${u.phone_last4}` : '—'}</td>
              <td>{u.account_type}</td>
              <td>{u.district ?? '—'}</td>
              <td>{u.posts}</td>
              <td>{date(u.created_at)}</td>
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
