import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChallengeCard } from '@/components/challenge-card';
import { Button, Chip, Column, EmptyState, Loading } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { get } from '@/lib/api';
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

  return (
    <>
      <Stack.Screen options={{ headerRight: () => <Button small title="New" icon="add" onPress={() => router.push('/new-challenge')} /> }} />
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
            {SCOPES.map((s) => (
              <Chip key={s.key} label={s.label} selected={s.key === scope.key} onPress={() => setScope(s)} />
            ))}
          </Column>
        }
        ListEmptyComponent={
          !current ? (
            <Loading />
          ) : current.failed ? (
            <EmptyState icon="cloud-offline-outline" title="Couldn’t load challenges" action={<Button title="Try again" onPress={load} />} />
          ) : (
            <EmptyState
              icon="trophy-outline"
              title="Nothing here yet"
              message={scope.empty}
              action={<Button title="Start a challenge" onPress={() => router.push('/new-challenge')} />}
            />
          )
        }
        renderItem={({ item }) => (
          <Column>
            <ChallengeCard challenge={item} />
          </Column>
        )}
      />
    </>
  );
}

const styles = StyleSheet.create({
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, padding: Spacing.three },
});
