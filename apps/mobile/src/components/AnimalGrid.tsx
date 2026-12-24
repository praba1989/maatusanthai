import { theme } from '@maatusanthai/shared';
import React, { type Ref } from 'react';
import { FlatList, StyleSheet, useWindowDimensions, View, type FlatListProps } from 'react-native';

import type { Schemas } from '../lib/api';
import { columnsFor } from '../lib/layout';
import { AnimalCard } from './AnimalCard';

type Card = Schemas['CardOut'];
type Rest = Omit<FlatListProps<Card>, 'data' | 'renderItem' | 'keyExtractor' | 'numColumns' | 'contentContainerStyle'>;

/** Animal cards: two in a row on a phone, three or four on a tablet. */
export function AnimalGrid({ items, onOpen, listRef, ...rest }: Rest & { items: Card[]; onOpen: (id: number) => void; listRef?: Ref<FlatList<Card>> }) {
  const { width, fontScale } = useWindowDimensions();
  const columns = columnsFor(width, fontScale);
  const cardWidth = (width - theme.space[3] * 2 - theme.space[2] * (columns - 1)) / columns;
  return (
    <FlatList
      {...rest}
      ref={listRef}
      key={columns} // the list cannot change its columns after it is drawn
      data={items}
      numColumns={columns}
      keyExtractor={(item) => String(item.id)}
      renderItem={({ item }) => (
        <View style={{ width: cardWidth }}>
          <AnimalCard card={item} onPress={() => onOpen(item.id)} />
        </View>
      )}
      contentContainerStyle={styles.list}
      {...(columns > 1 ? { columnWrapperStyle: styles.row } : {})}
    />
  );
}

const styles = StyleSheet.create({
  list: { padding: theme.space[3], paddingTop: theme.space[1], paddingBottom: theme.space[4], gap: theme.space[2] },
  row: { gap: theme.space[2] },
});
