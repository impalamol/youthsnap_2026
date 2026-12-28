import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, View } from 'react-native';

import { EarningCard, EntryRow } from '@/components/earning-card';
import { Rise, useSettled } from '@/components/motion';
import { AppText, Column, EmptyState, ErrorBanner, Loading } from '@/components/ui';
import { FeedCard, Spacing, useTheme } from '@/constants/theme';
import { get } from '@/lib/api';
import type { Wallet, WalletEntry } from '@/lib/types';

/** Money from people and rewards, and everything that happened with it. */
export default function EarningsScreen() {
  const t = useTheme();
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [entries, setEntries] = useState<WalletEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const settled = useSettled(!!wallet);

  // On focus, so the balance is right after coming back from a withdrawal.
  useFocusEffect(
    useCallback(() => {
      Promise.all([get<Wallet>('/wallet'), get<{ entries: WalletEntry[] }>('/wallet/entries')])
        .then(([w, e]) => {
          setWallet(w);
          setEntries(e.entries);
          setError(null);
        })
        .catch((e: Error) => setError(e.message));
    }, []),
  );

  const loadMore = () => {
    const last = entries.at(-1);
    if (!last) return;
    get<{ entries: WalletEntry[] }>(`/wallet/entries?before=${last.id}`)
      .then((r) => setEntries((all) => (all.at(-1)?.id === last.id ? [...all, ...r.entries] : all)))
      .catch(() => {});
  };

  if (!wallet) return error ? <EmptyState icon="wallet" title="Earnings" message={error} /> : <Loading />;
  return (
    <FlatList
      style={{ backgroundColor: t.background }}
      contentContainerStyle={{ paddingBottom: Spacing.six }}
      data={entries.slice(1)} // the latest one is on the card
      keyExtractor={(e) => String(e.id)}
      onEndReached={loadMore}
      ListHeaderComponent={
        <Column style={{ padding: FeedCard.margin, gap: 12 }}>
          <ErrorBanner message={error} />
          <Rise>
            <EarningCard wallet={wallet} />
          </Rise>
          {entries.length > 1 && <AppText variant="label" style={{ marginTop: 8, marginLeft: 8 }}>Earlier</AppText>}
        </Column>
      }
      ListEmptyComponent={entries.length ? null : <EmptyState icon="gift" title="No earnings yet" message="Gifts from people and rewards from YouthSnap show up here." />}
      renderItem={({ item, index }) => (
        <Rise i={index + 2} still={settled || index > 5}>
          <Column>
            <View style={{ paddingHorizontal: Spacing.three, paddingVertical: 10 }}>
              <EntryRow entry={item} />
            </View>
          </Column>
        </Rise>
      )}
    />
  );
}
