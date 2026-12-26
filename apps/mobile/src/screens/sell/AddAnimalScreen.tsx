import { formatRupees, theme } from '@maatusanthai/shared';
import { useQueryClient } from '@tanstack/react-query';
import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { useAuth } from '../../auth';
import { AnimalTypePicker } from '../../components/AnimalTypePicker';
import { Button } from '../../components/Button';
import { ChipGroup } from '../../components/ChipGroup';
import { PinMap } from '../../components/PinMap';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Loading, OfflineBanner, useOnline } from '../../components/ScreenState';
import { SellerPicker } from '../../components/SellerPicker';
import { StepHeader } from '../../components/StepHeader';
import { TextField } from '../../components/TextField';
import { VillagePicker } from '../../components/VillagePicker';
import { newId, useDrafts } from '../../drafts/DraftsProvider';
import { brokerPrice, isTooYoung, missingFields, type MissingField } from '../../drafts/fields';
import { NO_LISTING_CHANGES } from '../../drafts/sync';
import { isUntouched, type Draft, type MediaKind } from '../../drafts/types';
import { fill, useI18n } from '../../i18n';
import { api, ApiFailure, patch, unwrap } from '../../lib/api';
import { deleteFile } from '../../lib/files';
import { useHasMap } from '../../lib/maps';
import { useMasterData } from '../../lib/masterData';
import { pickMedia, type PickSource } from '../../lib/pickMedia';
import { page, text } from '../../styles';
import { MediaList } from './MediaList';

const STEP_KEYS = ['type', 'details', 'media', 'location', 'review'] as const;
const DECLARATION_ITEMS = ['owner', 'true', 'age', 'slaughter'] as const;

