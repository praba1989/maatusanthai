import { formatRupees, theme } from '@maatusanthai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { FlatList, Image, Keyboard, Linking, ScrollView, Share, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ageText } from '../../components/AnimalCard';
import { AnimalIcon } from '../../components/AnimalIcon';
import { Avatar } from '../../components/Avatar';
import { Button } from '../../components/Button';
import { ChipGroup } from '../../components/ChipGroup';
import { MessageBar } from '../../components/MessageBar';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Icon, type IconName } from '../../components/Icon';
import { PriceTag } from '../../components/PriceTag';
import { RoundButton } from '../../components/RoundButton';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Empty, ErrorState, Loading, OfflineBanner } from '../../components/ScreenState';
import { StatusChip } from '../../components/StatusChip';
import { TextField } from '../../components/TextField';
import { fill, useI18n } from '../../i18n';
import { api, ApiFailure, unwrap, type Schemas } from '../../lib/api';
import { placeText } from '../../lib/place';
import { useFavourite } from '../../lib/favourite';
import { PAGE_WIDTH } from '../../lib/layout';
import { useMasterData } from '../../lib/masterData';
import { page, text } from '../../styles';

type Contact = Schemas['ContactOut'];
type ReportReason = Schemas['ReportIn']['reason'];
const REASONS: ReportReason[] = ['sold', 'fake', 'wrong_number', 'slaughter', 'abuse', 'other'];

/** Digits only, with India's 91 in front, for tel: and wa.me links. */
export function dialable(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.length === 10 ? `91${digits}` : digits;
}

interface Props {
  listingId: number;
  onBack: () => void;
  onNoContacts: () => void;
  onOpenEnquiries: () => void;
}

