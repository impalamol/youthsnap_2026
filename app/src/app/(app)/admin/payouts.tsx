import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { KeyboardScreen } from '@/components/keyboard-screen';
import { AuthorLine } from '@/components/post-card';
import { AppText, Button, Column, EmptyState, ErrorBanner, Field, Loading, ToggleRow } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { ApiError, api, get, post } from '@/lib/api';
import { rupees } from '@/lib/format';
import type { Author } from '@/lib/types';

interface Withdrawal {
  id: number;
  amount: number;
  fee: number;
  gst: number;
  payout: number;
  /** Only for the admin who is paying it. */
  to: { method: 'upi'; upi: string } | { method: 'bank'; name: string; account: string; ifsc: string } | null;
  masked: string;
  paying: { me: true } | { me: false; snapname: string; canTakeOver: boolean } | null;
  createdAt: string;
  author: Author;
}

/** For YouthSnap's own team: withdrawals to pay by hand, and giving rewards. */
export default function PayoutsScreen() {
  const [open, setOpen] = useState<Withdrawal[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(
    () =>
      get<{ withdrawals: Withdrawal[] }>('/admin/wallet/withdrawals')
        .then((r) => setOpen(r.withdrawals))
        .catch((e: Error) => setError(e.message)),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  if (!open) return error ? <EmptyState icon="shield-check" title="Payouts and rewards" message={error} /> : <Loading />;
  return (
    <KeyboardScreen>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
          <ErrorBanner message={error} />
          <AppText variant="heading">To pay</AppText>
          {open.length === 0 && <AppText color="textSecondary">No withdrawals are waiting.</AppText>}
          {open.map((w) => <Payout key={w.id} withdrawal={w} onDone={load} />)}
          <Reward />
        </Column>
      </ScrollView>
    </KeyboardScreen>
  );
}

function Payout({ withdrawal: w, onDone }: { withdrawal: Withdrawal; onDone: () => void }) {
  const t = useTheme();
  const [note, setNote] = useState('');
  const [checkedBank, setCheckedBank] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (request: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await request();
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That didn’t work.');
    } finally {
      setBusy(false);
    }
  };
  const settle = (status: 'paid' | 'returned') => run(() => post(`/admin/wallet/withdrawals/${w.id}`, { status, note }));
  const claim = (on: boolean) => run(() => api(on ? 'POST' : 'DELETE', `/admin/wallet/withdrawals/${w.id}/claim`, on ? { checkedBank } : undefined));
  const ready = note.trim().length >= 3 && !busy;
  return (
    <View style={[styles.card, { backgroundColor: t.surface }]}>
      <AuthorLine author={w.author} createdAt={w.createdAt} />
      <View>
        <AppText variant="title" selectable>{rupees(w.payout)}</AppText>
        {(!w.to ? [w.masked] : w.to.method === 'upi' ? [w.to.upi] : [w.to.name, w.to.account, w.to.ifsc]).map((line) => (
          <AppText key={line} selectable>{line}</AppText>
        ))}
        <AppText variant="caption">{`${rupees(w.amount)} − fee ${rupees(w.fee)} − GST ${rupees(w.gst)}`}</AppText>
      </View>
      <ErrorBanner message={error} />
      {w.paying?.me ? (
        <>
          <Field label="Payment reference, or why it can’t be paid" value={note} onChangeText={setNote} maxLength={80} />
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <Button title="Give back" variant="secondary" small disabled={!ready} onPress={() => settle('returned')} style={{ flex: 1 }} />
            <Button title="I have paid it" small disabled={!ready} onPress={() => settle('paid')} style={{ flex: 1 }} />
          </View>
          <Button title="I won’t pay this one" variant="secondary" small disabled={busy} onPress={() => claim(false)} />
        </>
      ) : w.paying && !w.paying.canTakeOver ? (
        <AppText color="textSecondary">{`@${w.paying.snapname} is paying this one.`}</AppText>
      ) : (
        <>
          {w.paying && (
            <>
              <AppText color="textSecondary">{`@${w.paying.snapname} started paying this more than a day ago. The money may have been sent already.`}</AppText>
              <ToggleRow label="I asked them and checked the bank: it was not paid" value={checkedBank} onChange={setCheckedBank} />
            </>
          )}
          <Button title={w.paying ? 'Take over' : 'I will pay this'} small disabled={busy || (!!w.paying && !checkedBank)} onPress={() => claim(true)} />
        </>
      )}
    </View>
  );
}

const newKey = () => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

function Reward() {
  const t = useTheme();
  const [snapname, setSnapname] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [key, setKey] = useState(newKey);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const valid = /^\d{1,6}(\.\d{1,2})?$/.test(amount.trim()) && Number(amount) > 0;
  const give = async () => {
    setBusy(true);
    setMessage(null);
    const paise = Math.round(Number(amount) * 100);
    const name = snapname.trim().replace(/^@/, '');
    try {
      await post('/admin/wallet/rewards', { snapname: name, amount: paise, note, key });
      setMessage({ ok: true, text: `${rupees(paise)} added for @${name}.` });
      setAmount('');
      setKey(newKey());
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setKey(newKey());
      setMessage({ ok: false, text: e instanceof Error ? e.message : 'That didn’t work.' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={[styles.card, { backgroundColor: t.surface }]}>
      <AppText variant="heading">Give a reward</AppText>
      <AppText variant="caption">It is added to their balance. They can withdraw it, so give only what YouthSnap will pay.</AppText>
      <Field label="SnapName" value={snapname} onChangeText={setSnapname} autoCapitalize="none" autoCorrect={false} />
      <Field label="Amount in ₹" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" maxLength={9} />
      <Field label="What it is for" value={note} onChangeText={setNote} placeholder="Miss Nation prize" maxLength={80} />
      {message && (message.ok ? <AppText color="success">{message.text}</AppText> : <ErrorBanner message={message.text} />)}
      <Button title={valid ? `Give ${rupees(Math.round(Number(amount) * 100))}` : 'Give reward'} loading={busy} disabled={!valid || !snapname.trim() || note.trim().length < 3} onPress={give} />
    </View>
  );
}

const styles = StyleSheet.create({ card: { padding: Spacing.three, gap: 12, borderRadius: Radius.lg } });
