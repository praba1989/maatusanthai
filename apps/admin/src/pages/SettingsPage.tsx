import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { api } from '../auth';
import { ErrorNotice, Loading } from '../components';
import { useI18n } from '../i18n';
import { unwrap } from '../query';

export function SettingsPage() {
  const { t } = useI18n();
  const client = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const query = useQuery({ queryKey: ['admin-settings'], queryFn: () => unwrap(api.GET('/admin/settings')) });
  const save = useMutation({
    mutationFn: (paymentsOn: boolean) => unwrap(api.PATCH('/admin/settings', { body: { payments_on: paymentsOn } })),
    onSettled: () => {
      setConfirming(false);
      void client.invalidateQueries({ queryKey: ['admin-settings'] });
      void client.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorNotice onRetry={() => void query.refetch()} />;
  const on = query.data.payments_on;
  return (
    <div className="card">
      <p>{on ? t.admin.plans.paymentsOn : t.admin.plans.paymentsOff}</p>
      {!confirming ? (
        <button type="button" className={on ? 'danger' : 'primary'} onClick={() => setConfirming(true)}>
          {on ? t.admin.plans.turnPaymentsOff : t.admin.plans.turnPaymentsOn}
        </button>
      ) : (
        <div role="dialog" aria-label={t.admin.plans.confirmPayments}>
          <p className="notice">{t.admin.plans.confirmPayments}</p>
          <button type="button" className="primary" disabled={save.isPending} onClick={() => save.mutate(!on)}>
            {t.admin.common.yes}
          </button>
          <button type="button" onClick={() => setConfirming(false)}>
            {t.admin.common.no}
          </button>
        </div>
      )}
      {save.isError && <ErrorNotice />}
    </div>
  );
}
