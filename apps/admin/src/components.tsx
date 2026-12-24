import { fill } from '@maatusanthai/shared';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { useI18n } from './i18n';
import { Icon } from './icons';
import type { PagerState } from './paging';

export function StatusChip({ status }: { status: string }) {
  const { t } = useI18n();
  const label = (t.admin.status as Record<string, string>)[status] ?? status;
  const tone = { live: 'live', pending: 'pending', on_hold: 'onHold', sold: 'sold', draft: 'onHold', unfinished: 'onHold', rejected: 'rejected', private: 'sold', paid: 'live', failed: 'rejected', cancelled: 'onHold', refunded: 'sold' }[status] ?? 'onHold';
  return <span className={`chip status-${tone}`}>{label}</span>;
}

export function Loading() {
  const { t } = useI18n();
  return (
    <p role="status" className="empty">
      {t.common.loading}
    </p>
  );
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

interface ModalProps {
  label: string;
  onClose: () => void;
  /** A panel on the right side, for long content. */
  side?: boolean;
  /** Enter presses the main button at once. */
  enterAccepts?: boolean;
  children: ReactNode;
}

/** A window over the page. Escape closes it. */
export function Modal({ label, onClose, side = false, enterAccepts = false, children }: ModalProps) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    // The test browser has no showModal.
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    const main = enterAccepts ? dialog.querySelector<HTMLElement>('button.primary') : null;
    (main ?? dialog).focus();
  }, [enterAccepts]);
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className={side ? 'modal side' : 'modal'}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-body">
        {side && (
          <header className="modal-head">
            <h2>{label}</h2>
            <button type="button" className="icon-button" aria-label={t.admin.common.close} onClick={onClose}>
              <Icon name="close" />
            </button>
          </header>
        )}
        {children}
      </div>
    </dialog>
  );
}

/** A button that asks "are you sure?" first, and acts only after Yes. */
export function ConfirmButton({ label, onYes, className, disabled }: { label: string; onYes: () => void; className?: string; disabled?: boolean }) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  const question = fill(t.admin.common.sure, { action: label });
  return (
    <>
      <button type="button" className={className} disabled={disabled} onClick={() => setAsking(true)}>
        {label}
      </button>
      {asking && (
        <Modal label={question} onClose={() => setAsking(false)}>
          <p className="question">{question}</p>
          <div className="actions">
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
        </Modal>
      )}
    </>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function Hours({ hours }: { hours: number }) {
  const { t } = useI18n();
  return <>{fill(t.admin.queue.waiting, { hours: Math.round(hours) })}</>;
}

export function ActiveChip({ active }: { active: boolean }) {
  const { t } = useI18n();
  return <span className={`chip status-${active ? 'live' : 'onHold'}`}>{active ? t.admin.common.yes : t.admin.common.no}</span>;
}

function Pager({ pager }: { pager: PagerState }) {
  const { t } = useI18n();
  return (
    <div className="pager">
      <span aria-live="polite">{fill(t.admin.common.page, { page: pager.page })}</span>
      <button type="button" className="icon-button" aria-label={t.admin.common.previousPage} disabled={!pager.hasPrevious} onClick={pager.previous}>
        <Icon name="previous" />
      </button>
      <button type="button" className="icon-button" aria-label={t.admin.common.nextPage} disabled={!pager.hasNext || pager.busy} onClick={pager.next}>
        <Icon name="next" />
      </button>
    </div>
  );
}

/** The bar above a table: a title or filters on the left, the page buttons on the right. */
export function TableBar({ children, pager }: { children?: ReactNode; pager?: PagerState }) {
  return (
    <div className="table-bar">
      <div className="table-bar-left">{children}</div>
      {pager && <Pager pager={pager} />}
    </div>
  );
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
