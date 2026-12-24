import { theme } from '@maatusanthai/shared';
import React from 'react';
import { Image, StyleSheet, useWindowDimensions, View } from 'react-native';

import { animalPhotos } from './animalPhotos';

const DESIGN = 360; // the picture is drawn for this width and grows with the screen

/** The picture on the first page: animal photos in circles on green and turmeric shapes. */
export function Welcome() {
  const { width, height } = useWindowDimensions();
  const scale = Math.min(width / DESIGN, (height * 0.42) / 330);
  const s = (n: number) => n * scale;
  const left = (width - s(DESIGN)) / 2;
  const circle = (code: string, size: number, x: number, y: number) => {
    const photo = animalPhotos[code];
    return photo ? <Image key={code} source={photo} style={[styles.circle, { width: s(size), height: s(size), borderRadius: s(size) / 2, left: left + s(x), top: s(y) }]} accessibilityIgnoresInvertColors /> : null;
  };
  return (
    <View style={{ height: s(340) }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[styles.green, { height: s(340), borderBottomRightRadius: s(220), borderBottomLeftRadius: s(90) }]} />
      <View style={[styles.yellow, { width: left + s(180), height: s(150), borderBottomRightRadius: s(150) }]} />
      {circle('bull', 196, 30, 122)}
      {circle('goat', 100, 236, 56)}
      {circle('buffalo', 84, 246, 184)}
      {circle('sheep', 74, 52, 40)}
    </View>
  );
}

const styles = StyleSheet.create({
  green: { position: 'absolute', left: 0, right: 0, top: 0, backgroundColor: theme.color.primary },
  yellow: { position: 'absolute', left: 0, top: 0, backgroundColor: theme.color.accent },
  circle: { position: 'absolute', borderWidth: 4, borderColor: theme.color.surface },
});
