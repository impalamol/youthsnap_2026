import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, type View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChallengeCard } from '@/components/challenge-card';
import { Icon } from '@/components/icon';
import { Rise, useGrow, useSettled } from '@/components/motion';
import { STAGE_DARK, STAGE_YELLOW } from '@/components/stage';
import { AppText, Button, Chip, Column, EmptyState, Loading } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { get } from '@/lib/api';
import { TITLES } from '@/lib/names';
import type { Challenge } from '@/lib/types';

const SCOPES = [
  { key: 'open', label: '🔥 Open', empty: 'No open challenges right now. Start one!' },
  { key: 'invited', label: '🎯 For me', empty: 'When someone challenges you, it shows up here.' },
  { key: 'mine', label: 'Mine', empty: 'Challenges you start or enter show up here.' },
  { key: 'ended', label: 'Ended', empty: 'Finished challenges and their winners show up here.' },
] as const;

export default function ChallengesScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const grow = useGrow();
  const contests = useRef<View>(null);
  const [scope, setScope] = useState<(typeof SCOPES)[number]>(SCOPES[0]);
  const [result, setResult] = useState<{ scope: string; items: Challenge[]; failed: boolean } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const { challenges } = await get<{ challenges: Challenge[] }>(`/challenges?scope=${scope.key}`);
      setResult({ scope: scope.key, items: challenges, failed: false });
    } catch {
      setResult({ scope: scope.key, items: [], failed: true });
    }
  }, [scope]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const current = result?.scope === scope.key ? result : null;
  const settled = useSettled(!!current);

  return (
    <>
      <Stack.Screen options={{ headerRight: () => <Button small title="New" icon="plus" onPress={() => router.push('/new-challenge')} /> }} />
      <FlatList
        style={{ backgroundColor: t.background }}
        contentContainerStyle={{ paddingBottom: insets.bottom + Spacing.four }}
        data={current?.items ?? []}
        keyExtractor={(c) => String(c.id)}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={t.primary}
            colors={[t.primary]}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
        ListHeaderComponent={
          <Column style={styles.filters}>
            <Pressable ref={contests} onPress={() => grow(contests.current, { from: STAGE_DARK, to: STAGE_DARK, corner: 18 }, () => router.push('/contests'))} style={styles.contests} accessibilityRole="link">
              <Icon name="crown-fill" size={26} color={STAGE_YELLOW} />
              <AppText variant="label" style={{ flex: 1, color: '#fff' }}>{TITLES.nation.both} and {TITLES.world.both}</AppText>
              <Icon name="caret-right" size={18} color="#fff" />
            </Pressable>
            {SCOPES.map((s) => (
              <Chip key={s.key} label={s.label} selected={s.key === scope.key} onPress={() => setScope(s)} />
            ))}
          </Column>
        }
        ListEmptyComponent={
          !current ? (
            <Loading />
          ) : current.failed ? (
            <EmptyState icon="cloud-slash" title="Couldn’t load challenges" action={<Button title="Try again" onPress={load} />} />
          ) : (
            <EmptyState
              icon="trophy"
              title="Nothing here yet"
              message={scope.empty}
              action={<Button title="Start a challenge" onPress={() => router.push('/new-challenge')} />}
            />
          )
        }
        renderItem={({ item, index }) => {
          const card = (
            <Column>
              <ChallengeCard challenge={item} />
            </Column>
          );
          // Only those on the first screen, so nothing moves while scrolling.
          return <Rise i={index} still={settled || index > 3}>{card}</Rise>;
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  contests: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: STAGE_DARK },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, padding: Spacing.three },
});
