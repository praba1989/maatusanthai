import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { api } from '../auth';
import { ErrorNotice, Loading, Modal } from '../components';
import { useI18n } from '../i18n';
import { unwrap } from '../query';

type Setting = 'payments_on' | 'posts_paid' | 'videos_on';

export function SettingsPage() {
  const { t } = useI18n();
  const client = useQueryClient();
  const [confirming, setConfirming] = useState<Setting | null>(null);
  const query = useQuery({ queryKey: ['admin-settings'], queryFn: () => unwrap(api.GET('/admin/settings')) });
  const save = useMutation({
    mutationFn: ({ setting, on }: { setting: Setting; on: boolean }) =>
      unwrap(api.PATCH('/admin/settings', { body: { payments_on: null, posts_paid: null, videos_on: null, [setting]: on } })),
    onSettled: () => {
      setConfirming(null);
      void client.invalidateQueries({ queryKey: ['admin-settings'] });
      void client.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorNotice onRetry={() => void query.refetch()} />;
  const now = query.data;
  const { plans, settings } = t.admin;
  const rows = [
    { setting: 'payments_on' as const, text: now.payments_on ? plans.paymentsOn : plans.paymentsOff, button: now.payments_on ? plans.turnPaymentsOff : plans.turnPaymentsOn },
    { setting: 'posts_paid' as const, text: now.posts_paid ? settings.postsPaid : settings.postsFree, button: now.posts_paid ? settings.makePostsFree : settings.makePostsPaid },
    { setting: 'videos_on' as const, text: now.videos_on ? settings.videosOn : settings.videosOff, button: now.videos_on ? settings.turnVideosOff : settings.turnVideosOn },
  ];
  return (
    <>
      {rows.map(({ setting, text, button }) => (
        <div key={setting} className="card narrow">
          <p>{text}</p>
          <button type="button" className={now[setting] ? 'danger' : 'primary'} onClick={() => setConfirming(setting)}>
            {button}
          </button>
        </div>
      ))}
      {confirming && (
        <Modal label={plans.confirmPayments} onClose={() => setConfirming(null)}>
          <p className="question">{plans.confirmPayments}</p>
          <div className="actions">
            <button type="button" className="primary" disabled={save.isPending} onClick={() => save.mutate({ setting: confirming, on: !now[confirming] })}>
              {t.admin.common.yes}
            </button>
            <button type="button" onClick={() => setConfirming(null)}>
              {t.admin.common.no}
            </button>
          </div>
        </Modal>
      )}
      {save.isError && <ErrorNotice />}
    </>
  );
}
