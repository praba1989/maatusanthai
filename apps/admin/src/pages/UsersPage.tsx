import type { Messages } from '@maatusanthai/shared';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { api } from '../auth';
import { ContactButton } from '../ContactButton';
import { UserDetailsButton } from '../UserDetailsButton';
import { ConfirmButton, Empty, ErrorNotice, Loading, Table, TableBar } from '../components';
import { DateFilter } from '../DateFilter';
import { rangeQuery, useDateRange } from '../dateRange';
import { useI18n } from '../i18n';
import { MessageButton } from '../MessageButton';
import { PAGE_SIZE, useCursorPages } from '../paging';
import { unwrap } from '../query';
import { SearchBox, useSearch } from '../search';

export function accountTypeText(code: string, t: Messages): string {
  return (t.admin.field.accountTypes as Record<string, string>)[code] ?? code;
}

type AccountType = 'farmer' | 'trader' | 'broker';
const TYPES: AccountType[] = ['farmer', 'trader', 'broker'];

export function UsersPage() {
  const client = useQueryClient();
  const [type, setType] = useState<AccountType | ''>('');
  const { t, language } = useI18n();
  const dates = useDateRange();
  const search = useSearch();
  const q = search.term;
  const pages = useInfiniteQuery({
    queryKey: ['users', q, type, dates.range.start, dates.range.end],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      unwrap(api.GET('/admin/users', { params: { query: { limit: PAGE_SIZE, ...rangeQuery(dates.range), ...(q ? { q } : {}), ...(type ? { account_type: type } : {}), ...(pageParam ? { cursor: pageParam } : {}) } } })),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
  const decide = useMutation({
    mutationFn: ({ id, stop }: { id: number; stop: boolean }) =>
      stop
        ? unwrap(api.POST('/admin/users/{user_id}/broker-reject', { params: { path: { user_id: id } } }))
        : unwrap(api.POST('/admin/users/{user_id}/broker-restore', { params: { path: { user_id: id } } })),
    onSettled: () => void client.invalidateQueries({ queryKey: ['users'] }),
  });
  const { rows, pager } = useCursorPages(pages, `${type}|${q}|${dates.range.start}|${dates.range.end}`);
  const date = (iso: string) => new Date(iso).toLocaleDateString(language === 'ta' ? 'ta-IN' : 'en-IN', { timeZone: 'Asia/Kolkata' });

  return (
    <div className="panel">
      <TableBar pager={pager}>
      <div className="filter">
        <SearchBox search={search} hint={t.admin.search.users} />
        <select aria-label={t.admin.field.accountType} value={type} onChange={(e) => setType(TYPES.find((x) => x === e.target.value) ?? '')}>
          <option value="">{t.admin.broker.all}</option>
          {TYPES.map((x) => (
            <option key={x} value={x}>
              {t.admin.field.accountTypes[x]}
            </option>
          ))}
        </select>
      </div>
      <DateFilter value={dates} />
      </TableBar>
      {decide.isError && <ErrorNotice />}
      {pages.isPending && <Loading />}
      {pages.isError && <ErrorNotice onRetry={() => void pages.refetch()} />}
      {pages.isSuccess && rows.length === 0 && <Empty>{q ? t.admin.search.nothing : t.common.empty}</Empty>}
      {rows.length > 0 && (
        <Table
          head={['#', t.admin.field.name, t.admin.field.phoneLast4, t.admin.field.accountType, t.admin.field.district, t.admin.field.posts, t.admin.credits.column, t.admin.field.created, '']}
        >
          {rows.map((u) => (
            <tr key={u.id} className={u.deleted ? 'muted' : ''}>
              <td className="muted">#{u.id}</td>
              <td><strong>{u.deleted ? t.admin.common.deleted : u.name}</strong></td>
              <td>{u.phone_last4 ? `****${u.phone_last4}` : '—'}</td>
              <td>
                {accountTypeText(u.account_type, t)}
                {u.broker_rejected && <> <span className="chip status-rejected">{t.admin.broker.stopped}</span></>}
              </td>
              <td>{u.district ?? '—'}</td>
              <td>{u.posts}</td>
              <td>{u.contacts_left} / {u.posts_left}</td>
              <td>{date(u.created_at)}</td>
              <td className="row-actions">
                {!u.deleted && <UserDetailsButton user={u} accountType={accountTypeText(u.account_type, t)} />}
                {!u.deleted && <MessageButton userId={u.id} name={u.name} language={u.language} />}
                {!u.deleted && <ContactButton userId={u.id} />}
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
    </div>
  );
}
