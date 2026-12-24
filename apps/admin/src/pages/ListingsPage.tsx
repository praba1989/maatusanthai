import { formatRupees } from '@maatusanthai/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { api } from '../auth';
import { Empty, ErrorNotice, Loading, StatusChip, Table } from '../components';
import { useI18n } from '../i18n';
import { unwrap } from '../query';
import { showOnScreen } from '../scroll';
import { ListingDetail } from './QueuePage';

const STATUSES = ['', 'pending', 'awaiting_plan', 'live', 'on_hold', 'sold', 'draft', 'removed', 'closed'] as const;
const REMOVABLE = new Set(['draft', 'pending', 'awaiting_plan', 'live', 'on_hold']);

export function ListingsPage() {
  const { t } = useI18n();
  const client = useQueryClient();
  const [status, setStatus] = useState<string>('');
  const [open, setOpen] = useState<number | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const [note, setNote] = useState('');

  const pages = useInfiniteQuery({
    queryKey: ['listings', status],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/admin/listings', {
          params: { query: { ...(status ? { status } : {}), ...(pageParam ? { cursor: pageParam } : {}) } },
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

  const rows = pages.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div>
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
      {pages.isPending && <Loading />}
      {pages.isError && <ErrorNotice onRetry={() => void pages.refetch()} />}
      {pages.isSuccess && rows.length === 0 && <Empty>{t.common.empty}</Empty>}
      {rows.length > 0 && (
        <Table head={['#', t.admin.field.animal, t.admin.field.district, t.admin.field.price, t.admin.field.status, '']}>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.id}</td>
              <td>{r.animal_type}</td>
              <td>{r.district ?? '—'}</td>
              <td>{r.price_paise ? formatRupees(r.price_paise) : '—'}</td>
              <td>
                <StatusChip status={r.status} />
              </td>
              <td>
                <button type="button" onClick={() => setOpen(open === r.id ? null : r.id)}>
                  {t.admin.queue.open}
                </button>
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
      {pages.hasNextPage && (
        <button type="button" onClick={() => void pages.fetchNextPage()}>
          {t.admin.common.loadMore}
        </button>
      )}
      {removing !== null && (
        <div className="card" role="dialog" aria-label={t.admin.queue.removeConfirm} ref={showOnScreen}>
          <p className="notice">
            #{removing}: {t.admin.queue.removeConfirm}
          </p>
          <label>
            {t.admin.queue.removeNote}
            <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button type="button" className="danger" disabled={remove.isPending} onClick={() => remove.mutate(removing)}>
            {t.admin.common.yes}
          </button>
          <button type="button" onClick={() => setRemoving(null)}>
            {t.admin.common.no}
          </button>
          {remove.isError && <ErrorNotice />}
        </div>
      )}
      {open !== null && detail.data && (
        <div className="card" ref={showOnScreen}>
          <ListingDetail listing={detail.data} />
        </div>
      )}
    </div>
  );
}
