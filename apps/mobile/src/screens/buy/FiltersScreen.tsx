import Geolocation from '@react-native-community/geolocation';
import { theme } from '@maatusanthai/shared';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '../../components/Button';
import { ChipGroup } from '../../components/ChipGroup';
import { ScreenHeader } from '../../components/ScreenHeader';
import { VillagePicker } from '../../components/VillagePicker';
import { fill, useI18n } from '../../i18n';
import { askLocation } from '../../lib/location';
import { page, text } from '../../styles';
import { NO_FILTERS, type Filters, type PlaceLevel } from './filters';

const RADII = [10, 25, 50, 100] as const;
const PRICES = [10000, 25000, 50000, 100000];

export function FiltersScreen({ value, onApply, onBack }: { value: Filters; onApply: (filters: Filters) => void; onBack: () => void }) {
  const { app } = useI18n();
  const [filters, setFilters] = useState<Filters>(value);
  const [locating, setLocating] = useState(false);
  const [locationOff, setLocationOff] = useState(false);

  async function chooseRadius(radiusKm: (typeof RADII)[number]) {
    if (filters.distance) {
      setFilters({ ...filters, place: null, distance: { ...filters.distance, radiusKm } });
      return;
    }
    setLocating(true);
    setLocationOff(false);
    const granted = await askLocation('coarse');
    if (!granted) {
      setLocationOff(true);
      setLocating(false);
      return;
    }
    Geolocation.getCurrentPosition(
      (position) => {
        setFilters((now) => ({ ...now, place: null, distance: { radiusKm, latitude: position.coords.latitude, longitude: position.coords.longitude } }));
        setLocating(false);
      },
      () => {
        setLocationOff(true);
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 },
    );
  }

  const levels: { value: PlaceLevel; label: string }[] = [
    { value: 'village', label: app.location.village },
    { value: 'taluk', label: app.location.taluk },
    { value: 'district', label: app.location.district },
  ];

  return (
    <View style={styles.screen}>
      <ScreenHeader title={app.buy.filters} onBack={onBack} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <Text style={text('label')}>{app.buy.placeOrDistance}</Text>
        <Text style={text('heading', 'semibold')}>{app.buy.nearMe}</Text>
        <ChipGroup options={RADII.map((km) => ({ value: km, label: fill(app.buy.km, { km }) }))} value={filters.distance?.radiusKm ?? null} onChange={(km) => void chooseRadius(km)} />
        {locating && <Text style={text('label')}>{app.location.useMyLocation}…</Text>}
        {locationOff && <Text style={[text('label'), styles.muted]}>{app.location.locationOff}</Text>}

        <VillagePicker
          label={app.location.searchVillage}
          value={filters.place ? { stateId: 0, districtId: filters.place.districtId, talukId: filters.place.talukId, villageId: filters.place.villageId, label: filters.place.label } : null}
          onChange={(place) => setFilters({ ...filters, distance: null, place: { level: filters.place?.level ?? 'taluk', villageId: place.villageId, talukId: place.talukId, districtId: place.districtId, label: place.label } })}
        />
        {filters.place && <Text style={text('label')}>{app.location.searchIn}</Text>}
        {filters.place && <ChipGroup options={levels} value={filters.place.level} onChange={(level) => filters.place && setFilters({ ...filters, place: { ...filters.place, level } })} />}

        <Text style={text('heading', 'semibold')}>{app.add.price}</Text>
        <ChipGroup
          options={[{ value: 0, label: app.buy.anyPrice }, ...PRICES.map((p) => ({ value: p, label: fill(app.buy.priceUpTo, { price: p.toLocaleString('en-IN') }) }))]}
          value={filters.maxPriceRupees ?? 0}
          onChange={(p) => setFilters({ ...filters, maxPriceRupees: p === 0 ? null : p })}
        />
        <Button label={app.buy.apply} onPress={() => onApply(filters)} testID="apply-filters" />
        <Button label={app.buy.clear} variant="secondary" onPress={() => setFilters(NO_FILTERS)} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.background },
  body: { ...page, padding: theme.space[4], gap: theme.space[3] },
  muted: { color: theme.color.textMuted },
});
