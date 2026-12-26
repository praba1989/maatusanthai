import { formatRupees, type ApiComponents } from '@maatusanthai/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { api } from '../auth';
import { Empty, ErrorNotice, Loading, Modal, StatusChip, Table, TableBar } from '../components';
import { DateFilter } from '../DateFilter';
import { rangeQuery, useDateRange } from '../dateRange';
import { useI18n } from '../i18n';
import { MessageButton } from '../MessageButton';
import { PAGE_SIZE, useCursorPages } from '../paging';
import { unwrap } from '../query';
import { SearchBox, useSearch } from '../search';
import { ListingDetail } from './QueuePage';

const STATUSES = ['', 'pending', 'awaiting_plan', 'live', 'on_hold', 'sold', 'removed', 'closed', 'rejected', 'unfinished', 'private'] as const;
const REMOVABLE = new Set(['draft', 'pending', 'awaiting_plan', 'live', 'on_hold']);

/** "Draft" alone says too little: the post is unfinished, was rejected, or is a broker's own record. */
function labelFor(row: ApiComponents['schemas']['ListingRow']): string {
  if (row.status !== 'draft') return row.status;
  if (row.is_private) return 'private';
  return row.rejection_en ? 'rejected' : 'unfinished';
}

export function ListingsPage() {
  const { t, language } = useI18n();
  const client = useQueryClient();
  const dates = useDateRange();
  const search = useSearch();
  const date = (iso: string) => new Date(iso).toLocaleDateString(language === 'ta' ? 'ta-IN' : 'en-IN', { timeZone: 'Asia/Kolkata' });
  const [status, setStatus] = useState<string>('');
  const [open, setOpen] = useState<number | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const [note, setNote] = useState('');

  const pages = useInfiniteQuery({
    queryKey: ['listings', search.term, status, dates.range.start, dates.range.end],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/admin/listings', {
          params: { query: { limit: PAGE_SIZE, ...rangeQuery(dates.range), ...(search.term ? { q: search.term } : {}), ...(status ? { status } : {}), ...(pageParam ? { cursor: pageParam } : {}) } },
        }),
      ),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
  const detail = useQuery({
    queryKey: ['listing', open],
    queryFn: () => unwrap(api.GET('/admin/listings/{listing_id}', { params: { path: { listing_id: open ?? 0 } } })),
    enabled: open !== null,
  });
  const remove = useMutation({
    mutationFn: (id: number) =>
      unwrap(api.POST('/admin/listings/{listing_id}/remove', { params: { path: { listing_id: id } }, body: { note: note.trim() } })),
    onSuccess: () => setRemoving(null),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['listings'] });
      void client.invalidateQueries({ queryKey: ['listing'] });
    },
  });

  const { rows, pager } = useCursorPages(pages, `${status}|${dates.range.start}|${dates.range.end}|${search.term}`);
  return (
    <div className="panel">
      <TableBar pager={pager}>
        <SearchBox search={search} hint={t.admin.search.posts} />
      <label className="filter">
        {t.admin.field.status}
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s ? (t.admin.status as Record<string, string>)[s] : t.admin.common.all}
            </option>
          ))}
        </select>
      </label>
      <DateFilter value={dates} />
      </TableBar>
      {pages.isPending && <Loading />}
      {pages.isError && <ErrorNotice onRetry={() => void pages.refetch()} />}
      {pages.isSuccess && rows.length === 0 && <Empty>{search.term ? t.admin.search.nothing : t.common.empty}</Empty>}
      {rows.length > 0 && (
        <Table head={['#', t.admin.field.animal, t.admin.field.district, t.admin.field.price, t.admin.queue.seller, t.admin.field.date, t.admin.field.status, '']}>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="muted">#{r.id}</td>
              <td><strong>{r.animal_type}</strong></td>
              <td>{r.district ?? '—'}</td>
              <td>{r.price_paise ? formatRupees(r.price_paise) : '—'}</td>
              <td>{r.seller_name || '—'}</td>
              <td>{date(r.created_at)}</td>
              <td>
                <StatusChip status={labelFor(r)} />
                {r.is_private && r.status !== 'draft' && <> <StatusChip status="private" /></>}
                {labelFor(r) === 'rejected' && <small className="reason">{language === 'ta' ? r.rejection_ta : r.rejection_en}</small>}
              </td>
              <td className="row-actions">
                <button type="button" onClick={() => setOpen(r.id)}>
                  {t.admin.queue.open}
                </button>
                <MessageButton userId={r.seller_id} name={r.seller_name} language={r.seller_language} listingId={r.id} />
                {REMOVABLE.has(r.status) && (
                  <button type="button" className="danger" disabled={remove.isPending} onClick={() => { setNote(''); setRemoving(r.id); }}>
                    {t.admin.queue.remove}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {removing !== null && (
        <Modal label={t.admin.queue.removeConfirm} onClose={() => setRemoving(null)}>
          <p className="question">
            #{removing}: {t.admin.queue.removeConfirm}
          </p>
          <label>
            {t.admin.queue.removeNote}
            <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="actions">
          <button type="button" className="danger" disabled={remove.isPending} onClick={() => remove.mutate(removing)}>
            {t.admin.common.yes}
          </button>
          <button type="button" onClick={() => setRemoving(null)}>
            {t.admin.common.no}
          </button>
          </div>
          {remove.isError && <ErrorNotice />}
        </Modal>
      )}
      {open !== null && (
        <Modal side label={`${t.admin.field.animal} #${open}`} onClose={() => setOpen(null)}>
          {detail.isPending && <Loading />}
          {detail.isError && <ErrorNotice onRetry={() => void detail.refetch()} />}
          {detail.data && <ListingDetail listing={detail.data} />}
        </Modal>
      )}
    </div>
  );
}
