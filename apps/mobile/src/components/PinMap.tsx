import Geolocation from '@react-native-community/geolocation';
import { theme } from '@maatusanthai/shared';
import React, { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { type Region } from 'react-native-maps';

import { useI18n } from '../i18n';
import { askLocation } from '../lib/location';
import { text } from '../styles';
import { Button } from './Button';

const TAMIL_NADU: Region = { latitude: 11.1271, longitude: 78.6569, latitudeDelta: 4, longitudeDelta: 4 };

/** Zoomed out further than this (about 10 km on the screen), the pin does not say where the animal is. */
const CLOSE_ENOUGH = 0.1;

/** The pin stays in the middle; the seller moves the map under it. */
export function PinMap({ value, onChange }: { value: { latitude: number; longitude: number } | null; onChange: (point: { latitude: number; longitude: number } | null) => void }) {
  const { app } = useI18n();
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
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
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
  wrap: { gap: theme.space[2] },
  mapBox: { height: 280, borderRadius: theme.radius.panel, overflow: 'hidden', borderWidth: 1, borderColor: theme.color.border },
  pinBox: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  pin: { width: 24, height: 24, borderRadius: 12, backgroundColor: theme.color.danger, borderWidth: 3, borderColor: theme.color.surface, marginTop: -28 },
  pinStem: { width: 3, height: 12, backgroundColor: theme.color.danger },
  muted: { color: theme.color.textMuted },
});
