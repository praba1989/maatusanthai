import { useQuery } from '@tanstack/react-query';

import { getHealth, type ServiceName } from '../api';
import { useI18n } from '../i18n';

const services: readonly ServiceName[] = ['database', 'redis', 'storage'];

export function StatusPage() {
  const { t } = useI18n();
  const health = useQuery({ queryKey: ['health'], queryFn: getHealth, refetchInterval: 15_000 });

  if (health.isPending) return <p role="status">{t.common.loading}</p>;

  if (health.isError) {
    const offline = typeof navigator !== 'undefined' && !navigator.onLine;
    return (
      <div className="notice" role="alert">
        <p>{offline ? t.common.offline : t.common.error}</p>
        <button type="button" onClick={() => void health.refetch()}>
          {t.common.retry}
        </button>
      </div>
    );
  }

  return (
    <section>
      <h2>{t.admin.serviceStatus}</h2>
      <ul className="status-list">
        {services.map((name) => {
          const ok = health.data.services[name];
          return (
            <li key={name} className="status-row">
              <span>{t.admin.service[name]}</span>
              <span className={`chip ${ok ? 'ok' : 'down'}`}>{ok ? t.admin.working : t.admin.down}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
