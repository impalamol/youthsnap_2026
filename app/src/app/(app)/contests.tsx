import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CrownBadge, GOLD, TimeLeft } from '@/components/crown';
import { Icon } from '@/components/icon';
import { Rise, useGrow } from '@/components/motion';
import { Glow, STAGE_DARK } from '@/components/stage';
import { AppText, Avatar, Column, ErrorBanner, Loading } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { get, mediaUri, post } from '@/lib/api';
import { displayName } from '@/lib/format';
import { TITLES } from '@/lib/names';
import { useMe } from '@/lib/session';
import type { Contest, ContestKind } from '@/lib/types';
import { goBack } from '@/lib/nav';

interface Data {
  live: Contest[];
  next: { kind: ContestKind; startsAt: string }[];
  past: Contest[];
}

const NEXT_COLORS: Record<ContestKind, string> = { nation: '#B9A2FF', world: '#8FCBFF' };
/** How much of each card lies under the next one. */
const UNDER = 48;

const open = (id: number) => router.push({ pathname: '/contest/[id]', params: { id } });

/** Miss / Mr. Nation and World: what is on, what comes next and who won before. */
export default function ContestsScreen() {
  const me = useMe();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<ContestKind | null>(null);

  const load = useCallback(() => {
    get<Data>('/contests').then(setData).catch(() => setError('The contests couldn’t be loaded. Please try again.'));
  }, []);
  useFocusEffect(load);

  /** Everyone gets a notification, so the team taps twice. */
  const start = async (kind: ContestKind) => {
    if (asking !== kind) return setAsking(kind);
    setAsking(null);
    try {
      open((await post<{ id: number }>('/admin/contests', { kind })).id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Please try again.');
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="light" />
      <Glow color={GOLD} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: Spacing.six }}>
        <Column style={{ paddingHorizontal: 20 }}>
          <Rise style={{ alignItems: 'center', paddingTop: 64, paddingBottom: 40, gap: 18 }}>
            <Icon name="crown-fill" size={72} color={GOLD} />
            <AppText style={styles.title} accessibilityRole="header">Wear the crown</AppText>
          </Rise>
          <ErrorBanner message={error} />
          {!data && !error && <Loading />}

          {/* Lying over each other like a hand of cards. */}
          {data && (
            <View style={styles.stack}>
              {data.live.map((c, i) => (
                <LiveCard key={c.id} contest={c} i={i} />
              ))}
              {data.next
                .filter((n) => !data.live.some((c) => c.kind === n.kind))
                .map((n, i) => (
                  <Rise key={n.kind} i={data.live.length + i} style={[styles.card, { backgroundColor: NEXT_COLORS[n.kind] }]}>
                    <AppText style={styles.liveTitle}>{TITLES[n.kind].both}</AppText>
                    <AppText variant="small" style={{ color: STAGE_DARK }}>
                      Starts {new Date(n.startsAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })} · one week · {n.kind === 'nation' ? 'every 6 months' : 'every year'}
                    </AppText>
                    <TimeLeft to={n.startsAt} color={STAGE_DARK} />
                    {me.isAdmin && (
                      <Pressable onPress={() => start(n.kind)} hitSlop={8} accessibilityRole="button">
                        <AppText variant="small" style={{ color: STAGE_DARK, fontWeight: '700', textDecorationLine: 'underline' }}>
                          {asking === n.kind ? 'Tap again: everyone will be told' : 'Admin: start now'}
                        </AppText>
                      </Pressable>
                    )}
                  </Rise>
                ))}
            </View>
          )}

          {data?.past.some((c) => c.winners.length > 0) && <AppText style={styles.section}>Hall of fame</AppText>}
          {data?.past
            .filter((c) => c.winners.length > 0)
            .map((c) => (
              <Pressable key={c.id} onPress={() => open(c.id)} style={{ gap: 10, marginBottom: 28 }} accessibilityRole="link">
                <View style={{ flexDirection: 'row', gap: 16 }}>
                  {c.winners.map((w) => (
                    <View key={w.category} style={styles.winner}>
                      {w.photoUrl ? (
                        <Image source={{ uri: mediaUri(w.photoUrl) }} style={styles.winnerPhoto} contentFit="cover" />
                      ) : (
                        <Avatar user={w.user} size={120} />
                      )}
                      <CrownBadge label={`${TITLES[c.kind][w.category]} ${c.startsAt.slice(0, 4)}`} />
                      <AppText variant="label" style={{ color: '#fff' }} numberOfLines={1}>{displayName(w.user)}</AppText>
                    </View>
                  ))}
                </View>
              </Pressable>
            ))}
        </Column>
      </ScrollView>
      <Pressable onPress={() => (router.canGoBack() ? goBack() : router.replace('/'))} hitSlop={12} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
        <Icon name="x" size={20} color="#fff" />
      </Pressable>
    </SafeAreaView>
  );
}

function LiveCard({ contest: c, i }: { contest: Contest; i: number }) {
  const grow = useGrow();
  const card = useRef<View>(null);
  return (
    <Rise i={i}>
      <Pressable ref={card} onPress={() => grow(card.current, { from: GOLD, to: STAGE_DARK, corner: 28 }, () => open(c.id))} style={[styles.card, { backgroundColor: GOLD }]} accessibilityRole="link">
        <AppText style={styles.liveLabel}>On now</AppText>
        <AppText style={styles.liveTitle}>{TITLES[c.kind].both}</AppText>
        <AppText style={{ color: STAGE_DARK }}>{c.prize ? `Win ${c.prize}` : 'The 10 most followed people. You choose the winner.'}</AppText>
        <View style={styles.go}>
          <AppText variant="label" style={{ color: '#fff' }}>Vote now</AppText>
          <Icon name="caret-right" size={16} color="#fff" />
        </View>
      </Pressable>
    </Rise>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: STAGE_DARK, overflow: 'hidden' },
  close: { position: 'absolute', top: 14, right: 16, width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
  title: { color: '#fff', fontSize: 38, lineHeight: 46, fontWeight: '800', textAlign: 'center' },
  stack: { borderRadius: 28, overflow: 'hidden', marginBottom: 20 },
  // The lower part lies under the next card.
  card: { borderRadius: 28, padding: 24, paddingBottom: 24 + UNDER, gap: 12, marginBottom: -UNDER },
  liveLabel: { color: STAGE_DARK, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  liveTitle: { color: STAGE_DARK, fontSize: 28, lineHeight: 36, fontWeight: '800' },
  go: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 50, borderRadius: 25, backgroundColor: STAGE_DARK, marginTop: 10 },
  section: { color: GOLD, fontSize: 20, lineHeight: 28, fontWeight: '700', marginTop: 24, marginBottom: 18 },
  winner: { flex: 1, maxWidth: 220, alignItems: 'center', gap: 12 },
  winnerPhoto: { width: '100%', aspectRatio: 0.8, borderRadius: 18, borderWidth: 3, borderColor: GOLD },
});
