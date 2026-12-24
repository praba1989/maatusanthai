import { fill } from '@maatusanthai/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { api } from './auth';
import { ErrorNotice, Modal } from './components';
import { useI18n } from './i18n';
import { ApiFailure, unwrap } from './query';

const MAX_LENGTH = 300;

interface Props {
  userId: number;
  name: string;
  /** The language this person uses in the app. */
  language: string;
  /** The post the message is about. A tap on the message opens it. */
  listingId?: number;
}

/** Sends one message, in the staff member's own words, to one user. */
export function MessageButton({ userId, name, language, listingId }: Props) {
  const { t } = useI18n();
  const m = t.admin.message;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  // The same id is sent again after a failed try, so the user never gets the message twice.
  const [requestId, setRequestId] = useState('');
  const send = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/admin/users/{user_id}/message', {
          params: { path: { user_id: userId } },
          body: { text: text.trim(), listing_id: listingId ?? null, request_id: requestId },
        }),
      ),
  });

  function start() {
    setText('');
    setRequestId(crypto.randomUUID());
    send.reset();
    setOpen(true);
  }

  const hasPhone = send.error instanceof ApiFailure && send.error.code === 'phone_number_in_text';
  return (
    <>
      <button type="button" onClick={start}>
        {m.open}
      </button>
      {open && (
        <Modal label={m.title} onClose={() => setOpen(false)}>
          <h2>{m.title}</h2>
          {send.isSuccess ? (
            <p role="status" className="question">
              {fill(m.sent, { name })}
            </p>
          ) : (
            <>
              <p>
                {m.to}: <strong>{name || `#${userId}`}</strong>
                {listingId !== undefined && ` · ${fill(m.about, { id: listingId })}`}
              </p>
              <label>
                {m.text}
                <textarea rows={5} maxLength={MAX_LENGTH} value={text} onChange={(e) => setText(e.target.value)} />
              </label>
              <p className="hint">
                {text.length} / {MAX_LENGTH} · {fill(m.language, { language: language === 'ta' ? t.language.ta : t.language.en })}
              </p>
              <p className="hint">{m.when}</p>
              {send.isError && (hasPhone ? <ErrorNotice message={m.noPhone} /> : <ErrorNotice />)}
            </>
          )}
          <div className="actions">
            {!send.isSuccess && (
              <button type="button" className="primary" disabled={send.isPending || !text.trim()} onClick={() => send.mutate()}>
                {m.send}
              </button>
            )}
            <button type="button" onClick={() => setOpen(false)}>
              {t.admin.common.close}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
