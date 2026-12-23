import { useInfiniteQuery } from '@tanstack/react-query';

import { api } from '../auth';
import { Empty, ErrorNotice, Loading, Table } from '../components';
import { useI18n } from '../i18n';
import { unwrap } from '../query';

export function AuditLogPage() {
  const { t, language } = useI18n();
  const pages = useInfiniteQuery({
    queryKey: ['audit'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      unwrap(api.GET('/admin/audit-logs', { params: { query: pageParam ? { cursor: pageParam } : {} } })),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
  const rows = pages.data?.pages.flatMap((p) => p.items) ?? [];
  const time = (iso: string) =>
    new Date(iso).toLocaleString(language === 'ta' ? 'ta-IN' : 'en-IN', { timeZone: 'Asia/Kolkata' });
  return (
    <div>
      {pages.isPending && <Loading />}
      {pages.isError && <ErrorNotice onRetry={() => void pages.refetch()} />}
      {pages.isSuccess && rows.length === 0 && <Empty>{t.common.empty}</Empty>}
      {rows.length > 0 && (
        <Table head={[t.admin.field.time, 'Staff', t.admin.field.action, t.admin.field.target]}>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{time(r.created_at)}</td>
              <td>{r.staff_id ?? '—'}</td>
              <td>{r.action}</td>
              <td>
                {r.target_type} {r.target_id}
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
