import { formatRupees } from '@maatusanthai/shared';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';

import { api } from '../auth';
import { ErrorNotice, Loading } from '../components';
import { DateFilter } from '../DateFilter';
import { rangeQuery, useDateRange } from '../dateRange';
import { useI18n } from '../i18n';
import { Icon, type IconName } from '../icons';
import { unwrap } from '../query';

interface TileProps {
  label: string;
  value: string | number;
  icon: IconName;
  /** The page that lists these things. */
  to?: string;
  tone?: 'good' | 'calm';
}

function Tile({ label, value, icon, to, tone = 'calm' }: TileProps) {
  const inside = (
    <>
      <span className="tile-icon">
        <Icon name={icon} />
      </span>
      <strong>{value}</strong>
      <span>{label}</span>
    </>
  );
  const className = `card tile ${tone}`;
  return to ? (
    <Link to={to} className={className}>
      {inside}
    </Link>
  ) : (
    <div className={className}>{inside}</div>
  );
}

/** All counts since the start, or only those of the chosen dates. */
export function DashboardPage() {
  const { t } = useI18n();
  const p = t.admin.dashboard;
  const dates = useDateRange();
  const { name, start, end } = dates.range;
  const query = useQuery({
    queryKey: ['metrics', start, end],
    queryFn: () => unwrap(api.GET('/admin/metrics', { params: { query: rangeQuery(dates.range) } })),
    refetchInterval: 60_000,
  });
  const v = query.data;
  // The lists open with the same dates.
  const search = name === 'custom' ? `?range=custom&start=${start}&end=${end}` : `?range=${name}`;
  return (
    <section>
      <div className="section-head">
        <h2>{p.title}</h2>
        <DateFilter value={dates} />
      </div>
      {query.isPending && <Loading />}
      {query.isError && <ErrorNotice onRetry={() => void query.refetch()} />}
      {v && (
        <div className="tiles">
          <Tile label={p.users} value={v.new_users} icon="users" to={`/users${search}`} tone="good" />
          <Tile label={p.sent} value={v.posts_sent} icon="queue" />
          <Tile label={p.approved} value={v.posts_approved} icon="listings" tone="good" />
          <Tile label={p.rejected} value={v.posts_rejected} icon="close" />
          <Tile label={p.sold} value={v.posts_sold} icon="staff" tone="good" />
          <Tile label={p.contacts} value={v.contacts} icon="users" />
          <Tile label={p.enquiries} value={v.enquiries} icon="edit" />
          <Tile label={p.reports} value={v.reports} icon="reports" />
          {v.income_paise !== null && <Tile label={p.income} value={formatRupees(v.income_paise)} icon="plans" to={`/plans${search}`} tone="good" />}
        </div>
      )}
    </section>
  );
}
