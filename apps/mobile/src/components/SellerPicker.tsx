import { theme } from '@maatusanthai/shared';
import { useQuery } from '@tanstack/react-query';
import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { DraftSeller } from '../drafts/types';
import { useI18n } from '../i18n';
import { api, unwrap } from '../lib/api';
import { page, text } from '../styles';
import { Button } from './Button';
import { ScreenHeader } from './ScreenHeader';
import { ErrorState, Loading } from './ScreenState';
import { SELLERS_KEY, SellerForm, type Seller } from './SellerForm';

interface Props {
  /** undefined: not chosen yet. null: the broker's own animal. */
  value: DraftSeller | null | undefined;
  /** The full entry, so the post can start with that person's village. null: the broker's own animal. */
  onChange: (seller: Seller | null) => void;
}

/** A broker says whose animal this is: their own, or one of the people in their private list. */
export function SellerPicker({ value, onChange }: Props) {
  const { app } = useI18n();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const sellers = useQuery({ queryKey: SELLERS_KEY, queryFn: () => unwrap(api.GET('/me/sellers')), enabled: open });
  const shown = value === undefined ? null : value === null ? app.broker.ownAnimal : value.name;

  function close() {
    setOpen(false);
    setAdding(false);
  }
  function choose(seller: Seller | null) {
    onChange(seller);
    close();
  }

  return (
    <View style={styles.wrap}>
      <Text style={text('label', 'semibold')}>{app.broker.whose}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={app.broker.whose} accessibilityValue={{ text: shown ?? '' }} onPress={() => setOpen(true)} style={styles.field} testID="seller-open">
        <Text style={[text('body', shown ? 'semibold' : 'regular'), shown ? styles.chosen : styles.muted]}>{shown ?? app.broker.choose}</Text>
      </Pressable>
      <Modal visible={open} animationType="none" onRequestClose={() => (adding ? setAdding(false) : close())} supportedOrientations={['portrait', 'landscape']}>
        <View style={styles.sheet}>
          <ScreenHeader title={adding ? app.broker.add : app.broker.whose} onBack={() => (adding ? setAdding(false) : close())} />
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
            {adding ? (
              <SellerForm onSaved={choose} />
            ) : (
              <>
                <Button label={app.broker.ownAnimal} variant="secondary" onPress={() => choose(null)} testID="own-animal" />
                <Button label={app.broker.add} variant="secondary" onPress={() => setAdding(true)} testID="add-seller" />
                {sellers.isPending ? (
                  <Loading />
                ) : sellers.isError ? (
                  <ErrorState error={sellers.error} onRetry={() => void sellers.refetch()} />
                ) : (
                  sellers.data.map((seller) => (
                    <Pressable key={seller.id} accessibilityRole="button" accessibilityLabel={seller.name} onPress={() => choose(seller)} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                      <Text style={text('body', 'semibold')}>{seller.name}</Text>
                      <Text style={[text('label'), styles.muted]}>{seller.place}</Text>
                    </Pressable>
                  ))
                )}
              </>
            )}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: theme.space[1] },
  field: { minHeight: theme.touchTarget, justifyContent: 'center', borderWidth: 1, borderColor: theme.color.borderInput, borderRadius: theme.radius.tile, paddingHorizontal: theme.space[3], paddingVertical: theme.space[2], backgroundColor: theme.color.surface },
  sheet: { flex: 1, backgroundColor: theme.color.cream },
  body: { ...page, padding: theme.space[4], gap: theme.space[2] },
  chosen: { color: theme.color.primary },
  muted: { color: theme.color.textMuted },
  pressed: { opacity: 0.8 },
  row: { minHeight: theme.touchTarget, justifyContent: 'center', paddingVertical: theme.space[2], borderBottomWidth: 1, borderBottomColor: theme.color.border },
});
