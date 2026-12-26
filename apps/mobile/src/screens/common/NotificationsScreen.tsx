import { theme } from '@maatusanthai/shared';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import React from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { Button } from '../../components/Button';
import { endless, rowsOf } from '../../components/ListEnd';
import { RoundButton } from '../../components/RoundButton';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Empty, ErrorState, Loading, OfflineBanner } from '../../components/ScreenState';
import { useI18n } from '../../i18n';
import { api, unwrap, type Schemas } from '../../lib/api';
import { usePull } from '../../lib/usePull';
import { destinationFor, type Destination } from '../../lib/routing';
import { REFRESH_MS } from '../../lib/refresh';
import { page, text } from '../../styles';

type Note = Schemas['NotificationOut'];

export function NotificationsScreen({ onBack, onGo, onSettings }: { onBack: () => void; onGo: (to: Destination) => void; onSettings: () => void }) {
  const { app } = useI18n();
  const client = useQueryClient();
  const list = useInfiniteQuery({
    queryKey: ['notifications', 'pages'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => unwrap(api.GET('/me/notifications', { params: { query: pageParam ? { cursor: pageParam } : {} } })),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    refetchInterval: REFRESH_MS,
  });
  const items = rowsOf(list.data?.pages.map((p) => p.items));
  const pull = usePull(list.refetch);
  const markRead = useMutation({
    mutationFn: (ids: number[] | null) => // null: all of them, also those not loaded yet
      unwrap(api.POST('/me/notifications/read', { body: { ids } })),
    onSettled: () => void client.invalidateQueries({ queryKey: ['notifications'] }),
  });

  function open(note: Note) {
    if (!note.read) markRead.mutate([note.id]);
    onGo(destinationFor(note.data));
  }

  const unread = list.data?.pages[0]?.unread ?? 0;

  return (
    <View style={styles.screen}>
      <ScreenHeader title={app.notifications.title} onBack={onBack} right={<RoundButton icon="settings" label={app.notifications.settings} onPress={onSettings} />} />
      <OfflineBanner />
      {unread > 0 && (
        <View style={styles.bar}>
          <Button label={app.notifications.markAllRead} variant="secondary" onPress={() => markRead.mutate(null)} style={styles.flex} />
        </View>
      )}
      {list.isPending ? (
        <Loading />
      ) : !list.data ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <Empty message={app.notifications.empty} />
      ) : (
        <FlatList
          data={items}
          {...endless(list)}
          keyExtractor={(n) => String(n.id)}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl {...pull} />}
          renderItem={({ item }) => (
            <Pressable accessibilityRole="button" onPress={() => open(item)} style={[styles.card, !item.read && styles.unread]}>
              <Text style={text('body', item.read ? 'regular' : 'semibold')}>{item.title}</Text>
              <Text style={text('body')}>{item.body}</Text>
              <Text style={[text('label'), styles.muted]}>{new Date(item.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}</Text>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.cream },
  bar: { ...page, flexDirection: 'row', gap: theme.space[2], padding: theme.space[3] },
  flex: { flex: 1 },
  list: { ...page, padding: theme.space[3], gap: theme.space[2] },
  card: { minHeight: theme.touchTarget, backgroundColor: theme.color.surface, borderRadius: theme.radius.panel, padding: theme.space[3], gap: theme.space[1] },
  unread: { borderLeftWidth: 6, borderLeftColor: theme.color.accent },
  muted: { color: theme.color.textMuted },
});
