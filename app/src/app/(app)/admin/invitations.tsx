import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, Share, StyleSheet, View } from 'react-native';

import { KeyboardScreen } from '@/components/keyboard-screen';
import { AppText, Button, Column, EmptyState, ErrorBanner, Field, Loading } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { api, get, post } from '@/lib/api';
import { copy } from '@/lib/touch';

interface Invitation {
  id: number;
  name: string;
  email: string | null;
  code: string;
  state: 'open' | 'joined' | 'expired';
  expiresAt: string;
  snapname: string | null;
}
interface Data {
  /** The server can send email. */
  canEmail: boolean;
  places: number;
  joined: number;
  activeToday: number;
  posted: number;
  feedback: number;
  invitations: Invitation[];
}

const textFor = (i: Invitation) =>
  `Hi ${i.name}! You are invited to try YouthSnap before everyone else.\n\nYour code: ${i.code}\n\nInstall the app, tap "Create new account" and enter the code. It works once, until ${day(i.expiresAt)}. You must be 18 or older.`;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** For YouthSnap's own team: who may take part in the first test, and how it is going. */
export default function InvitationsScreen() {
  const t = useTheme();
  const [data, setData] = useState<Data | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => get<Data>('/admin/invitations').then(setData).catch((e: Error) => setError(e.message)), []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
    } catch (e) {
      await load(); // made, but not emailed
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (!data) return error ? <EmptyState icon="user-plus" title="Invitations" message={error} /> : <Loading />;
  const numbers = [
    [`${data.joined} of ${data.places}`, 'joined'],
    [data.activeToday, 'here today'],
    [data.posted, 'have posted'],
    [data.feedback, 'gave feedback'],
  ] as const;
  return (
    <KeyboardScreen>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
          <View style={[styles.card, styles.numbers, { backgroundColor: t.surface }]}>
            {numbers.map(([n, label]) => (
              <View key={label} style={styles.number}>
                <AppText style={{ fontSize: 18, lineHeight: 24, fontWeight: '700' }}>{n}</AppText>
                <AppText variant="caption">{label}</AppText>
              </View>
            ))}
          </View>

          <View style={[styles.card, { backgroundColor: t.surface }]}>
            <Field label="Who do you want to invite?" value={name} onChangeText={setName} placeholder="Name" maxLength={60} hint="Only people of 18 and older. Each code is for one person and works for 7 days." />
            {data.canEmail && <Field label="Their email address" value={email} onChangeText={setEmail} placeholder="name@gmail.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} hint="The code is emailed to them. Leave it empty to send it yourself." />}
            <Button
              title={email.trim() ? 'Send the invitation' : 'Make an invitation'}
              icon="plus"
              loading={busy}
              disabled={!name.trim()}
              onPress={() =>
                run(async () => {
                  await post('/admin/invitations', { name, email: email.trim() });
                  setName('');
                  setEmail('');
                })
              }
            />
            <ErrorBanner message={error} />
          </View>

          {data.invitations.map((i) => (
            <View key={i.id} style={[styles.card, { backgroundColor: t.surface }]}>
              <View style={styles.line}>
                <AppText variant="label" style={{ flex: 1 }} numberOfLines={1}>{i.name}</AppText>
                <AppText variant="caption">{i.state === 'joined' ? (i.snapname ? `Joined as @${i.snapname}` : 'Left YouthSnap') : i.state === 'expired' ? 'Expired' : `Until ${day(i.expiresAt)}`}</AppText>
              </View>
              {!!i.email && <AppText variant="caption" numberOfLines={1}>{i.email}</AppText>}
              {i.state === 'open' && (
                <>
                  <AppText selectable style={styles.code}>{i.code}</AppText>
                  <View style={styles.line}>
                    <Button title="Send" small onPress={() => Share.share({ message: textFor(i) }).catch(() => copy(textFor(i)))} />
                    <Button title="Copy" variant="secondary" small onPress={() => copy(textFor(i))} />
                    <Button title="Take back" variant="ghost" small disabled={busy} onPress={() => run(() => api('DELETE', `/admin/invitations/${i.id}`))} />
                  </View>
                </>
              )}
              {i.state === 'expired' && (
                <View style={styles.line}>
                  <Button title="New code" variant="secondary" small disabled={busy} onPress={() => run(() => post(`/admin/invitations/${i.id}/renew`))} />
                  <Button title="Delete" variant="ghost" small disabled={busy} onPress={() => run(() => api('DELETE', `/admin/invitations/${i.id}`))} />
                </View>
              )}
            </View>
          ))}
          {!data.invitations.length && <EmptyState icon="user-plus" title="Nobody invited yet" message="Write a name above to make the first invitation." />}
        </Column>
      </ScrollView>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Radius.md, padding: Spacing.three, gap: 12 },
  numbers: { flexDirection: 'row', gap: Spacing.two },
  number: { flex: 1, alignItems: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Spacing.two },
  code: { fontSize: 20, lineHeight: 28, fontWeight: '700', letterSpacing: 2 },
});
