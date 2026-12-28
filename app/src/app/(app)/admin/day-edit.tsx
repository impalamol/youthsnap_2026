import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { DayWishCard } from '@/components/day-wish';
import { KeyboardScreen, StickyFooter } from '@/components/keyboard-screen';
import { AppText, Button, Column, ErrorBanner, Field, Loading, ToggleRow } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { api, get, uploadMedia } from '@/lib/api';
import type { SpecialDay } from '@/lib/types';
import { goBack } from '@/lib/nav';

const EMPTY = { emoji: '🎉', title: '', message: '', bannerUrl: null as string | null, adultsOnly: false, active: true };

/** DD-MM, as people in India write it. */
const flip = (day: string) => day.trim().split(/[-/. ]/).map((x) => x.padStart(2, '0')).reverse().join('-');

export default function DayEditScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [form, setForm] = useState<typeof EMPTY | null>(id ? null : EMPTY);
  const [date, setDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    if (!id) return;
    get<{ days: SpecialDay[] }>('/days')
      .then(({ days }) => {
        const found = days.find((d) => d.id === Number(id));
        if (!found) return setError('This day was removed.');
        setForm(found);
        setDate(flip(found.day));
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load.'));
  }, [id]);

  if (!form) return error ? <ErrorBanner message={error} /> : <Loading />;
  const set = (part: Partial<typeof EMPTY>) => setForm({ ...form, ...part });

  const run = async (action: () => Promise<unknown>, leave = true) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      if (leave) goBack();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  const pickBanner = () =>
    run(async () => {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [16, 9], quality: 0.85 });
      if (!res.canceled) set({ bannerUrl: (await uploadMedia(res.assets[0])).url });
    }, false);

  return (
    <KeyboardScreen>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
          <View style={{ alignItems: 'center', gap: Spacing.two }}>
            <AppText variant="caption">What people see</AppText>
            <DayWishCard day={{ ...form, title: form.title || 'Title', message: form.message || 'Your message' }} />
          </View>
          <Field label="Date (day-month)" value={date} onChangeText={setDate} placeholder="14-02" keyboardType="numbers-and-punctuation" maxLength={5} />
          <Field label="Emoji" value={form.emoji} onChangeText={(emoji) => set({ emoji })} maxLength={16} />
          <Field label="Title" value={form.title} onChangeText={(title) => set({ title })} maxLength={60} placeholder="Happy Diwali" />
          <Field label="Message" value={form.message} onChangeText={(message) => set({ message })} maxLength={300} multiline />
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <Button title={form.bannerUrl ? 'Change banner' : 'Add a banner'} icon="images" variant="secondary" small onPress={pickBanner} disabled={busy} />
            {!!form.bannerUrl && <Button title="Remove banner" variant="ghost" small onPress={() => set({ bannerUrl: null })} />}
          </View>
          <ToggleRow label="Only for adults" description="People under 18 don’t get this one" value={form.adultsOnly} onChange={(adultsOnly) => set({ adultsOnly })} />
          <ToggleRow label="On" description="Turn off to skip it without deleting" value={form.active} onChange={(active) => set({ active })} />
          {id && (
            <Button
              title={confirm ? 'Tap again to delete' : 'Delete this day'}
              variant={confirm ? 'danger' : 'ghost'}
              onPress={() => (confirm ? run(() => api('DELETE', `/days/${id}`)) : setConfirm(true))}
              disabled={busy}
            />
          )}
        </Column>
      </ScrollView>
      <StickyFooter>
        <ErrorBanner message={error} />
        <Button title="Save" loading={busy} disabled={!date.trim()} onPress={() => run(() => api(id ? 'PUT' : 'POST', id ? `/days/${id}` : '/days', { ...form, day: flip(date) }))} />
      </StickyFooter>
    </KeyboardScreen>
  );
}