export function DetailScreen({ listingId, onBack, onNoContacts, onOpenEnquiries }: Props) {
  const { app, t } = useI18n();
  const photoWidth = Math.min(useWindowDimensions().width, PAGE_WIDTH) - theme.space[3] * 2 - theme.space[1] * 2;
  const insets = useSafeAreaInsets();
  const [photo, setPhoto] = useState(0);
  const master = useMasterData();
  const client = useQueryClient();
  const [contact, setContact] = useState<Contact | null>(null);
  const [confirmVisit, setConfirmVisit] = useState(false);
  const [confirmNumber, setConfirmNumber] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const detail = useQuery({ queryKey: ['listing', listingId], queryFn: () => unwrap(api.GET('/listings/{listing_id}', { params: { path: { listing_id: listingId } } })) });

  const errorText = (failure: unknown) => (failure instanceof ApiFailure && failure.code === 'offline' ? t.common.offline : t.common.error);
  const refresh = () => void client.invalidateQueries({ queryKey: ['listing', listingId] });

  const unlock = useMutation({
    mutationFn: (sellerId: number) => unwrap(api.POST('/sellers/{seller_id}/unlock', { params: { path: { seller_id: sellerId } }, body: { listing_id: listingId } })),
    onSuccess: (result) => {
      setContact(result);
      refresh(); // the name and village are visible now
      void client.invalidateQueries({ queryKey: ['search'] });
      void client.invalidateQueries({ queryKey: ['favourites'] });
      void client.invalidateQueries({ queryKey: ['enquiries'] });
      void client.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (failure) => (failure instanceof ApiFailure && failure.code === 'not_enough_credits' ? onNoContacts() : setMessage(errorText(failure))),
  });

  const enquire = useMutation({
    mutationFn: (kind: 'call' | 'whatsapp' | 'visit') => unwrap(api.POST('/listings/{listing_id}/enquiries', { params: { path: { listing_id: listingId } }, body: { kind } })),
    onSuccess: () => refresh(),
    onError: (failure) => setMessage(errorText(failure)),
  });

  const favourite = useFavourite(listingId);

  const report = useMutation({
    mutationFn: () => unwrap(api.POST('/listings/{listing_id}/report', { params: { path: { listing_id: listingId } }, body: { reason: reason ?? 'other', note } })),
    onSuccess: () => {
      setReporting(false);
      setMessage(app.detail.reported);
    },
    onError: (failure) => {
      if (failure instanceof ApiFailure && failure.code === 'phone_number_in_text') setMessage(app.add.descriptionHint);
      else setMessage(errorText(failure));
    },
  });

  if (detail.isPending) {
    return (
      <View style={styles.screen}>
        <ScreenHeader title="" onBack={onBack} />
        <Loading />
      </View>
    );
  }
  if (detail.isError) {
    const gone = detail.error instanceof ApiFailure && detail.error.status === 404;
    return (
      <View style={styles.screen}>
        <ScreenHeader title="" onBack={onBack} />
        {gone ? <Empty message={app.detail.gone} action={app.back} onAction={onBack} /> : <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />}
      </View>
    );
  }

  const d = detail.data;
  const card = d.card;
  const title = master.breedName(card.breed_id) ?? master.typeName(card.animal_type_id);

  /** A tablet may have no phone app. The number is on the page, so the buyer can still use it. */
  async function open(url: string) {
    setMessage(null);
    try {
      await Linking.openURL(url);
    } catch {
      setMessage(app.detail.cannotOpen);
    }
  }
  function call(phone: string) {
    enquire.mutate('call');
    void open(`tel:+${dialable(phone)}`);
  }
  function whatsapp(phone: string) {
    enquire.mutate('whatsapp');
    void open(`https://wa.me/${dialable(phone)}`);
  }
  /** Asks first only when it costs a contact. */
  function showNumber() {
    if (d.seller.unlocked || !d.contacts_left) unlock.mutate(d.seller.id);
    else setConfirmNumber(true);
  }
  function sendReport() {
    setMessage(null);
    Keyboard.dismiss(); // it would hide the answer
    report.mutate();
  }
  function share() {
    void Share.share({ message: fill(app.detail.shareText, { animal: title, taluk: card.taluk, price: card.price_paise === null ? '' : formatRupees(card.price_paise).replace('₹', '') }) });
  }

  // The server keeps the name back until the buyer has this contact.
  const sellerName = d.seller.name ?? (card.by_broker ? app.broker.label : d.seller.account_type === 'trader' ? app.profile.trader : app.profile.farmer);
  const visitCosts = d.contacts_left !== null && !d.seller.unlocked;

  const facts: { icon: IconName; label: string; value: string }[] = [];
  if (card.age_months !== null) facts.push({ icon: 'calendar', label: app.detail.age, value: ageText(app, card.age_months) ?? '' });
  if (card.breed_id !== null) facts.push({ icon: 'tag', label: app.detail.breed, value: master.breedName(card.breed_id) ?? '' });
  if (card.sex === 'female' || card.sex === 'male') facts.push({ icon: 'user', label: app.add.sex, value: app.add[card.sex] });
  if (card.milk_litres_per_day) facts.push({ icon: 'drop', label: app.detail.milk, value: fill(app.buy.milkShort, { litres: card.milk_litres_per_day }) });
  const type = master.typeById(card.animal_type_id);

  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={master.typeName(card.animal_type_id)}
        onBack={onBack}
        right={
          card.is_own ? null : (
            <RoundButton icon="heart" label={card.is_favourite ? app.detail.saved : app.detail.save} selected={card.is_favourite} filled={card.is_favourite} color={card.is_favourite ? theme.color.danger : theme.color.text} onPress={() => favourite.mutate(!card.is_favourite)} disabled={favourite.isPending} />
          )
        }
      />
      <OfflineBanner />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <View style={styles.frame}>
          {d.photos.length > 0 ? (
            <FlatList
              horizontal
              pagingEnabled
              data={d.photos}
              keyExtractor={(p) => p.large}
              renderItem={({ item }) => <Image source={{ uri: item.large }} style={{ width: photoWidth, height: photoWidth * 0.72 }} accessibilityIgnoresInvertColors />}
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={(event) => setPhoto(Math.round(event.nativeEvent.contentOffset.x / photoWidth))}
              style={styles.photos}
            />
          ) : (
            <View style={[styles.photos, styles.noPhoto, { height: photoWidth * 0.5 }]}>
              <AnimalIcon code={type?.code ?? 'cow'} size={120} color={theme.color.textMuted} />
            </View>
          )}
          {d.photos.length > 1 && (
            <View style={styles.dots} pointerEvents="none">
              {d.photos.map((p, index) => (
                <View key={p.large} style={[styles.dot, index === photo && styles.dotOn]} />
              ))}
            </View>
          )}
        </View>
        <View style={styles.titleRow}>
          <View style={styles.flex}>
            <Text style={text('title', 'semibold')} accessibilityRole="header">
              {title}
            </Text>
            <View style={styles.place}>
              <Icon name="pin" size={16} color={theme.color.textMuted} />
              <Text style={[text('label'), styles.muted, styles.flex]}>{placeText(card.village, card.taluk, card.district)}</Text>
            </View>
          </View>
          <PriceTag paise={card.price_paise} />
        </View>
        <View style={styles.facts}>
          {facts.map((fact) => (
            <View key={fact.label} style={styles.fact}>
              <View style={styles.factIcon}>
                <Icon name={fact.icon} size={20} color={theme.color.onPrimary} />
              </View>
              <View style={styles.flex}>
                <Text style={[text('label'), styles.white]}>{fact.label}</Text>
                <Text style={[text('body', 'semibold'), styles.white]}>{fact.value}</Text>
              </View>
            </View>
          ))}
        </View>
        {d.has_health_paper && (
          <View style={styles.place}>
            <Icon name="check" size={20} color={theme.color.primary} />
            <Text style={[text('body', 'semibold'), styles.good]}>{app.detail.healthPaper}</Text>
          </View>
        )}
        {d.video && <Button label="▶ Video" variant="secondary" onPress={() => d.video && void Linking.openURL(d.video.url)} />}
        {d.description ? <Text style={text('body')}>{d.description}</Text> : null}

        <View style={styles.seller}>
          <View style={styles.sellerRow}>
            <Avatar name={sellerName} />
            <View style={styles.flex}>
              <Text style={[text('label'), styles.muted]}>{app.detail.seller}</Text>
              <Text style={text('heading', 'semibold')}>{sellerName}</Text>
              {card.by_broker && d.seller.name !== null && <StatusChip status="sold" label={app.broker.label} />}
              <Text style={[text('label'), styles.muted]}>{fill(app.detail.memberSince, { date: new Date(d.seller.member_since).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', month: 'short', year: 'numeric' }) })}</Text>
            </View>
          </View>
          {d.seller.name === null && <Text style={[text('label'), styles.muted]}>{app.detail.lockedHint}</Text>}
          {!card.is_own && (
            <>
              {d.my_visit === 'pending' && <Text style={text('body')}>{app.detail.visitPending}</Text>}
              {d.my_visit === 'accepted' && <Button label={app.detail.visitAccepted} variant="strong" onPress={onOpenEnquiries} />}
              {d.my_visit === 'declined' && <Text style={[text('body'), styles.muted]}>{app.detail.visitDeclined}</Text>}
              {d.my_visit !== 'pending' && d.my_visit !== 'accepted' && <Button label={app.detail.visit} variant="secondary" onPress={() => (visitCosts && d.contacts_left === 0 ? onNoContacts() : setConfirmVisit(true))} loading={enquire.isPending || unlock.isPending} />}
            </>
          )}
        </View>
        {!card.is_own && <Button label={app.detail.report} variant="danger" onPress={() => setReporting(!reporting)} />}

        {reporting && (
          <View style={styles.reportBox}>
            <Text style={text('heading', 'semibold')}>{app.detail.reportTitle}</Text>
            <ChipGroup options={REASONS.map((r) => ({ value: r, label: app.detail.reasons[r] }))} value={reason} onChange={setReason} />
            <TextField label={app.detail.reportNote} value={note} onChangeText={setNote} multiline maxLength={500} />
            <Button label={app.detail.sendReport} onPress={sendReport} disabled={reason === null} loading={report.isPending} />
          </View>
        )}
      </ScrollView>
      <MessageBar message={message} />
      {!card.is_own && (
        <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, theme.space[2]) }]}>
          {contact && (
            <View style={styles.numbers}>
              <Text style={text('label', 'semibold')}>{app.detail.contactShown}</Text>
              {[contact.phone, contact.alternate_phone].map((phone) => phone && <Text key={phone} selectable style={text('heading', 'semibold')}>{readable(phone)}</Text>)}
            </View>
          )}
          <View style={styles.row}>
            {contact ? (
              <Button label={app.detail.call} onPress={() => call(contact.phone)} testID="call" style={styles.flex} />
            ) : (
              <Button
                label={app.detail.showNumber}
                note={d.seller.unlocked || d.contacts_left === null ? app.detail.contactFree : fill(app.detail.contactCost, { left: d.contacts_left })}
                onPress={showNumber}
                loading={unlock.isPending}
                testID="show-number"
                style={styles.flex}
              />
            )}
            <RoundButton icon="share" label={app.detail.share} onPress={share} color={theme.color.primary} outline />
          </View>
          {contact && (
            <View style={styles.row}>
              <Button label={app.detail.whatsapp} variant="secondary" onPress={() => whatsapp(contact.phone)} style={styles.flex} />
              {contact.alternate_phone && <Button label={app.detail.alternate} variant="secondary" onPress={() => contact.alternate_phone && call(contact.alternate_phone)} style={styles.flex} />}
            </View>
          )}
        </View>
      )}
      <ConfirmDialog
        visible={confirmNumber}
        message={app.detail.showNumberConfirm}
        onYes={() => {
          setConfirmNumber(false);
          unlock.mutate(d.seller.id);
        }}
        onNo={() => setConfirmNumber(false)}
      />
      <ConfirmDialog
        visible={confirmVisit}
        message={visitCosts ? app.detail.visitCostConfirm : app.detail.visitConfirm}
        onYes={() => {
          setConfirmVisit(false);
          // A visit needs the contact first. It is used once; asking again after a failure costs nothing.
          if (visitCosts) unlock.mutate(d.seller.id, { onSuccess: () => enquire.mutate('visit') });
          else enquire.mutate('visit');
        }}
        onNo={() => setConfirmVisit(false)}
      />
    </View>
  );
}

