import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { KeyboardScreen } from '@/components/keyboard-screen';
import { AppText, Button, Chip, Column, EmptyState, ErrorBanner, Field, Loading } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { get, post } from '@/lib/api';
import { rupees } from '@/lib/format';
import type { Wallet } from '@/lib/types';

/** Typed rupees to paise, or null. */
const toPaise = (text: string) => (/^\d{1,7}(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : null);

/** The code is sent; it counts only for this amount and account. */
interface Sent {
  sentTo: string;
  to: string;
  amount: number;
  payout: number;
  devCode?: string;
}

/** Takes money out of the balance: shows exactly what is taken off before asking. The server works it out again itself. */
export default function WithdrawScreen() {
  const t = useTheme();
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'upi' | 'bank'>('upi');
  const [upi, setUpi] = useState('');
  const [name, setName] = useState('');
  const [account, setAccount] = useState('');
  const [accountAgain, setAccountAgain] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [via, setVia] = useState<'mobile' | 'email'>('mobile');
  const [sent, setSent] = useState<Sent | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    get<Wallet>('/wallet')
      .then((w) => {
        setWallet(w);
        setAmount((Math.min(w.balance, w.rules.max) / 100).toFixed(2).replace(/\.00$/, ''));
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  if (!wallet) return error ? <EmptyState icon="wallet" title="Withdraw" message={error} /> : <Loading />;

  const { feePercent, gstPercent, min, max } = wallet.rules;
  const paise = toPaise(amount.trim());
  const problem =
    paise === null ? 'Enter an amount in rupees.' : paise < min ? `You can withdraw ${rupees(min)} or more.` : paise > max ? `You can withdraw up to ${rupees(max)} at a time.` : paise > wallet.balance ? 'That is more than your balance.' : null;
  const fee = Math.round(((paise ?? 0) * feePercent) / 100);
  const gst = Math.round((fee * gstPercent) / 100);

  const run = async (action: () => Promise<void>) => {
    setSending(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That didn’t work.');
    } finally {
      setSending(false);
    }
  };
  const askCode = () =>
    run(async () => {
      const to = method === 'upi' ? { method, upi } : { method, name, account, ifsc };
      setSent(await post<Sent>('/wallet/withdraw/code', { amount: paise, to, password, via }));
      setCode('');
    });
  const confirm = () =>
    run(async () => {
      await post('/wallet/withdraw', { code });
      if (router.canGoBack()) router.back();
      else router.replace('/earnings');
    });

  if (sent) {
    return (
      <KeyboardScreen>
        <ScrollView keyboardShouldPersistTaps="handled">
          <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
            <View style={[styles.sums, { backgroundColor: t.surface }]}>
              <Line label="You receive" value={rupees(sent.payout)} strong />
              <Line label="Sent to" value={sent.to} />
            </View>
            <Field
              label="Verification code"
              value={code}
              onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              placeholder="••••••"
              autoFocus
              hint={`We sent a 6-digit code to ${sent.sentTo}. It is valid for 3 minutes. Never tell it to anyone.`}
            />
            {__DEV__ && sent.devCode ? <AppText variant="caption">Dev build: your code is {sent.devCode}</AppText> : null}
            <ErrorBanner message={error} />
            <Button title={`Withdraw ${rupees(sent.amount)}`} onPress={confirm} loading={sending} disabled={code.length !== 6} />
            <Button title="Send a new code" variant="ghost" onPress={askCode} disabled={sending} />
            <Button title="Change something" variant="ghost" onPress={() => { setSent(null); setError(null); }} disabled={sending} />
          </Column>
        </ScrollView>
      </KeyboardScreen>
    );
  }

  const mismatch = accountAgain.length > 0 && accountAgain !== account;
  const whereReady = method === 'upi' ? !!upi.trim() : name.trim().length >= 3 && account.length >= 9 && accountAgain === account && ifsc.length === 11;

  return (
    <KeyboardScreen>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
          <Field label="Amount in ₹" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" maxLength={10} error={amount ? problem : null} hint={`Your balance is ${rupees(wallet.balance)}`} />
          <View style={[styles.sums, { backgroundColor: t.surface }]}>
            <Line label="You withdraw" value={rupees(paise ?? 0)} />
            <Line label={`Platform fee (${feePercent}%)`} value={rupees(-fee)} />
            <Line label={`GST on the fee (${gstPercent}%)`} value={rupees(-gst)} />
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />
            <Line label="You receive" value={rupees((paise ?? 0) - fee - gst)} strong />
          </View>
          <View style={{ gap: Spacing.two }}>
            <AppText variant="label">Send it to</AppText>
            <View style={styles.choices}>
              <Chip label="UPI" selected={method === 'upi'} onPress={() => setMethod('upi')} />
              <Chip label="Bank account" selected={method === 'bank'} onPress={() => setMethod('bank')} />
            </View>
          </View>
          {method === 'upi' ? (
            <Field label="UPI ID" value={upi} onChangeText={setUpi} placeholder="name@bank" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" maxLength={100} hint="Check it carefully. Money sent to a wrong UPI ID can’t be brought back." />
          ) : (
            <>
              <Field label="Name on the account" value={name} onChangeText={setName} autoComplete="name" maxLength={80} />
              <Field label="Account number" value={account} onChangeText={(v) => setAccount(v.replace(/\D/g, ''))} keyboardType="number-pad" autoComplete="off" maxLength={18} />
              <Field label="Account number again" value={accountAgain} onChangeText={(v) => setAccountAgain(v.replace(/\D/g, ''))} keyboardType="number-pad" autoComplete="off" maxLength={18} error={mismatch ? 'The two numbers are not the same.' : null} />
              <Field label="IFSC code" value={ifsc} onChangeText={(v) => setIfsc(v.toUpperCase().replace(/[^A-Z0-9]/g, ''))} placeholder="SBIN0001234" autoCapitalize="characters" autoCorrect={false} maxLength={11} hint="It is in your passbook and your bank’s app." />
            </>
          )}
          <Field label="Your YouthSnap password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="current-password" hint="So nobody else with your phone can take out your money." />
          <View style={{ gap: Spacing.two }}>
            <AppText variant="label">Send me a code by</AppText>
            <View style={styles.choices}>
              <Chip label="SMS" selected={via === 'mobile'} onPress={() => setVia('mobile')} />
              <Chip label="Email" selected={via === 'email'} onPress={() => setVia('email')} />
            </View>
          </View>
          <ErrorBanner message={error} />
          <Button title="Send code" onPress={askCode} loading={sending} disabled={!!problem || !whereReady || !password} />
        </Column>
      </ScrollView>
    </KeyboardScreen>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  const weight = strong ? { fontWeight: '700' as const } : undefined;
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.two }}>
      <AppText color={strong ? 'text' : 'textSecondary'} style={weight}>{label}</AppText>
      <AppText style={weight}>{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  sums: { padding: Spacing.three, gap: 12, borderRadius: Radius.lg },
  choices: { flexDirection: 'row', gap: Spacing.two },
});
