import { theme } from '@maatusanthai/shared';
import { useQueryClient } from '@tanstack/react-query';
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { useAuth } from '../../auth';
import { AnimalTypePicker } from '../../components/AnimalTypePicker';
import { Button } from '../../components/Button';
import { ChipGroup } from '../../components/ChipGroup';
import { PinMap } from '../../components/PinMap';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Loading, OfflineBanner, useOnline } from '../../components/ScreenState';
import { StepHeader } from '../../components/StepHeader';
import { TextField } from '../../components/TextField';
import { VillagePicker } from '../../components/VillagePicker';
import { newId, useDrafts } from '../../drafts/DraftsProvider';
import { isTooYoung, missingFields, type MissingField } from '../../drafts/fields';
import type { Draft, MediaKind } from '../../drafts/types';
import { fill, useI18n } from '../../i18n';
import { api, ApiFailure, unwrap } from '../../lib/api';
import { deleteFile } from '../../lib/files';
import { useMasterData } from '../../lib/masterData';
import { pickMedia, type PickSource } from '../../lib/pickMedia';
import { text } from '../../styles';
import { MediaList } from './MediaList';

const STEP_KEYS = ['type', 'details', 'media', 'location', 'review'] as const;
const DECLARATION_ITEMS = ['owner', 'true', 'age', 'slaughter'] as const;

