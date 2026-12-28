import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { KeyboardScreen, StickyFooter } from '@/components/keyboard-screen';
import { AppText, Button, Chip, Column, ErrorBanner, Field } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { api } from '@/lib/api';
import { useMe, useSession } from '@/lib/session';
import type { Me, Professional } from '@/lib/types';
import { goBack } from '@/lib/nav';

const TYPES = [
  { type: null, label: 'Personal', about: 'For you and your friends. Can be private.' },
  { type: 'creator', label: 'Creator', about: 'For artists, musicians, writers, coaches and people with an audience.' },
  { type: 'business', label: 'Business', about: 'For shops, services, brands and organisations.' },
] as const;

const CATEGORIES = {
  creator: ['Artist', 'Musician', 'Dancer', 'Writer', 'Photographer', 'Video creator', 'Educator', 'Sportsperson'],
  business: ['Shop', 'Restaurant', 'Clothing', 'Education', 'Health', 'Travel', 'Events', 'Local service'],
};

const EMPTY: Professional = { type: 'creator', category: '', email: '', phone: '', website: '' };

/** Personal, creator or business account. */
export default function AccountTypeScreen() {
  const t = useTheme();
  const me = useMe();
  const { setUser } = useSession();
  const [type, setType] = useState<Professional['type'] | null>(me.professional?.type ?? null);
  const [form, setForm] = useState(me.professional ?? EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = (key: 'category' | 'email' | 'phone' | 'website') => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  const blocked = me.isMinor ? 'Professional accounts are for people aged 18 and over.' : me.isPrivate ? 'Professional accounts are public. Turn off your private account in Safety and account first.' : null;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const { user } = type
        ? await api<{ user: Me }>('PUT', '/users/me/professional', { ...form, type })
        : await api<{ user: Me }>('DELETE', '/users/me/professional');
      setUser(user);
      if (type && !me.professional) router.replace('/dashboard');
      else goBack();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardScreen>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
          <View style={styles.chips}>
            {TYPES.map((x) => (
              <Chip key={x.label} label={x.label} selected={type === x.type} onPress={() => setType(x.type)} />
            ))}
          </View>
          <View style={[styles.about, { backgroundColor: t.surface }]}>
            <AppText>{TYPES.find((x) => x.type === type)!.about}</AppText>
            {type && <AppText variant="small" color="textSecondary">You get a dashboard with your reach, a category and contact buttons on your profile.</AppText>}
          </View>
          {type && blocked && <AppText color="textSecondary">{blocked}</AppText>}
          {type && !blocked && (
            <>
              <Field label="Category" value={form.category} onChangeText={set('category')} maxLength={40} placeholder="What do you do?" />
              <View style={styles.chips}>
                {CATEGORIES[type].map((c) => (
                  <Chip key={c} label={c} selected={form.category === c} onPress={() => set('category')(c)} />
                ))}
              </View>
              <AppText variant="heading">Contact buttons</AppText>
              <AppText variant="small" color="textSecondary">Optional. Everyone can see what you add here, so don’t use your private number.</AppText>
              <Field label="Email" value={form.email} onChangeText={set('email')} autoCapitalize="none" keyboardType="email-address" />
              <Field label="Phone" value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
              <Field label="Website" value={form.website} onChangeText={set('website')} autoCapitalize="none" keyboardType="url" placeholder="https://" />
            </>
          )}
          {!type && me.professional && (
            <AppText color="textSecondary">Your category and contact buttons are removed. Posts and followers stay.</AppText>
          )}
        </Column>
      </ScrollView>
      <StickyFooter>
        <ErrorBanner message={error} />
        <Button
          title="Save"
          onPress={save}
          loading={saving}
          disabled={type ? !!blocked || form.category.trim().length < 2 : !me.professional}
        />
      </StickyFooter>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  about: { padding: Spacing.three, borderRadius: Radius.md, gap: Spacing.two },
});
