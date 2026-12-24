import { fill } from '@maatusanthai/shared';
import { useState, type ReactNode } from 'react';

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

/** A button that asks "are you sure?" in its place, and acts only after Yes. */
export function ConfirmButton({ label, onYes, className, disabled }: { label: string; onYes: () => void; className?: string; disabled?: boolean }) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" className={className} disabled={disabled} onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  }
  const question = fill(t.admin.common.sure, { action: label });
  return (
    <div role="dialog" aria-label={question}>
      <p className="notice">{question}</p>
      <button
        type="button"
        className="primary"
        disabled={disabled}
        onClick={() => {
          setAsking(false);
          onYes();
        }}
      >
        {t.admin.common.yes}
      </button>
      <button type="button" onClick={() => setAsking(false)}>
        {t.admin.common.no}
      </button>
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
    <div className="table-scroll">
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
    </div>
  );
}
