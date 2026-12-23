import { fill } from '@maatusanthai/shared';
import type { ReactNode } from 'react';

import { useI18n } from './i18n';

export function StatusChip({ status }: { status: string }) {
  const { t } = useI18n();
  const label = (t.admin.status as Record<string, string>)[status] ?? status;
  const tone = { live: 'live', pending: 'pending', on_hold: 'onHold', sold: 'sold', draft: 'rejected', paid: 'live', failed: 'rejected', cancelled: 'onHold', refunded: 'sold' }[status] ?? 'onHold';
  return <span className={`chip status-${tone}`}>{label}</span>;
}

export function Loading() {
  const { t } = useI18n();
  return <p role="status">{t.common.loading}</p>;
}

export function ErrorNotice({ onRetry, message }: { onRetry?: () => void; message?: string }) {
  const { t } = useI18n();
  const offline = typeof navigator !== 'undefined' && !navigator.onLine;
  return (
    <div className="notice" role="alert">
      <p>{message ?? (offline ? t.common.offline : t.common.error)}</p>
      {onRetry && (
        <button type="button" onClick={onRetry}>
          {t.common.retry}
        </button>
      )}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function Hours({ hours }: { hours: number }) {
  const { t } = useI18n();
  return <>{fill(t.admin.queue.waiting, { hours: Math.round(hours) })}</>;
}

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <table className="table">
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}
