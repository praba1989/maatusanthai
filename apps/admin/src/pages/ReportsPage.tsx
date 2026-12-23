import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '../auth';
import { Empty, ErrorNotice, Loading, StatusChip, Table } from '../components';
import { useI18n } from '../i18n';
import { unwrap } from '../query';

export function ReportsPage() {
  const { t, language } = useI18n();
  const client = useQueryClient();
  const reports = useQuery({
    queryKey: ['reports'],
    queryFn: () => unwrap(api.GET('/admin/reports', { params: { query: {} } })),
  });
  const refresh = () => void client.invalidateQueries({ queryKey: ['reports'] });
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
  if (reports.isPending) return <Loading />;
  if (reports.isError) return <ErrorNotice onRetry={() => void reports.refetch()} />;
  const rows = reports.data.items;
  if (rows.length === 0) return <Empty>{t.admin.reports.empty}</Empty>;
  const reasonText = (code: string) => (t.admin.reports.reasons as Record<string, string>)[code] ?? code;
  const date = (iso: string) => new Date(iso).toLocaleString(language === 'ta' ? 'ta-IN' : 'en-IN', { timeZone: 'Asia/Kolkata' });
  const busy = resolve.isPending || giveBack.isPending;
  return (
    <Table head={[t.admin.field.time, '#', t.admin.field.status, t.admin.reports.reason, '']}>
      {rows.map((r) => (
        <tr key={r.id}>
          <td>{date(r.created_at)}</td>
          <td>{r.listing_id}</td>
          <td>
            <StatusChip status={r.listing_status} />
          </td>
          <td>
            {reasonText(r.reason)}
            {r.note && <small> · {r.note}</small>}
          </td>
          <td>
            <button type="button" disabled={busy} onClick={() => resolve.mutate({ id: r.id, status: 'actioned' })}>
              {t.admin.reports.actioned}
            </button>
            <button type="button" disabled={busy} onClick={() => resolve.mutate({ id: r.id, status: 'dismissed' })}>
              {t.admin.reports.dismiss}
            </button>
            {r.unlock_id !== null && (r.reason === 'wrong_number' || r.reason === 'sold') && (
              <button
                type="button"
                className="danger"
                disabled={busy}
                onClick={() =>
                  r.unlock_id !== null &&
                  giveBack.mutate({ unlockId: r.unlock_id, reason: r.reason === 'sold' ? 'already_sold' : 'wrong_number' })
                }
              >
                {t.admin.reports.returnContact}
              </button>
            )}
          </td>
        </tr>
      ))}
    </Table>
  );
}