/** +91 98765 43210 */
function readable(phone: string): string {
  return `+${dialable(phone)}`.replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2');
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.cream },
  body: { ...page, padding: theme.space[3], paddingTop: theme.space[1], gap: theme.space[2] },
  frame: { backgroundColor: theme.color.surface, borderRadius: theme.radius.panel, padding: theme.space[1] },
  photos: { borderRadius: theme.radius.tile, backgroundColor: theme.color.primaryTint, overflow: 'hidden' },
  noPhoto: { alignItems: 'center', justifyContent: 'center' },
  dots: { position: 'absolute', bottom: theme.space[4], left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: theme.color.surface },
  dotOn: { width: 22, backgroundColor: theme.color.accent },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2] },
  place: { flexDirection: 'row', alignItems: 'center', gap: theme.space[0] },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[1] },
  fact: { flexGrow: 1, flexBasis: '45%', flexDirection: 'row', alignItems: 'center', gap: theme.space[1], backgroundColor: theme.color.primary, borderRadius: theme.radius.tile, padding: theme.space[1] },
  factIcon: { width: 36, height: 36, borderRadius: 11, borderWidth: 1, borderColor: theme.color.primaryTint, alignItems: 'center', justifyContent: 'center' },
  white: { color: theme.color.onPrimary },
  good: { color: theme.color.primary },
  muted: { color: theme.color.textMuted },
  seller: { backgroundColor: theme.color.surface, borderRadius: theme.radius.panel, padding: theme.space[3], gap: theme.space[2] },
  sellerRow: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2] },
  bottom: { ...page, paddingHorizontal: theme.space[3], paddingTop: theme.space[1], gap: theme.space[1], backgroundColor: theme.color.cream },
  numbers: { backgroundColor: theme.color.surface, borderRadius: theme.radius.tile, paddingHorizontal: theme.space[3], paddingVertical: theme.space[1] },
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2] },
  flex: { flex: 1 },
  reportBox: { gap: theme.space[2], backgroundColor: theme.color.surface, padding: theme.space[3], borderRadius: theme.radius.panel },
});
