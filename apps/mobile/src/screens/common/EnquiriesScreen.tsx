import { formatRupees, theme } from '@maatusanthai/shared';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { FlatList, Linking, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '../../components/Avatar';
import { Button } from '../../components/Button';
import { ChipGroup } from '../../components/ChipGroup';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { endless, rowsOf } from '../../components/ListEnd';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Empty, ErrorState, Loading, OfflineBanner } from '../../components/ScreenState';
import { fill, useI18n } from '../../i18n';
import { api, ApiFailure, unwrap, type Schemas } from '../../lib/api';
import { usePull } from '../../lib/usePull';
import { useMasterData } from '../../lib/masterData';
import { REFRESH_MS } from '../../lib/refresh';
import { page, text } from '../../styles';

type Enquiry = Schemas['EnquiryOut'];
type Role = 'seller' | 'buyer';

/** Opens the place in Google Maps (or any maps app). Only called after the seller accepted. */
export function mapsUrl(latitude: string, longitude: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
}

export function EnquiriesScreen({ initialRole = 'seller', onBack, onOpenListing }: { initialRole?: Role; onBack: () => void; onOpenListing: (id: number) => void }) {
  const { app, t } = useI18n();
  const master = useMasterData();
  const client = useQueryClient();
  const [role, setRole] = useState<Role>(initialRole);
  const [message, setMessage] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ id: number; accept: boolean } | null>(null);
  const list = useInfiniteQuery({
    queryKey: ['enquiries', role, 'pages'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => unwrap(api.GET('/me/enquiries', { params: { query: { role, ...(pageParam ? { cursor: pageParam } : {}) } } })),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    refetchInterval: REFRESH_MS,
  });
  const items = rowsOf(list.data?.pages.map((p) => p.items));
  const pull = usePull(list.refetch);
  const errorText = (failure: unknown) => (failure instanceof ApiFailure && failure.code === 'offline' ? t.common.offline : t.common.error);

  const decide = useMutation({
    mutationFn: ({ id, accept }: { id: number; accept: boolean }) =>
      accept
        ? unwrap(api.POST('/enquiries/{enquiry_id}/accept', { params: { path: { enquiry_id: id } } }))
        : unwrap(api.POST('/enquiries/{enquiry_id}/decline', { params: { path: { enquiry_id: id } } })),
    onError: (failure) => setMessage(errorText(failure)),
    onSuccess: () => setMessage(null),
    onSettled: () => void client.invalidateQueries({ queryKey: ['enquiries'] }),
  });

  async function openMap(id: number) {
    try {
      const place = await unwrap(api.GET('/enquiries/{enquiry_id}/location', { params: { path: { enquiry_id: id } } }));
      await Linking.openURL(mapsUrl(place.latitude, place.longitude));
    } catch (failure) {
      setMessage(errorText(failure));
    }
  }

  function animal(e: Enquiry): string {
    const name = master.breedName(e.breed_id) ?? master.typeName(e.animal_type_id);
    return e.price_paise === null ? name : `${name} · ${formatRupees(e.price_paise)}`;
  }
  function line(e: Enquiry): string {
    if (e.role === 'buyer') return animal(e);
    const name = e.other_name || '—';
    if (e.kind === 'visit') return fill(app.enquiries.visit, { name });
    if (e.kind === 'whatsapp') return fill(app.enquiries.whatsapp, { name });
    return fill(app.enquiries.call, { name });
  }

  const statusText: Record<string, string> = { pending: app.enquiries.pending, accepted: app.enquiries.accepted, declined: app.enquiries.declined, expired: app.enquiries.expired };

  return (
    <View style={styles.screen}>
      <ScreenHeader title={app.enquiries.title} onBack={onBack} />
      <OfflineBanner />
      <View style={styles.tabs}>
        <ChipGroup options={[{ value: 'seller' as const, label: app.enquiries.asSeller }, { value: 'buyer' as const, label: app.enquiries.asBuyer }]} value={role} onChange={setRole} />
      </View>
      {message && (
        <Text style={[text('body'), styles.message]} accessibilityRole="alert">
          {message}
        </Text>
      )}
      {list.isPending ? (
        <Loading />
      ) : !list.data ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <Empty message={app.enquiries.empty} />
      ) : (
        <FlatList
          data={items}
          {...endless(list)}
          keyExtractor={(e) => String(e.id)}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl {...pull} />}
          renderItem={({ item: e }) => (
            <View style={styles.card}>
              <View style={styles.person}>
                <Avatar name={e.other_name || animal(e)} />
                <View style={styles.flex}>
                  <Text style={text('body', 'semibold')}>{line(e)}</Text>
                  {e.role === 'seller' ? <Text style={text('label')}>{animal(e)}</Text> : e.other_name && <Text style={text('label')}>{e.other_name}</Text>}
                  {e.other_village && <Text style={[text('label'), styles.muted]}>{e.other_village}</Text>}
                  <Text style={[text('label'), styles.muted]}>{new Date(e.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}</Text>
                </View>
              </View>
              {e.kind === 'visit' && e.visit_status && <Text style={text('label', 'semibold')}>{statusText[e.visit_status] ?? e.visit_status}</Text>}
              {e.role === 'seller' && e.kind === 'visit' && e.visit_status === 'pending' && (
                <View style={styles.row}>
                  <Button label={app.enquiries.decline} variant="secondary" onPress={() => setAsking({ id: e.id, accept: false })} disabled={decide.isPending} style={styles.flex} />
                  <Button label={app.enquiries.accept} variant="strong" onPress={() => setAsking({ id: e.id, accept: true })} disabled={decide.isPending} style={styles.flex} />
                </View>
              )}
              {e.role === 'buyer' && e.kind === 'visit' && e.visit_status === 'accepted' && <Button label={app.enquiries.openMap} variant="strong" onPress={() => void openMap(e.id)} />}
              {e.role === 'buyer' && <Button label={app.enquiries.openAnimal} variant="secondary" onPress={() => onOpenListing(e.listing_id)} />}
            </View>
          )}
        />
      )}
      <ConfirmDialog
        visible={asking !== null}
        message={asking?.accept ? app.enquiries.acceptConfirm : app.enquiries.declineConfirm}
        onYes={() => {
          if (asking) decide.mutate(asking);
          setAsking(null);
        }}
        onNo={() => setAsking(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.cream },
  tabs: { ...page, padding: theme.space[3] },
  list: { ...page, padding: theme.space[3], gap: theme.space[3] },
  card: { backgroundColor: theme.color.surface, borderRadius: theme.radius.panel, padding: theme.space[3], gap: theme.space[1] },
  person: { flexDirection: 'row', gap: theme.space[2] },
  row: { flexDirection: 'row', gap: theme.space[2], marginTop: theme.space[2] },
  flex: { flex: 1 },
  muted: { color: theme.color.textMuted },
  message: { ...page, padding: theme.space[3] },
});
