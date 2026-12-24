import { theme } from '@maatusanthai/shared';
import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { Button } from '../../components/Button';
import { useOnline } from '../../components/ScreenState';
import type { DraftMedia } from '../../drafts/types';
import { fill, useI18n } from '../../i18n';
import { keptPath } from '../../lib/files';
import { text } from '../../styles';

/** Each file with its upload state: progress, waiting for internet, failed with retry. */
export function MediaList({ media, onRemove, onRetry }: { media: DraftMedia[]; onRemove: (localId: string) => void; onRetry: () => void }) {
  const { app } = useI18n();
  const online = useOnline();
  return (
    <View style={styles.list}>
      {media.map((item) => (
        <View key={item.localId} style={styles.item}>
          {item.kind === 'photo' ? <Image source={{ uri: item.path ? `file://${keptPath(item.path)}` : (item.remoteUrl ?? undefined) }} style={styles.thumb} /> : <View style={[styles.thumb, styles.fileThumb]}><Text style={text('label', 'semibold')}>{item.kind === 'video' ? '▶' : 'PDF'}</Text></View>}
          <View style={styles.info}>
            {item.state === 'uploading' && (
              <>
                <Text style={text('label')}>{fill(app.add.uploading, { percent: Math.round(item.progress * 100) })}</Text>
                <View style={styles.track}>
                  <View style={[styles.bar, { width: `${Math.round(item.progress * 100)}%` }]} />
                </View>
              </>
            )}
            {item.state === 'waiting' && <Text style={[text('label'), styles.muted]}>{online ? app.add.processing : app.add.waitingForInternet}</Text>}
            {item.state === 'uploaded' && <Text style={[text('label'), styles.ok]}>✓</Text>}
            {item.state === 'failed' && (
              <>
                <Text style={[text('label'), styles.error]}>{app.add.uploadFailed}</Text>
                <Button label={app.add.retry} variant="secondary" onPress={onRetry} />
              </>
            )}
          </View>
          <Button label={app.add.remove} variant="danger" onPress={() => onRemove(item.localId)} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: theme.space[2] },
  item: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2], backgroundColor: theme.color.surface, borderRadius: theme.radius.field, padding: theme.space[2], borderWidth: 1, borderColor: theme.color.border },
  thumb: { width: 72, height: 54, borderRadius: theme.radius.field, backgroundColor: theme.color.primaryTint },
  fileThumb: { alignItems: 'center', justifyContent: 'center' },
  info: { flex: 1, gap: theme.space[1] },
  track: { height: 6, borderRadius: 3, backgroundColor: theme.color.border, overflow: 'hidden' },
  bar: { height: 6, backgroundColor: theme.color.primary },
  muted: { color: theme.color.textMuted },
  ok: { color: theme.color.primary },
  error: { color: theme.color.danger },
});
