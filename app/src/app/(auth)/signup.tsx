import { Link, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AuthShell } from '@/components/auth-shell';
import { AppText, Button, Checkbox, Chip, ErrorBanner, Field } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { get, post } from '@/lib/api';
import { passwordStrength } from '@/lib/format';
import { INFO_PAGES } from '@/lib/info-pages';
import type { Gender } from '@/lib/types';

const MIN_AGE = 13;

/** Accepts DD-MM-YYYY (the format Indian users expect) and returns YYYY-MM-DD, or null. */
function parseDob(input: string): string | null {
  const m = input.trim().match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4})$/);
  if (!m) return null;
  const [, d, mo, y] = m.map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

function ageFrom(iso: string) {
  const b = new Date(`${iso}T00:00:00Z`);
  const now = new Date();
  let age = now.getUTCFullYear() - b.getUTCFullYear();
  if (now.getUTCMonth() < b.getUTCMonth() || (now.getUTCMonth() === b.getUTCMonth() && now.getUTCDate() < b.getUTCDate())) age--;
  return age;
}

export default function SignupScreen() {
  const t = useTheme();
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', mobile: '', snapname: '', password: '', dob: '' });
  const [gender, setGender] = useState<Gender | null>(null);
  const [accept, setAccept] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [snapCheck, setSnapCheck] = useState<{ name: string; available: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  // Spec: "show a few auto-generated snapnames using the user's first and last name".
  useEffect(() => {
    if (!form.firstName) return;
    const id = setTimeout(() => {
      get<{ suggestions: string[] }>(
        `/auth/snapname-suggestions?first=${encodeURIComponent(form.firstName)}&last=${encodeURIComponent(form.lastName)}`,
      )
        .then((r) => setSuggestions(r.suggestions))
        .catch(() => {});
    }, 350);
    return () => clearTimeout(id);
  }, [form.firstName, form.lastName]);

  const snapname = form.snapname.trim().toLowerCase();
  // Only trust an availability result for the name currently typed.
  const snapAvailable = snapCheck?.name === snapname ? snapCheck.available : null;

  useEffect(() => {
    if (snapname.length < 3) return;
    const id = setTimeout(() => {
      get<{ available: boolean }>(`/auth/snapname-available?name=${encodeURIComponent(snapname)}`)
        .then((r) => setSnapCheck({ name: snapname, available: r.available }))
        .catch(() => {});
    }, 350);
    return () => clearTimeout(id);
  }, [snapname]);

  const dobIso = parseDob(form.dob);
  const tooYoung = dobIso !== null && ageFrom(dobIso) < MIN_AGE;
  const strength = passwordStrength(form.password);
  const strengthColors = [t.danger, t.danger, '#F2A13A', t.success, t.success];

  const submit = async () => {
    setError(null);
    if (!dobIso) return setError('Enter your date of birth as DD-MM-YYYY.');
    if (tooYoung) return setError(`You must be at least ${MIN_AGE} years old to join YouthSnap.`);
    setLoading(true);
    try {
      const res = await post<{ userId: number; devCode?: string }>('/auth/signup', {
        ...form,
        snapname: form.snapname.trim().toLowerCase(),
        dob: dobIso,
        gender: gender ?? undefined,
        acceptTerms: accept,
      });
      router.replace({ pathname: '/verify', params: { userId: String(res.userId), devCode: res.devCode ?? '', to: form.mobile } });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign up failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title="Join YouthSnap"
      subtitle="It takes a minute. You must be 13 or older."
      footer={
        <>
          <ErrorBanner message={error} />
          <Button title="Create account" onPress={submit} loading={loading} disabled={!accept || !form.firstName || !form.password || tooYoung} />
        </>
      }>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Field label="First name" value={form.firstName} onChangeText={set('firstName')} autoComplete="given-name" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Last name" value={form.lastName} onChangeText={set('lastName')} autoComplete="family-name" />
        </View>
      </View>
      <Field label="Email address" value={form.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
      <Field label="Mobile number" value={form.mobile} onChangeText={set('mobile')} keyboardType="phone-pad" autoComplete="tel" placeholder="+91 98765 43210" />
      <Field
        label="Date of birth"
        value={form.dob}
        onChangeText={set('dob')}
        placeholder="DD-MM-YYYY"
        keyboardType="numbers-and-punctuation"
        error={tooYoung ? `Sorry — YouthSnap is for people aged ${MIN_AGE} and above.` : null}
      />
      <View style={{ gap: Spacing.two }}>
        <AppText variant="label">I am (optional)</AppText>
        <View style={styles.chips}>
          {([['male', 'Male'], ['female', 'Female'], [null, 'Rather not say']] as const).map(([value, label]) => (
            <Chip key={label} label={label} selected={gender === value} onPress={() => setGender(value)} />
          ))}
        </View>
        <AppText variant="caption">Colours the hearts next to names. People who see your posts see your colour. If you are under 18, only your followers do.</AppText>
      </View>
      <Field
        label="Snapname"
        value={form.snapname}
        onChangeText={(v) => set('snapname')(v.toLowerCase().replace(/\s/g, ''))}
        autoCapitalize="none"
        placeholder="your.snapname"
        error={/^[\d._]{3,}$/.test(snapname) ? 'Use at least one letter.' : snapAvailable === false ? 'Not available — try another.' : null}
        hint={
          <View style={{ gap: Spacing.two }}>
            <AppText variant="caption">
              {snapAvailable ? '✅ Available. ' : ''}
              {"Your Snapname can't be changed later."}
            </AppText>
            {!!form.firstName && suggestions.length > 0 && (
              <View style={styles.chips}>
                {suggestions.map((s) => (
                  <Chip key={s} label={s} selected={form.snapname === s} onPress={() => set('snapname')(s)} />
                ))}
              </View>
            )}
          </View>
        }
      />
      <Field
        label="Password"
        value={form.password}
        onChangeText={set('password')}
        secureTextEntry
        autoComplete="new-password"
        hint={
          form.password ? (
            <View style={{ gap: 4 }}>
              <View style={styles.meter}>
                {[1, 2, 3, 4].map((i) => (
                  <View key={i} style={[styles.meterBar, { backgroundColor: i <= strength.score ? strengthColors[strength.score] : t.surfaceStrong }]} />
                ))}
              </View>
              <AppText variant="caption">{strength.label} · at least 8 characters with a letter and a number</AppText>
            </View>
          ) : (
            'At least 8 characters with a letter and a number'
          )
        }
      />
      <Checkbox
        value={accept}
        onChange={setAccept}
        label={<AppText variant="small">I agree to the Privacy Policy, Terms & Conditions and Community rules</AppText>}
      />
      <View style={[styles.chips, { columnGap: Spacing.three }]}>
        {(['privacy', 'terms', 'rules'] as const).map((page) => (
          <Link key={page} href={{ pathname: '/info/[page]', params: { page } }} style={{ color: t.primary, fontWeight: '600', paddingVertical: Spacing.one }}>
            {INFO_PAGES[page].title}
          </Link>
        ))}
      </View>
      <Link href="/" asChild>
        <Button title="I already have an account" variant="ghost" />
      </Link>
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: Spacing.three },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  meter: { flexDirection: 'row', gap: 4 },
  meterBar: { flex: 1, height: 4, borderRadius: 2 },
});
