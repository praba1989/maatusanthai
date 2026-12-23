import { useQuery } from '@tanstack/react-query';

import { api } from '../auth';
import { ErrorNotice, Loading } from '../components';
import { useI18n } from '../i18n';
import { unwrap } from '../query';

export function DashboardPage() {
  const { t } = useI18n();
  const d = t.admin.dashboard;
  const query = useQuery({ queryKey: ['dashboard'], queryFn: () => unwrap(api.GET('/admin/dashboard')), refetchInterval: 60_000 });
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorNotice onRetry={() => void query.refetch()} />;
  const v = query.data;
  const tiles: [string, string | number][] = [
    [d.pendingPosts, v.pending_posts],
    [d.pendingEdits, v.pending_edits],
    [d.oldest, v.oldest_waiting_hours ?? '—'],
    [d.live, v.live_posts],
    [d.onHold, v.on_hold_posts],
    [d.users, v.users],
    [d.reports, v.open_reports],
    [d.payments, v.payments_on ? d.on : d.off],
  ];
  return (
    <div className="tiles">
      {tiles.map(([label, value]) => (
        <div key={label} className="card tile">
          <span>{label}</span>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  );
}
