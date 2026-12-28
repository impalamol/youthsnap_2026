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
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', mobile: '', snapname: '', password: '', dob: '', invitation: '' });
  // What the server asks for. During the first test: an invitation, and being 18.
  const [rules, setRules] = useState({ inviteOnly: false, minAge: 13 });
  const [gender, setGender] = useState<Gender | null>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [accept, setAccept] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [snapCheck, setSnapCheck] = useState<{ name: string; available: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  useEffect(() => {
    get<typeof rules>('/auth/start').then(setRules).catch(() => {});
  }, []);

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
  const tooYoung = dobIso !== null && ageFrom(dobIso) < rules.minAge;
  const strength = passwordStrength(form.password);
  const strengthColors = [t.danger, t.danger, '#F2A13A', t.success, t.success];

  const next = async () => {
    setError(null);
    if (!dobIso) return setError('Enter your date of birth as DD-MM-YYYY.');
    if (tooYoung) return setError(`You must be at least ${rules.minAge} years old to join YouthSnap.`);
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) return setError('Enter a valid email address.');
    if (form.password.length < 8 || !/[A-Za-z]/.test(form.password) || !/[0-9]/.test(form.password)) return setError('Your password needs at least 8 characters with a letter and a number.');
    if (rules.inviteOnly) {
      setLoading(true);
      try {
        await post('/auth/invitation', { code: form.invitation });
      } catch (e) {
        return setError(e instanceof Error ? e.message : 'Could not check your invitation. Please try again.');
      } finally {
        setLoading(false);
      }
    }
    setStep(2);
  };

  const submit = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await post<{ userId: number; devCode?: string }>('/auth/signup', {
        ...form,
        email: form.email.trim(),
        snapname: form.snapname.trim().toLowerCase(),
        dob: dobIso!,
        gender: gender ?? undefined,
        acceptTerms: accept,
      });
      // The form stays behind the code page, for "Change it".
      setStep(1);
      router.push({ pathname: '/verify', params: { userId: String(res.userId), devCode: res.devCode ?? '', to: form.email.trim() } });
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Sign up failed.';
      if (/email|mobile|password|invitation/i.test(message)) setStep(1); // where it can be corrected
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title={step === 1 ? 'Join YouthSnap' : 'Make it yours'}
      subtitle={step === 1 ? `Step 1 of 2. You must be ${rules.minAge} or older.` : 'Step 2 of 2. How others will find you.'}
      footer={
        <>
          <ErrorBanner message={error} />
          {step === 1 ? (
            <Button title="Continue" onPress={next} loading={loading} disabled={(rules.inviteOnly && !form.invitation.trim()) || !form.firstName.trim() || !form.lastName.trim() || !form.email.trim() || !form.mobile.trim() || !form.dob || !form.password || tooYoung} />
          ) : (
            <>
              <Button title="Create account" onPress={submit} loading={loading} disabled={!accept || !snapname} />
              <Button title="Back" variant="ghost" onPress={() => setStep(1)} disabled={loading} />
            </>
          )}
        </>
      }>
      {step === 1 ? (
        <>
      {rules.inviteOnly && <Field label="Invitation code" value={form.invitation} onChangeText={set('invitation')} autoCapitalize="characters" autoCorrect={false} placeholder="ABCD-EFGH" hint="YouthSnap is open to invited people first." />}
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Field label="First name" value={form.firstName} onChangeText={set('firstName')} autoComplete="given-name" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Last name" value={form.lastName} onChangeText={set('lastName')} autoComplete="family-name" />
        </View>
      </View>
      <Field label="Email address" value={form.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoComplete="email" hint="We email you a code to finish." />
      <Field label="Mobile number" value={form.mobile} onChangeText={set('mobile')} keyboardType="phone-pad" autoComplete="tel" placeholder="+91 98765 43210" />
      <Field
        label="Date of birth"
        value={form.dob}
        onChangeText={set('dob')}
        placeholder="DD-MM-YYYY"
        keyboardType="numbers-and-punctuation"
        error={tooYoung ? rules.inviteOnly ? `This first test is for people of ${rules.minAge} and older.` : `Sorry — YouthSnap is for people aged ${rules.minAge} and above.` : null}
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
      <Link href="/" asChild>
        <Button title="I already have an account" variant="ghost" />
      </Link>
        </>
      ) : (
        <>
      <Field
        label="Snapname (your username)"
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
      <View style={{ gap: Spacing.two }}>
        <AppText variant="label">I am (optional)</AppText>
        <View style={styles.chips}>
          {([['male', 'Male'], ['female', 'Female'], [null, 'Rather not say']] as const).map(([value, label]) => (
            <Chip key={label} label={label} selected={gender === value} onPress={() => setGender(value)} />
          ))}
        </View>
        <AppText variant="caption">Colours the hearts next to names. People who see your posts see your colour. If you are under 18, only your followers do.</AppText>
      </View>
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
        </>
      )}
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: Spacing.three },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  meter: { flexDirection: 'row', gap: 4 },
  meterBar: { flex: 1, height: 4, borderRadius: 2 },
});
