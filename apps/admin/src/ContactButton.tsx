import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { api, useAuth } from './auth';
import { ErrorNotice, Loading, Modal } from './components';
import { useI18n } from './i18n';
import { unwrap } from './query';

/** Shows a user's full contact details. Super admins only; the API checks this and writes it to the audit log. */
export function ContactButton({ userId }: { userId: number }) {
  const { t } = useI18n();
  const { staff } = useAuth();
  const [open, setOpen] = useState(false);
  const contact = useQuery({
    queryKey: ['contact', userId],
    queryFn: () => unwrap(api.GET('/admin/users/{user_id}/contact', { params: { path: { user_id: userId } } })),
    enabled: open,
    staleTime: Infinity, // one look, one line in the audit log
    gcTime: 0, // the number is not kept after the window closes
  });
  if (staff?.role !== 'super_admin') return null;
  const c = contact.data;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        {t.admin.contact.show}
      </button>
      {open && (
        <Modal label={t.admin.contact.title} onClose={() => setOpen(false)}>
          <h2>{t.admin.contact.title}</h2>
          {contact.isPending && <Loading />}
          {contact.isError && <ErrorNotice onRetry={() => void contact.refetch()} />}
          {c && (
            <dl className="facts">
              <dt>{t.admin.field.name}</dt>
              <dd>{c.name || '—'}</dd>
              <dt>{t.admin.contact.phone}</dt>
              <dd>
                <a href={`tel:${c.phone}`}>{c.phone}</a>
              </dd>
              <dt>{t.admin.contact.secondPhone}</dt>
              <dd>{c.alternate_phone ? <a href={`tel:${c.alternate_phone}`}>{c.alternate_phone}</a> : '—'}</dd>
              <dt>{t.admin.field.location}</dt>
              <dd>{[c.village, c.taluk, c.district].filter((name, i, all) => name && name !== all[i - 1]).join(', ') || '—'}</dd>
            </dl>
          )}
          <p className="hint">{t.admin.contact.recorded}</p>
          <div className="actions">
            <button type="button" onClick={() => setOpen(false)}>
              {t.admin.common.close}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
