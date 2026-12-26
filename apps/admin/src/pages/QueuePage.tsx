import { fill, formatRupees, type ApiComponents } from '@maatusanthai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';

import { api } from '../auth';
import { ContactButton } from '../ContactButton';
import { Empty, ErrorNotice, Hours, Loading, Modal } from '../components';
import { useI18n } from '../i18n';
import { MessageButton } from '../MessageButton';
import { ApiFailure, unwrap } from '../query';
import { accountTypeText } from './UsersPage';

type QueueItem = ApiComponents['schemas']['QueueItem'];
type Detail = ApiComponents['schemas']['AdminListingOut'];
type Reason = ApiComponents['schemas']['MasterItem'];

export function QueuePage() {
  const { t } = useI18n();
  const client = useQueryClient();
  const [index, setIndex] = useState(0);
  // Which post the open question is about. If the list moves to another post, the question closes.
  const [asking, setAsking] = useState<{ id: number; what: 'approve' | 'reject' } | null>(null);
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const queue = useQuery({
    queryKey: ['queue'],
    queryFn: () => unwrap(api.GET('/admin/queue')),
    refetchInterval: 30_000,
  });
  const reasons = useQuery({
    queryKey: ['reasons'],
    queryFn: () => unwrap(api.GET('/admin/master-data/rejection-reasons')),
    select: (rows: Reason[]) => rows.filter((r) => r.active),
  });
  const items = queue.data ?? [];
  const current: QueueItem | undefined = items[Math.min(index, items.length - 1)];

  const detail = useQuery({
    queryKey: ['listing', current?.listing_id],
    queryFn: () =>
      unwrap(api.GET('/admin/listings/{listing_id}', { params: { path: { listing_id: current?.listing_id ?? 0 } } })),
    enabled: current !== undefined,
  });

  const done = useCallback(
    (error: unknown) => {
      if (error instanceof ApiFailure && error.code === 'already_decided') setNotice(t.admin.queue.decidedByOther);
      else if (error) setNotice(t.common.error);
      else setNotice(null);
      setAsking(null);
      setNote('');
      void client.invalidateQueries({ queryKey: ['queue'] });
      void client.invalidateQueries({ queryKey: ['dashboard'] });
    },
    [client, t],
  );

  const approve = useMutation({
    mutationFn: (id: number) => unwrap(api.POST('/admin/listings/{listing_id}/approve', { params: { path: { listing_id: id } } })),
    onSettled: (_data, error) => done(error),
  });
  const reject = useMutation({
    mutationFn: ({ id, reasonId }: { id: number; reasonId: number }) =>
      unwrap(
        api.POST('/admin/listings/{listing_id}/reject', {
          params: { path: { listing_id: id } },
          body: { reason_id: reasonId, note: note.trim() },
        }),
      ),
    onSettled: (_data, error) => done(error),
  });
  const busy = approve.isPending || reject.isPending;
  const open = asking !== null && asking.id === current?.listing_id ? asking.what : null;
  const rejecting = open === 'reject';

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (event.metaKey || event.ctrlKey || event.altKey || !current || busy) return;
      // Another window (message, contact) is open: its keys are not for the queue.
      if (asking === null && document.querySelector('dialog[open]')) return;
      const key = event.key.toLowerCase();
      if (key === 'j') setIndex((i) => Math.min(i + 1, items.length - 1));
      else if (key === 'k') setIndex((i) => Math.max(i - 1, 0));
      else if (key === 'a') setAsking({ id: current.listing_id, what: 'approve' });
      else if (key === 'r') setAsking({ id: current.listing_id, what: 'reject' });
      else if (key === 'escape') setAsking(null);
      else if (rejecting && /^[1-9]$/.test(key)) {
        const reason = reasons.data?.[Number(key) - 1];
        if (reason) reject.mutate({ id: current.listing_id, reasonId: reason.id });
      } else return;
      event.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [asking, current, items.length, rejecting, reasons.data, approve, reject, busy]);

  if (queue.isPending) return <Loading />;
  if (queue.isError) return <ErrorNotice onRetry={() => void queue.refetch()} />;

  if (items.length === 0) {
    return (
      <div className="panel">
        {notice && (
          <p className="notice" role="alert">
            {notice}
          </p>
        )}
        <Empty>{t.admin.queue.empty}</Empty>
      </div>
    );
  }

  return (
    <div className="queue">
      <aside className="queue-list" aria-label={t.admin.nav.queue}>
        <p className="hint">{t.admin.queue.shortcuts}</p>
        {notice && (
          <p className="notice" role="alert">
            {notice}
          </p>
        )}
        <ul>
          {items.map((item, i) => (
            <li key={`${item.kind}-${item.listing_id}`}>
              <button
                type="button"
                className={`queue-item${item === current ? ' selected' : ''}${item.waiting_too_long ? ' late' : ''}`}
                aria-current={item === current}
                onClick={() => setIndex(i)}
              >
                {item.thumbnail_url ? <img src={item.thumbnail_url} alt="" width={64} height={64} /> : <span className="thumb" />}
                <span>
                  <strong>{item.kind === 'edit' ? t.admin.queue.edit : t.admin.queue.newPost}</strong> · {item.animal_type}
                  <br />
                  {item.district} · {item.price_paise ? formatRupees(item.price_paise) : '—'}
                  <br />
                  <small>
                    <Hours hours={item.waiting_hours} />
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      {current && (
        <section className="queue-detail">
          {detail.isPending && <Loading />}
          {detail.isError && <ErrorNotice onRetry={() => void detail.refetch()} />}
          {detail.data && <ListingDetail listing={detail.data} />}

          <div className="actions">
            <button type="button" className="primary" disabled={busy} onClick={() => setAsking({ id: current.listing_id, what: 'approve' })}>
              {t.admin.queue.approve} (A)
            </button>
            <button type="button" className="danger" disabled={busy} onClick={() => setAsking({ id: current.listing_id, what: 'reject' })}>
              {t.admin.queue.reject} (R)
            </button>
          </div>

          {open === 'approve' && (
            <Modal enterAccepts label={t.admin.queue.approveConfirm} onClose={() => setAsking(null)}>
              <p className="question">
                #{current.listing_id}: {t.admin.queue.approveConfirm}
              </p>
              <div className="actions">
              <button type="button" className="primary" disabled={busy} onClick={() => approve.mutate(current.listing_id)}>
                {t.admin.common.yes}
              </button>
              <button type="button" onClick={() => setAsking(null)}>
                {t.admin.common.no}
              </button>
              </div>
            </Modal>
          )}
          {rejecting && (
            <Modal label={t.admin.queue.chooseReason} onClose={() => setAsking(null)}>
              <h2>{t.admin.queue.chooseReason}</h2>
              <label>
                {t.admin.queue.note}
                <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
              </label>
              <ol className="reasons">
                {(reasons.data ?? []).map((reason, i) => (
                  <li key={reason.id}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => reject.mutate({ id: current.listing_id, reasonId: reason.id })}
                    >
                      {i < 9 ? `${i + 1}. ` : ''}
                      {reason.name_ta} / {reason.name_en}
                    </button>
                  </li>
                ))}
              </ol>
            </Modal>
          )}
        </section>
      )}
    </div>
  );
}

export function ListingDetail({ listing }: { listing: Detail }) {
  const { t } = useI18n();
  const edit = listing.pending_edit;
  const changed = (field: string) => (edit && field in edit ? ' changed' : '');
  const seller = listing.seller;
  return (
    <article>
      <div className="gallery">
        {listing.media.map((m) => (
          <figure key={m.id} className={m.marked_for_removal ? 'removing' : ''}>
            {m.kind === 'document' ? (
              <a href={m.large_url ?? '#'} target="_blank" rel="noreferrer">
                {t.admin.queue.healthPaper} · {t.admin.queue.open}
              </a>
            ) : (
              <a href={m.large_url ?? '#'} target="_blank" rel="noreferrer">
                {m.url ? <img src={m.url} alt="" /> : <span className="thumb" />}
              </a>
            )}
            {m.in_pending_edit && <figcaption>{t.admin.queue.newFile}</figcaption>}
            {m.marked_for_removal && <figcaption>{t.admin.queue.markedForRemoval}</figcaption>}
          </figure>
        ))}
      </div>
      {edit && <p className="notice">{t.admin.queue.pendingChanges}</p>}
      <dl className="facts">
        <dt>{t.admin.field.animal}</dt>
        <dd className={changed('animal_type_id')}>{listing.animal_type}</dd>
        <dt>{t.admin.field.breed}</dt>
        <dd className={changed('breed_id')}>{listing.breed ?? '—'}</dd>
        <dt>{t.admin.field.sex}</dt>
        <dd className={changed('sex')}>{listing.sex || '—'}</dd>
        <dt>{t.admin.field.age}</dt>
        <dd className={changed('age_months')}>{String(edit?.age_months ?? listing.age_months ?? '—')}</dd>
        <dt>{t.admin.field.milk}</dt>
        <dd className={changed('milk_litres_per_day')}>{String(edit?.milk_litres_per_day ?? listing.milk_litres_per_day ?? '—')}</dd>
        <dt>{t.admin.field.price}</dt>
        <dd>{listing.price_paise ? formatRupees(listing.price_paise) : '—'}</dd>
        <dt>{t.admin.field.location}</dt>
        <dd className={changed('village_id')}>{[listing.village, listing.taluk, listing.district].filter((name, i, all) => name && name !== all[i - 1]).join(', ')}</dd>
        <dt>{t.admin.field.description}</dt>
        <dd className={changed('description')}>{String(edit?.description ?? listing.description)}</dd>
      </dl>
      <section className="card seller">
        <h3>{t.admin.queue.seller}</h3>
        <p>
          {seller.name} · ****{seller.phone_last4} · {accountTypeText(seller.account_type, t)}
          {seller.broker_rejected && ` · ${t.admin.broker.stopped}`}
        </p>
        <div className="actions">
          <MessageButton userId={seller.user_id} name={seller.name} language={seller.language} listingId={listing.id} />
          <ContactButton userId={seller.user_id} />
        </div>
        {listing.owner && (
          <>
            <p>
              {t.admin.queue.owner}: <strong>{listing.owner.name}</strong> · {listing.owner.phone ? <a href={`tel:${listing.owner.phone}`}>{listing.owner.phone}</a> : `****${listing.owner.phone_last4}`} · {listing.owner.village}
            </p>
            <p>{fill(t.admin.queue.ownerAgreed, { date: listing.owner.agreed_at })}</p>
            {listing.owner.maybe_same_animal.length > 0 && (
              <p className="notice">{fill(t.admin.queue.sameAnimal, { ids: listing.owner.maybe_same_animal.map((id) => `#${id}`).join(', ') })}</p>
            )}
          </>
        )}
        <p>{fill(t.admin.queue.memberSince, { date: seller.member_since })}</p>
        <p>
          {fill(t.admin.queue.sellerStats, {
            total: seller.posts_total,
            live: seller.posts_live,
            rejected: seller.posts_rejected,
            removed: seller.posts_removed,
            reports: seller.reports_against,
          })}
        </p>
      </section>
    </article>
  );
}
