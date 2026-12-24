import { formatRupees, theme } from '@maatusanthai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { FlatList, Image, Keyboard, Linking, ScrollView, Share, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { ageText } from '../../components/AnimalCard';
import { Button } from '../../components/Button';
import { ChipGroup } from '../../components/ChipGroup';
import { MessageBar } from '../../components/MessageBar';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { PriceTag } from '../../components/PriceTag';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Empty, ErrorState, Loading, OfflineBanner } from '../../components/ScreenState';
import { TextField } from '../../components/TextField';
import { fill, useI18n } from '../../i18n';
import { api, ApiFailure, unwrap, type Schemas } from '../../lib/api';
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
  const photoWidth = Math.min(useWindowDimensions().width, PAGE_WIDTH) - theme.space[4] * 2;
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
    void Share.share({ message: fill(app.detail.shareText, { animal: title, village: card.village, price: card.price_paise === null ? '' : formatRupees(card.price_paise).replace('₹', '') }) });
  }

  return (
    <View style={styles.screen}>
      <ScreenHeader title={title} onBack={onBack} />
      <OfflineBanner />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <FlatList
          horizontal
          pagingEnabled
          data={d.photos}
          keyExtractor={(p) => p.large}
          renderItem={({ item }) => <Image source={{ uri: item.large }} style={[styles.photo, { width: photoWidth, height: photoWidth * 0.7 }]} accessibilityIgnoresInvertColors />}
          showsHorizontalScrollIndicator={false}
        />
        {d.video && <Button label="▶ Video" variant="secondary" onPress={() => d.video && void Linking.openURL(d.video.url)} />}
        <PriceTag paise={card.price_paise} />
        <View style={styles.facts}>
          {card.breed_id !== null && <Fact label={app.detail.breed} value={master.breedName(card.breed_id) ?? ''} />}
          {(card.sex === 'female' || card.sex === 'male') && <Fact label={app.add.sex} value={app.add[card.sex]} />}
          {card.age_months !== null && <Fact label={app.detail.age} value={ageText(app, card.age_months) ?? ''} />}
          {card.milk_litres_per_day && <Fact label={app.detail.milk} value={fill(app.buy.milkShort, { litres: card.milk_litres_per_day })} />}
          <Fact label={app.detail.place} value={`${card.village}, ${card.taluk}, ${card.district}`} />
        </View>
        {d.has_health_paper && <Text style={[text('body', 'semibold'), styles.good]}>✓ {app.detail.healthPaper}</Text>}
        {d.description ? <Text style={text('body')}>{d.description}</Text> : null}

        <View style={styles.seller}>
          <Text style={text('label')}>{app.detail.seller}</Text>
          <Text style={text('heading', 'semibold')}>{d.seller.name}</Text>
          <Text style={[text('label'), styles.muted]}>{fill(app.detail.memberSince, { date: new Date(d.seller.member_since).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', month: 'short', year: 'numeric' }) })}</Text>
        </View>

        {!card.is_own && (
          <View style={styles.actions}>
            {contact ? (
              <>
                <Text style={text('label', 'semibold')}>{app.detail.contactShown}</Text>
                {[contact.phone, contact.alternate_phone].map((phone) => phone && <Text key={phone} selectable style={text('heading', 'semibold')}>{readable(phone)}</Text>)}
                <Button label={app.detail.call} onPress={() => call(contact.phone)} testID="call" />
                <Button label={app.detail.whatsapp} variant="secondary" onPress={() => whatsapp(contact.phone)} />
                {contact.alternate_phone && <Button label={app.detail.alternate} variant="secondary" onPress={() => contact.alternate_phone && call(contact.alternate_phone)} />}
              </>
            ) : (
              <>
                <Button label={app.detail.showNumber} onPress={showNumber} loading={unlock.isPending} testID="show-number" />
                <Text style={[text('label'), styles.center]}>
                  {d.seller.unlocked || d.contacts_left === null ? app.detail.contactFree : fill(app.detail.contactCost, { left: d.contacts_left })}
                </Text>
              </>
            )}
            {d.my_visit === 'pending' && <Text style={text('body')}>{app.detail.visitPending}</Text>}
            {d.my_visit === 'accepted' && <Button label={app.detail.visitAccepted} variant="secondary" onPress={onOpenEnquiries} />}
            {d.my_visit === 'declined' && <Text style={[text('body'), styles.muted]}>{app.detail.visitDeclined}</Text>}
            {d.my_visit !== 'pending' && d.my_visit !== 'accepted' && <Button label={app.detail.visit} variant="secondary" onPress={() => setConfirmVisit(true)} loading={enquire.isPending} />}
            <View style={styles.row}>
              <Button label={card.is_favourite ? `♥ ${app.detail.saved}` : `♡ ${app.detail.save}`} variant="secondary" onPress={() => favourite.mutate(!card.is_favourite)} style={styles.flex} />
              <Button label={app.detail.share} variant="secondary" onPress={share} style={styles.flex} />
            </View>
            <Button label={app.detail.report} variant="danger" onPress={() => setReporting(!reporting)} />
          </View>
        )}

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
        message={app.detail.visitConfirm}
        onYes={() => {
          setConfirmVisit(false);
          enquire.mutate('visit');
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

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text style={[text('label'), styles.muted]}>{label}</Text>
      <Text style={text('body', 'semibold')}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.background },
  body: { ...page, padding: theme.space[4], gap: theme.space[3] },
  photo: { borderRadius: theme.radius.card, backgroundColor: theme.color.primaryTint },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[3] },
  fact: { minWidth: '40%', gap: 2 },
  good: { color: theme.color.primary },
  muted: { color: theme.color.textMuted },
  seller: { backgroundColor: theme.color.surface, borderRadius: theme.radius.card, padding: theme.space[3], borderWidth: 1, borderColor: theme.color.border, gap: 2 },
  actions: { gap: theme.space[2] },
  row: { flexDirection: 'row', gap: theme.space[2] },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  reportBox: { gap: theme.space[2], backgroundColor: theme.color.surface, padding: theme.space[3], borderRadius: theme.radius.card },
});
