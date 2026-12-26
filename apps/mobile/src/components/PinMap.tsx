import Geolocation from '@react-native-community/geolocation';
import { theme } from '@maatusanthai/shared';
import React, { useRef, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import MapView, { type Region } from 'react-native-maps';

import { useI18n } from '../i18n';
import { askLocation } from '../lib/location';
import { useHasMap } from '../lib/maps';
import { text } from '../styles';
import { Button } from './Button';
import { Icon } from './Icon';

const TAMIL_NADU: Region = { latitude: 11.1271, longitude: 78.6569, latitudeDelta: 4, longitudeDelta: 4 };

/** Zoomed out further than this (about 10 km on the screen), the pin does not say where the animal is. */
const CLOSE_ENOUGH = 0.1;

/** The first fix can take longer than this indoors, but without a map the seller has no other way. */
const WAIT_MS = 15_000;
const WAIT_WITHOUT_MAP_MS = 30_000;

/** The pin stays in the middle; the seller moves the map under it. Without a map, only the phone's own place counts. */
export function PinMap({ value, onChange }: { value: { latitude: number; longitude: number } | null; onChange: (point: { latitude: number; longitude: number } | null) => void }) {
  const { app } = useI18n();
  const hasMap = useHasMap();
  const map = useRef<MapView>(null);
  const [locating, setLocating] = useState(false);
  const [locationOff, setLocationOff] = useState(false);
  const initial: Region = value ? { ...value, latitudeDelta: 0.01, longitudeDelta: 0.01 } : TAMIL_NADU;

  async function locateMe() {
    setLocating(true);
    setLocationOff(false);
    if (!(await askLocation('fine'))) {
      setLocationOff(true);
      setLocating(false);
      return;
    }
    Geolocation.getCurrentPosition(
      (position) => {
        const point = { latitude: position.coords.latitude, longitude: position.coords.longitude };
        onChange(point);
        map.current?.animateToRegion({ ...point, latitudeDelta: 0.01, longitudeDelta: 0.01 }, 0);
        setLocating(false);
      },
      () => {
        setLocationOff(true);
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: hasMap ? WAIT_MS : WAIT_WITHOUT_MAP_MS, maximumAge: 60000 },
    );
  }

  if (!hasMap) {
    return (
      <View style={styles.wrap}>
        <Text style={text('body', 'semibold')}>{app.location.hereTitle}</Text>
        <Text style={text('body')}>{app.location.hereHint}</Text>
        {value && !locating && (
          <View style={styles.saved} accessibilityLiveRegion="polite">
            <Icon name="check" color={theme.color.primary} />
            <Text style={[text('body', 'semibold'), styles.green]}>{app.location.hereSaved}</Text>
          </View>
        )}
        <Button label={value ? app.location.hereAgain : app.location.useMyLocation} variant={value ? 'secondary' : 'strong'} onPress={() => void locateMe()} loading={locating} testID="use-my-location" />
        {locationOff && (
          <>
            <Text style={text('label', 'semibold')}>{app.location.hereFailed}</Text>
            <Button label={app.location.openSettings} variant="secondary" onPress={() => void Linking.openSettings()} />
          </>
        )}
        <Text style={[text('label'), styles.muted]}>{app.location.pinHint}</Text>
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <Text style={text('body', 'semibold')}>{app.location.pinTitle}</Text>
      <View style={styles.mapBox}>
        <MapView
          ref={map}
          style={StyleSheet.absoluteFill}
          initialRegion={initial}
          onRegionChangeComplete={(region) => onChange(region.latitudeDelta <= CLOSE_ENOUGH ? { latitude: region.latitude, longitude: region.longitude } : null)}
          toolbarEnabled={false}
        />
        <View pointerEvents="none" style={styles.pinBox}>
          <View style={styles.pin} />
          <View style={styles.pinStem} />
        </View>
      </View>
      {!value && <Text style={text('label', 'semibold')}>{app.location.pinZoom}</Text>}
      <Button label={app.location.useMyLocation} variant="secondary" onPress={() => void locateMe()} loading={locating} />
      {locationOff && <Text style={[text('label'), styles.muted]}>{app.location.locationOff}</Text>}
      <Text style={[text('label'), styles.muted]}>{app.location.pinHint}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  saved: { flexDirection: 'row', alignItems: 'center', gap: theme.space[1] },
  green: { color: theme.color.primary, flexShrink: 1 },
  wrap: { gap: theme.space[2] },
  mapBox: { height: 280, borderRadius: theme.radius.panel, overflow: 'hidden', borderWidth: 1, borderColor: theme.color.border },
  pinBox: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  pin: { width: 24, height: 24, borderRadius: 12, backgroundColor: theme.color.danger, borderWidth: 3, borderColor: theme.color.surface, marginTop: -28 },
  pinStem: { width: 3, height: 12, backgroundColor: theme.color.danger },
  muted: { color: theme.color.textMuted },
});
