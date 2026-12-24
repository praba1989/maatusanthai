import { theme } from '@maatusanthai/shared';
import React from 'react';
import { StyleSheet, Text } from 'react-native';

import { text } from '../styles';

/** The answer to what the user just did. It stays at the bottom edge, so it is seen on long pages too. */
export function MessageBar({ message }: { message: string | null }) {
  if (message === null) return null;
  return (
    <Text style={[text('body'), styles.bar]} accessibilityRole="alert">
      {message}
    </Text>
  );
}

const styles = StyleSheet.create({
  bar: { color: theme.color.text, backgroundColor: theme.color.surface, borderTopWidth: 1, borderTopColor: theme.color.border, paddingHorizontal: theme.space[3], paddingTop: theme.space[2], paddingBottom: theme.space[4] },
});
