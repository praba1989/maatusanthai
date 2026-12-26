import { formatRupees, theme } from '@maatusanthai/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState, type ReactNode } from 'react';
import { FlatList, Image, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../../auth';
import { AnimalIcon } from '../../components/AnimalIcon';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { endless, rowsOf } from '../../components/ListEnd';
import { Empty, ErrorState, Loading, OfflineBanner } from '../../components/ScreenState';
import { StatusChip } from '../../components/StatusChip';
import { useDrafts } from '../../drafts/DraftsProvider';
import { draftFromListing, withServerFiles } from '../../drafts/fromListing';
import { NO_LISTING_CHANGES } from '../../drafts/sync';
import type { Draft } from '../../drafts/types';
import { fill, useI18n } from '../../i18n';
import { api, ApiFailure, patch, unwrap, type Schemas } from '../../lib/api';
import { useMasterData } from '../../lib/masterData';
import { REFRESH_MS } from '../../lib/refresh';
import { page, text } from '../../styles';

type Listing = Schemas['OwnListingOut'];
type Row = { kind: 'local'; draft: Draft } | { kind: 'server'; listing: Listing };

const PAGE = 30;

interface Props {
  /** Title and switch of the main screen; it slides away with the list. */
  top?: ReactNode;
  onOpenDraft: (localId: string) => void;
  onOpenPlans: () => void;
  onOpenEnquiries: () => void;
}

export function MyListingsScreen({ top, onOpenDraft, onOpenPlans, onOpenEnquiries }: Props) {
  const { app, t } = useI18n();
  const { user } = useAuth();
  const master = useMasterData();
  const client = useQueryClient();
  const { drafts, create, update, discard } = useDrafts();
  const [pulling, setPulling] = useState(false);
  const [confirm, setConfirm] = useState<{ message: string; action: () => void } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const listings = useInfiniteQuery({
    queryKey: ['my-listings'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => unwrap(api.GET('/me/listings', { params: { query: { limit: PAGE, offset: pageParam } } })),
    getNextPageParam: (last, all) => (last.length === PAGE ? all.length * PAGE : undefined),
    refetchInterval: REFRESH_MS,
  });
  const own = rowsOf(listings.data?.pages);
  const plans = useQuery({ queryKey: ['products'], queryFn: () => unwrap(api.GET('/products', { params: { query: {} } })) });

  // The same page as the Enquiries screen, so opening it is quick.
  const enquiries = useQuery({ queryKey: ['enquiries', 'seller'], queryFn: () => unwrap(api.GET('/me/enquiries', { params: { query: { role: 'seller' } } })), refetchInterval: REFRESH_MS });

  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['my-listings'] });
    void client.invalidateQueries({ queryKey: ['products'] });
  };
  async function pull() {
    setPulling(true);
    await listings.refetch();
    setPulling(false);
  }
  const act = useMutation({
    mutationFn: async ({ id, action }: { id: number; action: 'activate' | 'sold' | 'hide' | 'show' | 'still' }) => {
      if (action === 'still') return unwrap(api.POST('/listings/{listing_id}/still-for-sale', { params: { path: { listing_id: id } } }));
      if (action === 'hide' || action === 'show') return unwrap(api.PATCH('/listings/{listing_id}', { params: { path: { listing_id: id } }, body: patch(NO_LISTING_CHANGES, { is_private: action === 'hide' }) }));
      if (action === 'activate') return unwrap(api.POST('/listings/{listing_id}/activate', { params: { path: { listing_id: id } } }));
      return unwrap(api.POST('/listings/{listing_id}/sold', { params: { path: { listing_id: id } } }));
    },
    onError: (failure) => {
      if (failure instanceof ApiFailure && failure.code === 'no_posts_left') setNotice(app.sell.noPostsLeft);
      else if (failure instanceof ApiFailure && failure.code === 'broker_rejected') setNotice(app.broker.errors.broker_rejected);
      else setNotice(failure instanceof ApiFailure && failure.code === 'offline' ? t.common.offline : t.common.error);
    },
    onSuccess: () => setNotice(null),
    onSettled: refresh,
  });

  /** Deletes an unfinished post on the server (when it got there) and on the phone. */
  const removeDraft = useMutation({
    mutationFn: async ({ serverId, localId }: { serverId: number | null; localId?: string }) => {
      if (serverId !== null) {
        try {
          await unwrap(api.DELETE('/listings/{listing_id}', { params: { path: { listing_id: serverId } } }));
        } catch (failure) {
          // Already gone, or already sent: then only the copy on this phone goes away.
          const phoneCopyOnly = localId && failure instanceof ApiFailure && (failure.status === 404 || failure.code === 'listing_not_deletable');
          if (!phoneCopyOnly) throw failure;
        }
      }
      if (localId) await discard(localId);
    },
    onError: (failure) => setNotice(failure instanceof ApiFailure && failure.code === 'offline' ? t.common.offline : t.common.error),
    onSuccess: () => setNotice(null),
    onSettled: refresh,
  });
  const askRemove = (serverId: number | null, localId?: string) =>
    setConfirm({ message: app.sell.removeDraftConfirm, action: () => removeDraft.mutate({ serverId, localId }) });

  function openEditor(listing: Listing) {
    const existing = drafts.find((d) => d.serverId === listing.id);
    if (existing) {
      update(existing.localId, (d) => withServerFiles(d, listing));
      return onOpenDraft(existing.localId);
    }
    const fresh = create();
    update(fresh.localId, () => draftFromListing(fresh.localId, listing));
    onOpenDraft(fresh.localId);
  }

  function edit(listing: Listing) {
    if (listing.status === 'live') setConfirm({ message: app.sell.editLiveConfirm, action: () => openEditor(listing) });
    else openEditor(listing);
  }

  const serverIds = new Set(own.map((l) => l.id));
  const localOnly = drafts.filter((d) => d.serverId === null || !serverIds.has(d.serverId));
  const rows: Row[] = [...localOnly.map((draft) => ({ kind: 'local' as const, draft })), ...own.map((listing) => ({ kind: 'server' as const, listing }))];
  const paymentsOn = plans.data?.payments_on ?? false;
  const postsLeft = plans.data?.posts_left ?? 0;

  function renderServer(listing: Listing) {
    const photo = listing.media.find((m) => m.kind === 'photo' && m.url && !m.pending_change);
    const type = master.typeById(listing.animal_type_id);
    const pendingEdit = listing.edit?.status === 'pending';
    const rejectedEdit = listing.edit?.status === 'rejected';
    const askSold = () => setConfirm({ message: app.sell.markSoldConfirm, action: () => act.mutate({ id: listing.id, action: 'sold' }) });
    const canActivate = listing.status === 'awaiting_plan' || listing.status === 'on_hold';
    return (
      <View style={styles.card}>
        <View style={styles.row}>
          {photo?.url ? <Image source={{ uri: photo.url }} style={styles.thumb} /> : <View style={[styles.thumb, styles.noPhoto]}><AnimalIcon code={type?.code ?? 'cow'} size={56} /></View>}
          <View style={styles.info}>
            <Text style={text('body', 'semibold')}>{master.breedName(listing.breed_id) ?? master.typeName(listing.animal_type_id)}</Text>
            {listing.price_paise !== null && <Text style={text('body')}>{formatRupees(listing.price_paise)}</Text>}
            {listing.broker_seller && <Text style={[text('label'), styles.muted]}>{fill(app.broker.forSeller, { name: listing.broker_seller.name })}</Text>}
            {listing.owner_price_paise !== null && <Text style={[text('label'), styles.muted]}>{fill(app.broker.sums, { owner: formatRupees(listing.owner_price_paise), margin: formatRupees(listing.margin_paise ?? 0) })}</Text>}
            {listing.is_private ? <StatusChip status="on_hold" label={app.broker.privateChip} /> : listing.sale_question === 'hidden' ? <StatusChip status="on_hold" label={app.sell.hiddenChip} /> : <StatusChip status={listing.status} label={listing.status === 'draft' && listing.rejection_reason ? app.sell.rejected : undefined} />}
            {listing.days_left !== null && <Text style={[text('label'), styles.muted]}>{fill(app.sell.daysLeft, { days: listing.days_left })}</Text>}
          </View>
        </View>
        {listing.status === 'draft' && listing.rejection_reason && (
          <Text style={[text('body'), styles.reason]}>{fill(app.sell.reason, { reason: master.reasonText(listing.rejection_reason) })}{listing.rejection_note ? ` · ${listing.rejection_note}` : ''}</Text>
        )}
        {listing.sale_question && (
          <View style={styles.question}>
            <Text style={text('body', 'semibold')}>{listing.sale_question === 'hidden' ? app.sell.hiddenNoAnswer : app.sell.stillForSale}</Text>
            <Button label={app.sell.stillYes} onPress={() => act.mutate({ id: listing.id, action: 'still' })} loading={act.isPending} testID="still-for-sale" />
            <Button label={app.sell.stillSold} variant="secondary" onPress={askSold} />
          </View>
        )}
        {pendingEdit && <Text style={[text('label'), styles.muted]}>{app.sell.pendingChanges}</Text>}
        {rejectedEdit && listing.edit && (
          <Text style={[text('body'), styles.reason]}>{fill(app.sell.reason, { reason: master.reasonText(listing.edit.rejection_reason) })}</Text>
        )}
        <View style={styles.actions}>
          {listing.status === 'draft' && (
            <>
              <Button label={app.sell.removeDraft} variant="danger" onPress={() => askRemove(listing.id, drafts.find((d) => d.serverId === listing.id)?.localId)} style={styles.action} />
              <Button label={listing.is_private ? app.sell.edit : listing.rejection_reason ? app.sell.fixAndResubmit : app.continue} variant="strong" onPress={() => openEditor(listing)} style={styles.action} />
            </>
          )}
          {canActivate && (
            <View style={styles.wide}>
              <Button label={app.sell.activate} variant="strong" onPress={() => setConfirm({ message: paymentsOn ? app.sell.activatePaidConfirm : app.sell.activateConfirm, action: () => act.mutate({ id: listing.id, action: 'activate' }) })} loading={act.isPending} />
              {paymentsOn && <Text style={[text('label'), styles.center]}>{fill(app.sell.activateCost, { left: postsLeft })}</Text>}
            </View>
          )}
          {(listing.status === 'live' || listing.status === 'on_hold' || listing.status === 'awaiting_plan') && !pendingEdit && (
            <Button label={app.sell.edit} variant="secondary" onPress={() => edit(listing)} style={styles.action} />
          )}
          {listing.status === 'live' && (listing.is_private || user?.account_type === 'broker') && (
            <Button
              label={listing.is_private ? app.broker.makePublic : app.broker.makePrivate}
              variant="secondary"
              style={styles.action}
              onPress={() => setConfirm({ message: listing.is_private ? app.broker.makePublicConfirm : app.broker.makePrivateConfirm, action: () => act.mutate({ id: listing.id, action: listing.is_private ? 'show' : 'hide' }) })}
            />
          )}
          {!listing.sale_question && (listing.status === 'live' || listing.status === 'on_hold' || (listing.status === 'draft' && listing.is_private)) && (
            <Button label={app.sell.markSold} variant="strong" style={styles.action} onPress={askSold} />
          )}
        </View>
      </View>
    );
  }

  function renderLocal(draft: Draft) {
    const type = master.typeById(draft.animalTypeId);
    return (
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={[styles.thumb, styles.noPhoto]}><AnimalIcon code={type?.code ?? 'cow'} size={56} /></View>
          <View style={styles.info}>
            <Text style={text('body', 'semibold')}>{type ? master.typeName(type.id) : app.sell.addAnimal}</Text>
            <StatusChip status="draft" />
            <Text style={[text('label'), styles.muted]}>{app.sell.draftSaved}</Text>
          </View>
        </View>
        <View style={styles.actions}>
          <Button label={app.sell.removeDraft} variant="danger" onPress={() => askRemove(draft.serverId, draft.localId)} style={styles.action} />
          <Button label={app.continue} variant="strong" onPress={() => onOpenDraft(draft.localId)} style={styles.action} />
        </View>
      </View>
    );
  }

  const live = own.filter((l) => l.status === 'live').length;
  const more = listings.hasNextPage ? '+' : ''; // older ones are not counted yet
  const asked = enquiries.data ? `${enquiries.data.items.length}${enquiries.data.next_cursor ? '+' : ''}` : '–';
  const stats = (
    <View style={styles.stats}>
      <Stat value={listings.data ? `${live}${more}` : '–'} label={app.sell.statLive} />
      <Stat value={!plans.data ? '–' : paymentsOn ? String(postsLeft) : app.sell.statFree} label={app.sell.statLeft} {...(paymentsOn ? { onPress: onOpenPlans } : {})} />
      <Stat value={asked} label={app.tabs.enquiries} onPress={onOpenEnquiries} />
    </View>
  );

  return (
    <View style={styles.screen}>
      <OfflineBanner />
      {user?.broker_rejected && (
        <View style={styles.notice} accessibilityRole="alert">
          <Text style={text('body')}>{app.broker.stopped}</Text>
        </View>
      )}
      {notice && (
        <View style={styles.notice} accessibilityRole="alert">
          <Text style={text('body')}>{notice}</Text>
          {paymentsOn && <Button label={app.sell.buyPlan} variant="secondary" onPress={onOpenPlans} />}
        </View>
      )}
      {listings.isPending && localOnly.length === 0 ? (
        <View style={styles.screen}>
          <View style={styles.list}>{top}</View>
          <Loading />
        </View>
      ) : listings.isError && !listings.data && localOnly.length === 0 ? (
        // Without internet a post can still be started; it is kept on the phone.
        <View style={styles.screen}>
          <View style={styles.list}>
            {top}
            <Button label={app.sell.addAnimal} onPress={() => onOpenDraft(create().localId)} testID="add-animal" />
          </View>
          <ErrorState error={listings.error} onRetry={() => void listings.refetch()} />
        </View>
      ) : rows.length === 0 ? (
        <View style={styles.screen}>
          <View style={styles.list}>{top}</View>
          <Empty message={app.sell.emptyTitle} action={app.sell.addAnimal} onAction={() => onOpenDraft(create().localId)} />
        </View>
      ) : (
        <FlatList
          data={rows}
          {...endless(listings)}
          keyExtractor={(row) => (row.kind === 'local' ? `l-${row.draft.localId}` : `s-${row.listing.id}`)}
          renderItem={({ item }) => (item.kind === 'local' ? renderLocal(item.draft) : renderServer(item.listing))}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void pull()} />}
          ListHeaderComponent={
            <View style={styles.header}>
              {top}
              {stats}
              <Button label={app.sell.addAnimal} onPress={() => onOpenDraft(create().localId)} testID="add-animal" />
            </View>
          }
        />
      )}
      <ConfirmDialog
        visible={confirm !== null}
        message={confirm?.message ?? ''}
        onYes={() => {
          confirm?.action();
          setConfirm(null);
        }}
        onNo={() => setConfirm(null)}
      />
    </View>
  );
}

