import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import { api } from '../auth';
import { ConfirmButton, Empty, ErrorNotice, Loading, StatusChip, Table, TableBar } from '../components';
import { DateFilter } from '../DateFilter';
import { rangeQuery, useDateRange } from '../dateRange';
import { useI18n } from '../i18n';
import { useCursorPages } from '../paging';
import { unwrap } from '../query';
import { SearchBox, useSearch } from '../search';

export function ReportsPage() {
  const { t, language } = useI18n();
  const client = useQueryClient();
  const dates = useDateRange();
  const search = useSearch();
  const reports = useInfiniteQuery({
    queryKey: ['reports', search.term, dates.range.start, dates.range.end],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => unwrap(api.GET('/admin/reports', { params: { query: { ...rangeQuery(dates.range), ...(search.term ? { q: search.term } : {}), ...(pageParam ? { cursor: pageParam } : {}) } } })),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
  const { rows, pager } = useCursorPages(reports, `${dates.range.start}|${dates.range.end}|${search.term}`);
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['reports'] });
    void client.invalidateQueries({ queryKey: ['dashboard'] });
  };
  const resolve = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 'actioned' | 'dismissed' }) =>
      unwrap(api.POST('/admin/reports/{report_id}/resolve', { params: { path: { report_id: id } }, body: { status } })),
    onSettled: refresh,
  });
  const giveBack = useMutation({
    mutationFn: ({ unlockId, reason }: { unlockId: number; reason: 'wrong_number' | 'already_sold' }) =>
      unwrap(api.POST('/admin/unlocks/{unlock_id}/return', { params: { path: { unlock_id: unlockId } }, body: { reason } })),
    onSettled: refresh,
  });
  const reasonText = (code: string) => (t.admin.reports.reasons as Record<string, string>)[code] ?? code;
  const date = (iso: string) => new Date(iso).toLocaleString(language === 'ta' ? 'ta-IN' : 'en-IN', { timeZone: 'Asia/Kolkata' });
  const busy = resolve.isPending || giveBack.isPending;
  return (
    <div className="panel">
      <TableBar pager={pager}>
        <SearchBox search={search} hint={t.admin.search.reports} />
        <DateFilter value={dates} />
      </TableBar>
      {reports.isPending && <Loading />}
      {reports.isError && <ErrorNotice onRetry={() => void reports.refetch()} />}
      {reports.isSuccess && rows.length === 0 && <Empty>{search.term ? t.admin.search.nothing : t.admin.reports.empty}</Empty>}
      {(resolve.isError || giveBack.isError) && <ErrorNotice />}
      {rows.length > 0 && (
      <Table head={[t.admin.field.time, '#', t.admin.field.status, t.admin.reports.reason, '']}>
      {rows.map((r) => (
        <tr key={r.id}>
          <td>{date(r.created_at)}</td>
          <td className="muted">#{r.listing_id}</td>
          <td>
            <StatusChip status={r.listing_status} />
          </td>
          <td>
            <strong>{reasonText(r.reason)}</strong>
            {r.note && <small> · {r.note}</small>}
          </td>
          <td className="row-actions">
            <ConfirmButton label={t.admin.reports.actioned} disabled={busy} onYes={() => resolve.mutate({ id: r.id, status: 'actioned' })} />
            <ConfirmButton label={t.admin.reports.dismiss} disabled={busy} onYes={() => resolve.mutate({ id: r.id, status: 'dismissed' })} />
            {r.unlock_id !== null && (r.reason === 'wrong_number' || r.reason === 'sold') && (
              <ConfirmButton
                label={t.admin.reports.returnContact}
                className="danger"
                disabled={busy}
                onYes={() =>
                  r.unlock_id !== null &&
                  giveBack.mutate({ unlockId: r.unlock_id, reason: r.reason === 'sold' ? 'already_sold' : 'wrong_number' })
                }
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