export function AddAnimalScreen({ localId, onDone, onBack }: { localId: string; onDone: () => void; onBack: () => void }) {
  const { app, t, language } = useI18n();
  const { user } = useAuth();
  const master = useMasterData();
  const client = useQueryClient();
  const online = useOnline();
  const { drafts, get, update, sync, discard } = useDrafts();
  const draft = drafts.find((d) => d.localId === localId);
  const [agreed, setAgreed] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // Send changes a moment after the seller stops typing.
  const updatedAt = draft?.updatedAt;
  useEffect(() => {
    if (!updatedAt || !online) return;
    const timer = setTimeout(() => void sync(localId), 1500);
    return () => clearTimeout(timer);
  }, [updatedAt, online, sync, localId]);

  if (!draft || master.query.isPending) return <Loading />;
  const current: Draft = draft;
  const step = current.step;
  const set = (change: Partial<Draft>) => update(localId, (d) => ({ ...d, ...change }));
  const type = master.typeById(current.animalTypeId);
  const name = (item: { name_en: string; name_ta: string }) => (language === 'ta' ? item.name_ta : item.name_en);

  const missingLabel: Record<MissingField, string> = {
    type: app.add.stepTitles.type,
    age: app.add.ageYears,
    price: app.add.price,
    place: app.profile.village,
    point: app.location.pinTitle,
    photo: app.add.photosNeeded,
  };

  function canLeave(n: number): string | null {
    const missing = missingFields(current);
    if (n === 1 && missing.includes('type')) return fill(app.add.missing, { fields: missingLabel.type });
    if (n === 2) {
      if (isTooYoung(current)) return app.add.tooYoung;
      const needed = missing.filter((m) => m === 'age' || m === 'price');
      if (needed.length) return fill(app.add.missing, { fields: needed.map((m) => missingLabel[m]).join(', ') });
    }
    if (n === 3 && missing.includes('photo') && current.serverId === null) return app.add.photosNeeded;
    if (n === 4) {
      const needed = missing.filter((m) => m === 'place' || m === 'point');
      if (needed.length) return fill(app.add.missing, { fields: needed.map((m) => missingLabel[m]).join(', ') });
    }
    return null;
  }

  function next() {
    const problem = canLeave(step);
    setMessage(problem);
    if (!problem) set({ step: Math.min(5, step + 1) });
  }

  async function addMedia(kind: MediaKind, source: PickSource) {
    const media = await pickMedia(kind, source, newId());
    if (media) update(localId, (d) => ({ ...d, media: [...d.media, media] }));
  }

  async function removeMedia(mediaLocalId: string) {
    const media = current.media.find((m) => m.localId === mediaLocalId);
    update(localId, (d) => ({ ...d, media: d.media.filter((m) => m.localId !== mediaLocalId) }));
    if (media) {
      await deleteFile(media.path);
      if (media.serverId !== null && current.serverId !== null) {
        try {
          await unwrap(api.DELETE('/listings/{listing_id}/media/{media_id}', { params: { path: { listing_id: current.serverId, media_id: media.serverId } } }));
        } catch {
          /* removed on the server later by the clean-up job */
        }
      }
    }
  }

  async function submit() {
    if (!user?.alternate_phone_last4) {
      setMessage(app.add.needAlternate);
      return;
    }
    if (!online) {
      setMessage(app.offlineSaved);
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await sync(localId);
      const fresh = get(localId) ?? current; // the latest copy, after the sync above
      if (fresh.serverId === null || fresh.media.some((m) => m.state !== 'uploaded')) {
        setMessage(fresh.media.some((m) => m.state === 'failed') ? app.add.uploadFailed : app.add.processing);
        return;
      }
      const listingId = fresh.serverId;
      // Photos are processed on the server; wait a little if they are not ready yet.
      for (let attempt = 0; ; attempt += 1) {
        try {
          await unwrap(api.POST('/listings/{listing_id}/submit', { params: { path: { listing_id: listingId } }, body: { declaration_accepted: true, declaration_version: master.declarationVersion } }));
          break;
        } catch (failure) {
          if (failure instanceof ApiFailure && failure.code === 'media_not_ready' && attempt < 10) {
            setMessage(app.add.processing);
            await new Promise<void>((resolve) => setTimeout(() => resolve(), 3000));
            continue;
          }
          throw failure;
        }
      }
      await discard(localId);
      void client.invalidateQueries({ queryKey: ['my-listings'] });
      onDone();
    } catch (failure) {
      const code = failure instanceof ApiFailure ? failure.code : 'error';
      if (code === 'alternate_phone_required') setMessage(app.add.needAlternate);
      else if (code === 'animal_too_young') setMessage(app.add.tooYoung);
      else if (code === 'phone_number_in_text') setMessage(app.add.descriptionHint);
      else if (code === 'offline') setMessage(app.offlineSaved);
      else setMessage(t.common.error);
    } finally {
      setBusy(false);
    }
  }

  const allAgreed = DECLARATION_ITEMS.every((key) => agreed[key]);
  const milkKinds = ['cow', 'buffalo', 'goat'];

  return (
    <View style={styles.screen}>
      <ScreenHeader title={app.sell.addAnimal} onBack={step > 1 ? () => set({ step: step - 1 }) : onBack} />
      <OfflineBanner message={app.offlineSaved} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <StepHeader step={step} title={app.add.stepTitles[STEP_KEYS[step - 1] ?? 'type']} />

        {step === 1 && <AnimalTypePicker types={master.types} value={current.animalTypeId} onChange={(id) => set({ animalTypeId: id, breedId: null })} />}

        {step === 2 && (
          <>
            {type && type.breeds.length > 0 && (
              <>
                <Text style={text('label', 'semibold')}>{app.add.breed}</Text>
                <ChipGroup options={[...type.breeds.map((b) => ({ value: b.id, label: name(b) })), { value: 0, label: app.add.noBreed }]} value={current.breedId ?? 0} onChange={(id) => set({ breedId: id === 0 ? null : id })} />
              </>
            )}
            <Text style={text('label', 'semibold')}>{app.add.sex}</Text>
            <ChipGroup options={[{ value: 'female' as const, label: app.add.female }, { value: 'male' as const, label: app.add.male }]} value={current.sex || null} onChange={(sex) => set({ sex })} />
            <View style={styles.pair}>
              <View style={styles.half}>
                <TextField label={app.add.ageYears} value={current.ageYears} onChangeText={(v) => set({ ageYears: v.replace(/\D/g, '').slice(0, 2) })} keyboardType="number-pad" testID="age-years" />
              </View>
              <View style={styles.half}>
                <TextField label={app.add.ageMonths} value={current.ageMonths} onChangeText={(v) => set({ ageMonths: v.replace(/\D/g, '').slice(0, 2) })} keyboardType="number-pad" />
              </View>
            </View>
            {type && milkKinds.includes(type.code) && current.sex !== 'male' && (
              <TextField label={app.add.milk} value={current.milk} onChangeText={(v) => set({ milk: v.replace(/[^0-9.]/g, '').slice(0, 4) })} keyboardType="decimal-pad" />
            )}
            <TextField label={app.add.price} hint={app.add.priceNegotiable} value={current.price} onChangeText={(v) => set({ price: v.replace(/\D/g, '').slice(0, 8) })} keyboardType="number-pad" testID="price" />
            <TextField label={app.add.description} hint={app.add.descriptionHint} value={current.description} onChangeText={(v) => set({ description: v })} multiline maxLength={1000} />
          </>
        )}

        {step === 3 && (
          <>
            <Text style={text('body')}>{app.add.photosNeeded}</Text>
            <MediaList media={current.media} onRemove={(id) => void removeMedia(id)} onRetry={() => void sync(localId)} />
            <Button label={app.add.addPhoto} variant="secondary" onPress={() => void addMedia('photo', 'camera')} />
            <Button label={app.add.choosePhoto} variant="secondary" onPress={() => void addMedia('photo', 'gallery')} />
            {!current.media.some((m) => m.kind === 'video') && <Button label={app.add.addVideo} variant="secondary" onPress={() => void addMedia('video', 'camera')} />}
            <Button label={app.add.addPaper} variant="secondary" onPress={() => void addMedia('document', 'camera')} />
          </>
        )}

        {step === 4 && (
          <>
            <VillagePicker label={app.profile.village} value={current.place} onChange={(place) => set({ place })} />
            <PinMap value={current.point} onChange={(point) => set({ point })} />
          </>
        )}

        {step === 5 && (
          <>
            <Text style={text('heading', 'semibold')}>{app.add.declaration}</Text>
            {DECLARATION_ITEMS.map((key) => (
              <View key={key} style={styles.declare}>
                <Switch value={agreed[key] ?? false} onValueChange={(on) => setAgreed({ ...agreed, [key]: on })} accessibilityLabel={app.add.declarationItems[key]} trackColor={{ true: theme.color.primary, false: theme.color.border }} />
                <Text style={[text('body'), styles.flex]}>{app.add.declarationItems[key]}</Text>
              </View>
            ))}
          </>
        )}

        {message && (
          <Text style={[text('body'), styles.message]} accessibilityRole="alert">
            {message}
          </Text>
        )}
        {step < 5 ? (
          <Button label={app.next} onPress={next} testID="next" />
        ) : (
          <Button label={app.add.submit} onPress={() => void submit()} loading={busy} disabled={!allAgreed} testID="submit" />
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.background },
  body: { padding: theme.space[4], gap: theme.space[3] },
  pair: { flexDirection: 'row', gap: theme.space[2] },
  half: { flex: 1 },
  declare: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2], minHeight: theme.touchTarget },
  flex: { flex: 1 },
  message: { color: theme.color.danger },
});
