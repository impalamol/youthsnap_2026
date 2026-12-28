import { Link, router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { AuthShell } from '@/components/auth-shell';
import { Onboarding } from '@/components/onboarding';
import { AppText, Button, Checkbox, ErrorBanner, Field } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { ApiError, post } from '@/lib/api';
import { useSession } from '@/lib/session';
import { settingStore } from '@/lib/storage';
import type { Me } from '@/lib/types';

export default function StartScreen() {
  const [welcomed, setWelcomed] = useState(() => !!settingStore.get('welcomed'));
  if (welcomed) return <LoginScreen />;
  return (
    <Onboarding
      onDone={(next) => {
        settingStore.set('welcomed', '1');
        setWelcomed(true);
        if (next === 'signup') router.push('/signup');
      }}
    />
  );
}

function LoginScreen() {
  const t = useTheme();
  const { signIn } = useSession();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [snapTimer, setSnapTimer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await post<{ token: string; user: Me }>('/auth/login', { identifier, password });
      await signIn(res.token, res.user, { remember, askSnapTimer: snapTimer });
    } catch (e) {
      if (e instanceof ApiError && e.status === 403 && e.data.userId) {
        router.push({ pathname: '/verify', params: { userId: String(e.data.userId), devCode: (e.data.devCode as string) ?? '' } });
      } else {
        setError(e instanceof Error ? e.message : 'Login failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell brand title="Welcome back" subtitle="Log in with your email, mobile number or Snapname.">
      <ErrorBanner message={error} />
      <Field
        label="Email / Mobile / Snapname"
        value={identifier}
        onChangeText={setIdentifier}
        autoCapitalize="none"
        autoComplete="username"
        placeholder="e.g. aarav.d"
        returnKeyType="next"
      />
      <Field
        label="Password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry={!showPassword}
        autoComplete="current-password"
        onSubmitEditing={submit}
        right={
          <Pressable onPress={() => setShowPassword((s) => !s)} style={{ padding: Spacing.three }} accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}>
            <Icon name={showPassword ? 'eye-slash' : 'eye'} size={20} color={t.textSecondary} />
          </Pressable>
        }
      />
      <View style={{ gap: Spacing.two }}>
        <Checkbox label="Remember me" value={remember} onChange={setRemember} />
        <Checkbox
          label={
            <AppText variant="small">
              SnapTimer <AppText variant="caption">— set a time limit for this session</AppText>
            </AppText>
          }
          value={snapTimer}
          onChange={setSnapTimer}
        />
      </View>
      <Button title="Log in" onPress={submit} loading={loading} disabled={!identifier || !password} />
      <Link href="/forgot" asChild>
        <Button title="Forgot password?" variant="ghost" />
      </Link>
      <View style={{ height: 1, backgroundColor: t.border, marginVertical: Spacing.two }} />
      <Link href="/signup" asChild>
        <Button title="Create new account" variant="secondary" />
      </Link>
    </AuthShell>
  );
}