export function AddAnimalScreen({ localId, onDone, onBack, onProfile }: { localId: string; onDone: () => void; onBack: () => void; onProfile: () => void }) {
  const { app, t, language } = useI18n();
  const { user } = useAuth();
  const master = useMasterData();
  const hasMap = useHasMap();
  const client = useQueryClient();
  const online = useOnline();
  const { drafts, get, update, sync, discard } = useDrafts();
  const draft = drafts.find((d) => d.localId === localId);
  const [agreed, setAgreed] = useState<Record<string, boolean>>({});
  const [choosing, setChoosing] = useState<MediaKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const needsNumber = message === app.add.needAlternate;

  // Leaving before choosing anything keeps no empty post, also with the phone's own back button.
  useEffect(
    () => () => {
      const left = get(localId);
      if (left && isUntouched(left)) void discard(localId);
    },
    [get, discard, localId],
  );

  // Every step starts at the top of its page.
  const stepNow = draft?.step;
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => scroll.current?.scrollTo({ y: 0, animated: false }), [stepNow]);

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
  const isBroker = user?.account_type === 'broker';
  // A price saved without the two amounts counts as the seller's price until the broker changes it.
  const ownerPrice = current.ownerPrice || current.price;
  const margin = current.margin ?? '';
  const set = (change: Partial<Draft>) => {
    setMessage(null);
    update(localId, (d) => ({ ...d, ...change }));
  };
  /** Why the server refused something, in the seller's words. */
  const reasonFor = (code: string): string => {
    if (code === 'alternate_phone_required') return app.add.needAlternate;
    if (code === 'animal_too_young') return app.add.tooYoung;
    if (code === 'phone_number_in_text') return app.add.descriptionHint;
    if (code === 'offline') return app.offlineSaved;
    if (code === 'videos_off') return app.add.videosOff;
    if (code === 'upload_failed') return app.add.uploadStopped;
    if (code === 'media_not_ready') return app.add.stillPreparing;
    if (code === 'broker_rejected') return app.broker.errors.broker_rejected;
    return t.common.error;
  };
  // While sending, the seller sees how far the photos and the video are.
  const uploading = busy ? current.media.find((m) => m.state === 'uploading') : undefined;
  const shown = uploading ? fill(app.add.uploading, { percent: Math.round(uploading.progress * 100) }) : message ?? (current.syncError ? reasonFor(current.syncError) : null);
  const type = master.typeById(current.animalTypeId);
  const name = (item: { name_en: string; name_ta: string }) => (language === 'ta' ? item.name_ta : item.name_en);

  const missingLabel: Record<MissingField, string> = {
    type: app.add.stepTitles.type,
    age: app.add.ageYears,
    price: app.add.price,
    place: app.profile.village,
    point: hasMap ? app.location.pinTitle : app.location.hereTitle,
    photo: app.add.photosNeeded,
  };

  function canLeave(n: number): string | null {
    const missing = missingFields(current);
    if (n === 1 && missing.includes('type')) return fill(app.add.missing, { fields: missingLabel.type });
    if (n === 1 && isBroker && current.seller === undefined) return fill(app.add.missing, { fields: app.broker.whose });
    if (n === 2) {
      if (isTooYoung(current)) return app.add.tooYoung;
      const needed = missing.filter((m) => m === 'age' || m === 'price');
      if (needed.length) return fill(app.add.missing, { fields: needed.map((m) => missingLabel[m]).join(', ') });
    }
    if (n === 3 && missing.includes('photo')) return app.add.photosNeeded;
    if (n === 4) {
      const needed = missing.filter((m) => m === 'place' || m === 'point');
      if (needed.length) return fill(app.add.missing, { fields: needed.map((m) => missingLabel[m]).join(', ') });
    }
    return null;
  }

  function next() {
    const problem = canLeave(step);
    if (problem) setMessage(problem);
    else set({ step: Math.min(5, step + 1) });
  }

  async function addMedia(kind: MediaKind, source: PickSource) {
    setMessage(null);
    setChoosing(null);
    try {
      const media = await pickMedia(kind, source, newId());
      if (media) update(localId, (d) => ({ ...d, media: [...d.media, media] }));
    } catch {
      setMessage(app.add.pickFailed);
    }
  }

  /** A video or paper can be new or already on the phone. */
  function sources(kind: MediaKind) {
    return (
      <View style={styles.sources}>
        <Button label={app.add.useCamera} onPress={() => void addMedia(kind, 'camera')} />
        <Button label={app.add.choosePhoto} onPress={() => void addMedia(kind, 'gallery')} />
      </View>
    );
  }

  async function removeMedia(mediaLocalId: string) {
    const media = current.media.find((m) => m.localId === mediaLocalId);
    if (!media) return;
    setMessage(null);
    if (media.serverId !== null && current.serverId !== null) {
      try {
        await unwrap(api.DELETE('/listings/{listing_id}/media/{media_id}', { params: { path: { listing_id: current.serverId, media_id: media.serverId } } }));
      } catch (failure) {
        // Say so, or the post would still be sent with this file.
        const code = failure instanceof ApiFailure ? failure.code : 'error';
        if (code !== 'not_found') {
          setMessage(code === 'offline' ? t.common.offline : t.common.error);
          return;
        }
      }
    }
    update(localId, (d) => ({ ...d, media: d.media.filter((m) => m.localId !== mediaLocalId) }));
    if (media.path) await deleteFile(media.path);
  }

  /** Sends every change and file, waiting for uploads that are still running. Gives the post's number on the server. */
  async function sendAll(): Promise<number> {
    await sync(localId, true);
    const fresh = get(localId) ?? current; // the latest copy, after the sync above
    if (fresh.syncError) throw new ApiFailure(400, fresh.syncError); // the server refused a change: do not send the old details
    if (fresh.media.some((m) => m.error === 'videos_off')) throw new ApiFailure(409, 'videos_off');
    if (fresh.serverId === null || fresh.media.some((m) => m.state !== 'uploaded')) throw new ApiFailure(0, 'upload_failed');
    return fresh.serverId;
  }

  /** Saves the post for the broker alone: no approval, and buyers never see it. */
  async function keepPrivate() {
    if (!online) {
      setMessage(app.offlineSaved);
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const listingId = await sendAll();
      await unwrap(api.PATCH('/listings/{listing_id}', { params: { path: { listing_id: listingId } }, body: patch(NO_LISTING_CHANGES, { is_private: true }) }));
      await discard(localId);
      void client.invalidateQueries({ queryKey: ['my-listings'] });
      onDone();
    } catch (failure) {
      setMessage(reasonFor(failure instanceof ApiFailure ? failure.code : 'error'));
    } finally {
      setBusy(false);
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
      const listingId = await sendAll();
      // Photos are processed on the server; wait a little if they are not ready yet.
      for (let attempt = 0; ; attempt += 1) {
        try {
          await unwrap(api.POST('/listings/{listing_id}/submit', { params: { path: { listing_id: listingId } }, body: { declaration_accepted: true, declaration_version: master.declarationVersion } }));
          break;
        } catch (failure) {
          if (failure instanceof ApiFailure && failure.code === 'media_not_ready' && attempt < 40) {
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
      setMessage(reasonFor(failure instanceof ApiFailure ? failure.code : 'error'));
    } finally {
      setBusy(false);
    }
  }

  const declarations = [
    ...DECLARATION_ITEMS.map((key) => ({ key: key as string, label: app.add.declarationItems[key] })),
    ...(isBroker && current.seller ? [{ key: 'ownerAgreed', label: app.broker.ownerAgreed }] : []),
  ];
  const allAgreed = declarations.every(({ key }) => agreed[key]);
  const milkKinds = ['cow', 'buffalo', 'goat'];

  return (
    <View style={styles.screen}>
      <ScreenHeader title={app.sell.addAnimal} onBack={step > 1 ? () => set({ step: step - 1 }) : onBack} />
      <OfflineBanner message={app.offlineSaved} />
      <ScrollView ref={scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <StepHeader step={step} title={app.add.stepTitles[STEP_KEYS[step - 1] ?? 'type']} />

        {step === 1 && (
          <>
            {isBroker && !current.sellerFixed && (
              <SellerPicker
                value={current.seller}
                onChange={(seller) =>
                  set(
                    seller === null
                      ? { seller: null }
                      : {
                          seller: { id: seller.id, name: seller.name },
                          // The animal is usually at the seller's place; step 4 can change it.
                          ...(current.place ? {} : { place: { stateId: seller.state_id, districtId: seller.district_id, talukId: seller.taluk_id, villageId: seller.village_id, label: seller.place } }),
                        },
                  )
                }
              />
            )}
            <AnimalTypePicker types={master.types} value={current.animalTypeId} onChange={(id) => set({ animalTypeId: id, breedId: null })} />
          </>
        )}

        {step === 2 && (
          <>
            {type && type.breeds.length > 0 && (
              <>
                <Text style={text('label', 'semibold')}>{app.add.breed}</Text>
                <ChipGroup options={[...type.breeds.map((b) => ({ value: b.id, label: name(b) })), { value: 0, label: app.add.noBreed }]} value={current.breedId ?? 0} onChange={(id) => set({ breedId: id === 0 ? null : id })} />
              </>
            )}
            <Text style={text('label', 'semibold')}>{app.add.sex}</Text>
            <ChipGroup options={[{ value: 'female' as const, label: app.add.female }, { value: 'male' as const, label: app.add.male }]} value={current.sex || null} onChange={(sex) => set(sex === 'male' ? { sex, milk: '' } : { sex })} />
            <View style={styles.pair}>
              <View style={styles.half}>
                <TextField label={app.add.ageYears} value={current.ageYears} onChangeText={(v) => set({ ageYears: v.replace(/\D/g, '').slice(0, 2) })} maxLength={2} keyboardType="number-pad" testID="age-years" />
              </View>
              <View style={styles.half}>
                <TextField label={app.add.ageMonths} value={current.ageMonths} onChangeText={(v) => set({ ageMonths: v.replace(/\D/g, '').slice(0, 2) })} maxLength={2} keyboardType="number-pad" />
              </View>
            </View>
            {type && milkKinds.includes(type.code) && current.sex !== 'male' && (
              <TextField label={app.add.milk} value={current.milk} onChangeText={(v) => set({ milk: v.replace(/[^0-9.]/g, '').slice(0, 4) })} maxLength={4} keyboardType="decimal-pad" />
            )}
            {isBroker ? (
              <>
                <View style={styles.pair}>
                  <View style={styles.half}>
                    <TextField label={app.broker.ownerPrice} value={ownerPrice} onChangeText={(v) => set(brokerPrice(v.replace(/\D/g, '').slice(0, 8), margin))} keyboardType="number-pad" testID="owner-price" />
                  </View>
                  <View style={styles.half}>
                    <TextField label={app.broker.margin} value={margin} onChangeText={(v) => set(brokerPrice(ownerPrice, v.replace(/\D/g, '').slice(0, 8)))} keyboardType="number-pad" testID="margin" />
                  </View>
                </View>
                <Text style={[text('label'), styles.muted]}>{app.broker.sumsHint}</Text>
                {current.price !== '' && <Text style={text('heading', 'semibold')}>{fill(app.broker.total, { price: formatRupees(Number(current.price) * 100) })}</Text>}
              </>
            ) : (
              <TextField label={app.add.price} hint={app.add.priceNegotiable} value={current.price} onChangeText={(v) => set({ price: v.replace(/\D/g, '').slice(0, 8), ownerPrice: '', margin: '' })} keyboardType="number-pad" testID="price" />
            )}
            <TextField label={app.add.description} hint={app.add.descriptionHint} value={current.description} onChangeText={(v) => set({ description: v })} multiline maxLength={1000} />
          </>
        )}

        {step === 3 && (
          <>
            <Text style={text('body')}>{app.add.photosNeeded}</Text>
            <MediaList media={current.media} onRemove={(id) => void removeMedia(id)} onRetry={() => void sync(localId, true)} />
            <Button label={app.add.addPhoto} variant="secondary" onPress={() => void addMedia('photo', 'camera')} />
            <Button label={app.add.choosePhoto} variant="secondary" onPress={() => void addMedia('photo', 'gallery')} />
            {master.videosOn && !current.media.some((m) => m.kind === 'video') && <Button label={app.add.addVideo} variant="secondary" onPress={() => setChoosing('video')} />}
            {master.videosOn && choosing === 'video' && sources('video')}
            <Button label={app.add.addPaper} variant="secondary" onPress={() => setChoosing('document')} />
            {choosing === 'document' && sources('document')}
          </>
        )}

        {step === 4 && (
          <>
            <VillagePicker label={current.seller ? app.broker.village : app.profile.village} value={current.place} onChange={(place) => set({ place })} />
            <PinMap value={current.point} onChange={(point) => set({ point })} />
          </>
        )}

        {step === 5 && (
          <>
            <Text style={text('heading', 'semibold')}>{app.add.declaration}</Text>
            {declarations.map(({ key, label }) => (
              <View key={key} style={styles.declare}>
                <Switch value={agreed[key] ?? false} onValueChange={(on) => setAgreed({ ...agreed, [key]: on })} accessibilityLabel={label} trackColor={{ true: theme.color.primary, false: theme.color.border }} />
                <Text style={[text('body'), styles.flex]}>{label}</Text>
              </View>
            ))}
          </>
        )}

        {shown && (
          <Text style={[text('body'), busy ? styles.muted : styles.message]} accessibilityRole="alert">
            {shown}
          </Text>
        )}
        {needsNumber && <Button label={app.profile.title} variant="secondary" onPress={onProfile} />}
        {step < 5 ? (
          <Button label={app.next} onPress={next} testID="next" />
        ) : (
          <>
            {isBroker && !current.sellerFixed && <Text style={[text('label'), styles.muted]}>{app.broker.publicHint}</Text>}
            <Button label={app.add.submit} onPress={() => void submit()} loading={busy} disabled={!allAgreed} testID="submit" />
            {isBroker && !current.sellerFixed && (
              <>
                <Text style={[text('label'), styles.muted]}>{app.broker.privateHint}</Text>
                <Button label={app.broker.keepPrivate} variant="secondary" onPress={() => void keepPrivate()} disabled={busy} testID="keep-private" />
              </>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  sources: { gap: theme.space[2], paddingLeft: theme.space[3] },
  screen: { flex: 1, backgroundColor: theme.color.cream },
  body: { ...page, padding: theme.space[4], gap: theme.space[3] },
  pair: { flexDirection: 'row', alignItems: 'flex-end', gap: theme.space[2] },
  half: { flex: 1 },
  declare: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2], minHeight: theme.touchTarget },
  flex: { flex: 1 },
  message: { color: theme.color.danger },
  muted: { color: theme.color.textMuted },
});
