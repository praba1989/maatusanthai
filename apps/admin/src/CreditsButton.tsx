import { fill, formatRupees } from '@maatusanthai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { api, useAuth } from './auth';
import { ConfirmButton, Empty, ErrorNotice, Loading, Modal, StatusChip, Table } from './components';
import { useI18n } from './i18n';
import { unwrap } from './query';

type Kind = 'post' | 'contact';
const MOST = 1000;

/** A user's plans, balances and opened contacts. Super admins only; the API checks this too. */
export function CreditsButton({ userId, name }: { userId: number; name: string }) {
  const { t } = useI18n();
  const { staff } = useAuth();
  const [open, setOpen] = useState(false);
  if (staff?.role !== 'super_admin') return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        {t.admin.credits.show}
      </button>
      {open && (
        <Modal side label={fill(t.admin.credits.title, { name: name || `#${userId}` })} onClose={() => setOpen(false)}>
          <UserCredits userId={userId} />
        </Modal>
      )}
    </>
  );
}

function UserCredits({ userId }: { userId: number }) {
  const { t, language } = useI18n();
  const c = t.admin.credits;
  const client = useQueryClient();
  const key = ['credits', userId];
  const query = useQuery({ queryKey: key, queryFn: () => unwrap(api.GET('/admin/users/{user_id}/credits', { params: { path: { user_id: userId } } })) });
  const refresh = () => {
    void client.invalidateQueries({ queryKey: key });
    void client.invalidateQueries({ queryKey: ['users'] });
  };
  const save = useMutation({
    mutationFn: (body: { kind: Kind; balance: number }) => unwrap(api.POST('/admin/users/{user_id}/credits', { params: { path: { user_id: userId } }, body })),
    onSettled: refresh,
  });
  const close = useMutation({
    mutationFn: (unlockId: number) => unwrap(api.POST('/admin/unlocks/{unlock_id}/return', { params: { path: { unlock_id: unlockId } }, body: { reason: 'admin' } })),
    onSettled: refresh,
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorNotice onRetry={() => void query.refetch()} />;
  const d = query.data;
  const when = (iso: string) => new Date(iso).toLocaleString(language === 'ta' ? 'ta-IN' : 'en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
  const kinds: Record<string, string> = { post: c.posts, contact: c.contacts };
  return (
    <>
      <p className="hint">{d.payments_on ? t.admin.plans.paymentsOn : t.admin.plans.paymentsOff}</p>
      {(save.isError || close.isError) && <ErrorNotice />}
      {[{ kind: 'contact' as const, left: d.contacts_left }, { kind: 'post' as const, left: d.posts_left }].map(({ kind, left }) => (
        <Balance key={`${kind}-${left}`} label={kind === 'post' ? c.posts : c.contacts} left={left} busy={save.isPending} onSave={(balance) => save.mutate({ kind, balance })} />
      ))}

      <h3>{c.plans}</h3>
      {d.plans.length === 0 ? (
        <Empty>{c.noPlans}</Empty>
      ) : (
        <Table head={[t.admin.field.name, t.admin.plans.price, t.admin.plans.quantity, t.admin.field.status, t.admin.field.time]}>
          {d.plans.map((p) => (
            <tr key={p.order_id}>
              <td>{language === 'ta' ? p.name_ta : p.name_en}</td>
              <td>{formatRupees(p.amount_paise)}</td>
              <td>{p.quantity} {p.audience === 'seller' ? c.posts : c.contacts}</td>
              <td><StatusChip status={p.status} />{p.is_test && ` ${t.admin.plans.test}`}</td>
              <td>{when(p.created_at)}</td>
            </tr>
          ))}
        </Table>
      )}

      <h3>{c.opened}</h3>
      <p className="hint">{c.openedHint}</p>
      {d.opened.length === 0 ? (
        <Empty>{c.noOpened}</Empty>
      ) : (
        <Table head={[t.admin.field.name, t.admin.field.time, '', '']}>
          {d.opened.map((o) => (
            <tr key={o.unlock_id}>
              <td>{o.seller_name || '—'} <span className="muted">#{o.seller_id}</span></td>
              <td>{when(o.created_at)}</td>
              <td>{o.paid ? c.usedOne : c.wasFree}</td>
              <td><ConfirmButton label={o.paid ? c.closePaid : c.close} className="danger" disabled={close.isPending} onYes={() => close.mutate(o.unlock_id)} /></td>
            </tr>
          ))}
        </Table>
      )}

      <h3>{c.history}</h3>
      {d.changes.length === 0 ? (
        <Empty>{t.common.empty}</Empty>
      ) : (
        <Table head={[t.admin.field.time, '', c.change, c.left]}>
          {d.changes.map((x) => (
            <tr key={x.id}>
              <td>{when(x.created_at)}</td>
              <td>{(c.reasons as Record<string, string>)[x.reason] ?? x.reason}</td>
              <td>{x.delta > 0 ? `+${x.delta}` : x.delta} {kinds[x.kind]}</td>
              <td>{x.balance_after}</td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}

function Balance({ label, left, busy, onSave }: { label: string; left: number; busy: boolean; onSave: (balance: number) => void }) {
  const { t } = useI18n();
  const c = t.admin.credits;
  const [value, setValue] = useState(String(left));
  const next = /^\d+$/.test(value) ? Number(value) : -1;
  const wrong = next < 0 || next > MOST;
  return (
    <div className="inline-form">
      <label>
        {fill(c.leftOf, { what: label })}
        <input type="number" min={0} max={MOST} value={value} onChange={(e) => setValue(e.target.value)} />
      </label>
      <ConfirmButton label={fill(c.setTo, { what: label, from: left, to: wrong ? '…' : next })} disabled={busy || wrong || next === left} onYes={() => onSave(next)} />
    </div>
  );
}
