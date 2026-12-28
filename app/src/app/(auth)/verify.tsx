import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { AuthShell } from '@/components/auth-shell';
import { AppText, Button, ErrorBanner, Field } from '@/components/ui';
import { ApiError, post } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { Me } from '@/lib/types';

export default function VerifyScreen() {
  const params = useLocalSearchParams<{ userId: string; devCode?: string; to?: string }>();
  const { signIn } = useSession();
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState(params.devCode || '');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  /** The code was accepted before, but the answer got lost. */
  const [ready, setReady] = useState(false);

  const verify = async () => {
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const res = await post<{ token: string; user: Me }>('/auth/verify', { userId: Number(params.userId), code });
      await signIn(res.token, res.user);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setReady(true);
      setError(e instanceof Error ? e.message : 'Verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    setError(null);
    setInfo(null);
    try {
      const res = await post<{ devCode?: string }>('/auth/resend', { userId: Number(params.userId) });
      setDevCode(res.devCode ?? '');
      setInfo('A new code is on its way. It is valid for 3 minutes.');
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setReady(true);
      setError(e instanceof Error ? e.message : 'Could not resend.');
    }
  };

  return (
    <AuthShell title="Verify your account" subtitle={`Enter the 6-digit code we sent by SMS${params.to ? ` to ${params.to}` : ''} and email.`}>
      <Field
        label="Verification code"
        value={code}
        onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
        keyboardType="number-pad"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        placeholder="••••••"
        onSubmitEditing={verify}
        style={{ fontSize: 24, letterSpacing: 8, paddingHorizontal: 16, paddingVertical: 12, flex: 1 }}
      />
      {__DEV__ && devCode ? <AppText variant="caption">Dev build: your code is {devCode}</AppText> : null}
      {info && <AppText variant="small" color="success">{info}</AppText>}
      <ErrorBanner message={error} />
      {ready && <Button title="Log in" onPress={() => router.replace('/')} />}
      <Button title="Verify & continue" onPress={verify} loading={loading} disabled={code.length !== 6} />
      <Button title="Resend code" variant="ghost" onPress={resend} />
    </AuthShell>
  );
}
