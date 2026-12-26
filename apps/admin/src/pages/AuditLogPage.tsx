import { useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { api } from '../auth';
import { Empty, ErrorNotice, Loading, Table, TableBar } from '../components';
import { DateFilter } from '../DateFilter';
import { rangeQuery, useDateRange } from '../dateRange';
import { useI18n } from '../i18n';
import { PAGE_SIZE, useCursorPages } from '../paging';
import { unwrap } from '../query';
import { SearchBox, useSearch } from '../search';

export function AuditLogPage() {
  const { t, language } = useI18n();
  const dates = useDateRange();
  const search = useSearch();
  const pages = useInfiniteQuery({
    queryKey: ['audit', search.term, dates.range.start, dates.range.end],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      unwrap(api.GET('/admin/audit-logs', { params: { query: { limit: PAGE_SIZE, ...rangeQuery(dates.range), ...(search.term ? { q: search.term } : {}), ...(pageParam ? { cursor: pageParam } : {}) } } })),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
  const staff = useQuery({ queryKey: ['staff'], queryFn: () => unwrap(api.GET('/admin/staff')) });
  const staffName = (id: number | null) => (id === null ? '—' : (staff.data?.find((s) => s.id === id)?.name ?? `#${id}`));
  const { rows, pager } = useCursorPages(pages, `${dates.range.start}|${dates.range.end}|${search.term}`);
  const time = (iso: string) =>
    new Date(iso).toLocaleString(language === 'ta' ? 'ta-IN' : 'en-IN', { timeZone: 'Asia/Kolkata' });
  return (
    <div className="panel">
      <TableBar pager={pager}>
        <SearchBox search={search} hint={t.admin.search.auditLog} />
        <DateFilter value={dates} />
      </TableBar>
      {pages.isPending && <Loading />}
      {pages.isError && <ErrorNotice onRetry={() => void pages.refetch()} />}
      {pages.isSuccess && rows.length === 0 && <Empty>{search.term ? t.admin.search.nothing : t.common.empty}</Empty>}
      {rows.length > 0 && (
        <Table head={[t.admin.field.time, t.admin.nav.staff, t.admin.field.action, t.admin.field.target]}>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{time(r.created_at)}</td>
              <td><strong>{staffName(r.staff_id)}</strong></td>
              <td><code>{r.action}</code></td>
              <td>
                {r.target_type} {r.target_id}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}