function Stat({ value, label, onPress }: { value: string; label: string; onPress?: () => void }) {
  return (
    <Pressable accessibilityRole={onPress ? 'button' : 'text'} accessibilityLabel={`${label}: ${value}`} disabled={!onPress} onPress={onPress} style={({ pressed }) => [styles.stat, pressed && styles.pressed]}>
      <Text style={[text('title', 'semibold'), styles.white]}>{value}</Text>
      <Text style={[text('label'), styles.white, styles.center]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', gap: theme.space[1] },
  stat: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.primary, borderRadius: theme.radius.tile, padding: theme.space[1] },
  white: { color: theme.color.onPrimary },
  pressed: { opacity: 0.8 },
  screen: { flex: 1, backgroundColor: theme.color.cream },
  list: { ...page, padding: theme.space[3], paddingTop: theme.space[1], gap: theme.space[2] },
  header: { gap: theme.space[2] },
  card: { backgroundColor: theme.color.surface, borderRadius: theme.radius.panel, padding: theme.space[2], gap: theme.space[2] },
  row: { flexDirection: 'row', gap: theme.space[3] },
  thumb: { width: 100, height: 92, borderRadius: theme.radius.tile, backgroundColor: theme.color.primaryTint },
  noPhoto: { alignItems: 'center', justifyContent: 'center' },
  info: { flex: 1, gap: theme.space[1] },
  muted: { color: theme.color.textMuted },
  question: { backgroundColor: theme.color.primaryTint, borderRadius: theme.radius.tile, padding: theme.space[2], gap: theme.space[2] },
  reason: { color: theme.color.danger },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[1] },
  action: { flexGrow: 1, flexBasis: '45%' },
  wide: { width: '100%' },
  center: { textAlign: 'center' },
  notice: { backgroundColor: theme.color.dangerTint, padding: theme.space[3], gap: theme.space[2] },
});
