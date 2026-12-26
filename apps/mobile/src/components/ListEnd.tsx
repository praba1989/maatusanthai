import { theme } from '@maatusanthai/shared';
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';
import { ApiFailure } from '../lib/api';
import { text } from '../styles';
import { Button } from './Button';

/** The part of an endless query that a list needs. */
interface Pages {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  error: unknown;
  fetchNextPage: () => Promise<unknown>;
}

/** Below the last row: a spinner while older rows load, or what went wrong with a button. */
function ListEnd({ pages }: { pages: Pages }) {
  const { t } = useI18n();
  if (pages.isFetchingNextPage) {
    return (
      <View style={styles.end} accessibilityLabel={t.common.loading} testID="loading-more">
        <ActivityIndicator size="large" color={theme.color.primary} />
      </View>
    );
  }
  if (!pages.isFetchNextPageError) return null;
  const offline = pages.error instanceof ApiFailure && pages.error.code === 'offline';
  return (
    <View style={styles.end} accessibilityRole="alert">
      <Text style={[text('body'), styles.message]}>{offline ? t.common.offline : t.common.error}</Text>
      <Button label={t.common.retry} variant="secondary" onPress={() => void pages.fetchNextPage()} testID="retry-more" />
    </View>
  );
}

/** Give these to a FlatList: it asks for the next rows shortly before the end. After an error the person decides. */
export function endless(pages: Pages) {
  return {
    onEndReached: () => {
      if (pages.hasNextPage && !pages.isFetchingNextPage && !pages.isFetchNextPageError) void pages.fetchNextPage();
    },
    onEndReachedThreshold: 0.5,
    ListFooterComponent: <ListEnd pages={pages} />,
  };
}

/** The rows of all pages. A row that moved between two pages while loading is shown once. */
export function rowsOf<T extends { id: number }>(pages: readonly (readonly T[])[] | undefined): T[] {
  const rows = new Map<number, T>();
  for (const row of (pages ?? []).flat()) if (!rows.has(row.id)) rows.set(row.id, row);
  return [...rows.values()];
}

const styles = StyleSheet.create({
  end: { alignItems: 'center', gap: theme.space[2], padding: theme.space[4] },
  message: { textAlign: 'center' },
});
