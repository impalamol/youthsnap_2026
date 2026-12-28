import { router } from 'expo-router';
import { useState } from 'react';

import { AuthShell } from '@/components/auth-shell';
import { AppText, Button, ErrorBanner, Field } from '@/components/ui';
import { post } from '@/lib/api';

export default function ForgotScreen() {
  const [identifier, setIdentifier] = useState('');
  const [step, setStep] = useState<'request' | 'reset' | 'done'>('request');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [devCode, setDevCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setLoading(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  };

  if (step === 'done') {
    return (
      <AuthShell title="Password updated 🎉" subtitle="You've been signed out everywhere. Log in with your new password.">
        <Button title="Back to login" onPress={() => router.dismissTo('/')} />
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={step === 'request' ? 'Forgot password?' : 'Set a new password'}
      subtitle={
        step === 'request'
          ? "Enter your email, mobile or Snapname and we'll email you a code."
          : 'If this account exists, a code is on its way to its email address. It expires in 10 minutes. No code? Look in Spam, check the spelling, or wait 15 minutes if you asked several times.'
      }>
      {step === 'request' ? (
        <>
          <Field label="Email / Mobile / Snapname" value={identifier} onChangeText={setIdentifier} autoCapitalize="none" />
          <ErrorBanner message={error} />
          <Button
            title="Send code"
            loading={loading}
            disabled={!identifier}
            onPress={() =>
              run(async () => {
                const res = await post<{ devCode?: string }>('/auth/forgot', { identifier });
                setDevCode(res.devCode ?? '');
                setStep('reset');
              })
            }
          />
        </>
      ) : (
        <>
          <Field
            label="Code"
            value={code}
            onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad"
            autoComplete="one-time-code"
          />
          {__DEV__ && devCode ? <AppText variant="caption">Dev build: your code is {devCode}</AppText> : null}
          <Field
            label="New password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="new-password"
            hint="At least 8 characters with a letter and a number"
          />
          <ErrorBanner message={error} />
          <Button
            title="Update password"
            loading={loading}
            disabled={code.length !== 6 || password.length < 8}
            onPress={() =>
              run(async () => {
                await post('/auth/reset', { identifier, code, newPassword: password });
                setStep('done');
              })
            }
          />
          <Button title="Send a new code" variant="ghost" onPress={() => setStep('request')} />
        </>
      )}
    </AuthShell>
  );
}
