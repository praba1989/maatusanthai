import { theme } from '@maatusanthai/shared';
import React from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';
import { text } from '../styles';
import { Button } from './Button';

/** A yes / no question. Our own dialog, so it uses the app's font, size and language. */
export function ConfirmDialog({ visible, message, onYes, onNo, danger }: { visible: boolean; message: string; onYes: () => void; onNo: () => void; danger?: boolean }) {
  const { app } = useI18n();
  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onNo}>
      <View style={styles.backdrop}>
        <View style={styles.scrim} />
        <View style={styles.box} accessibilityViewIsModal>
          <Text style={text('body')}>{message}</Text>
          <View style={styles.actions}>
            <Button label={app.no} variant="secondary" onPress={onNo} style={styles.action} />
            <Button label={app.yes} variant={danger ? 'danger' : 'main'} onPress={onYes} style={styles.action} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', padding: theme.space[4] },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: theme.color.text, opacity: 0.5 },
  box: { width: '100%', maxWidth: 480, alignSelf: 'center', backgroundColor: theme.color.surface, borderRadius: theme.radius.panel, padding: theme.space[4], gap: theme.space[4] },
  actions: { flexDirection: 'row', gap: theme.space[2] },
  action: { flex: 1, alignSelf: 'auto' },
});
