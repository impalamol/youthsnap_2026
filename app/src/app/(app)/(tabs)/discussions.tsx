import { Link, Stack, router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { AppText, Avatar, Button, Chip, Column, EmptyState, Loading } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { get } from '@/lib/api';
import { displayName, timeAgo } from '@/lib/format';
import type { Discussion } from '@/lib/types';

export default function DiscussionsScreen() {
  const t = useTheme();
  const [kind, setKind] = useState<'all' | 'general' | 'debate'>('all');
  const [items, setItems] = useState<Discussion[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    () =>
      get<{ discussions: Discussion[] }>(`/discussions${kind === 'all' ? '' : `?kind=${kind}`}`)
        .then((r) => setItems(r.discussions))
        .catch(() => setItems([])),
    [kind],
  );

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return (
    <>
      <Stack.Screen
        options={{ headerRight: () => <Button small title="New" icon="add" onPress={() => router.push('/new-discussion')} style={{ marginRight: Spacing.three }} /> }}
      />
      <FlatList
        style={{ backgroundColor: t.background }}
        data={items ?? []}
        keyExtractor={(d) => String(d.id)}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={t.primary}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
        ListHeaderComponent={
          <Column style={styles.filters}>
            <Chip label="All" selected={kind === 'all'} onPress={() => setKind('all')} />
            <Chip label="💬 General" selected={kind === 'general'} onPress={() => setKind('general')} />
            <Chip label="⚖️ Debates" selected={kind === 'debate'} onPress={() => setKind('debate')} />
          </Column>
        }
        ListEmptyComponent={
          items === null ? (
            <Loading />
          ) : (
            <EmptyState
              icon="chatbubbles-outline"
              title="No discussions yet"
              message="Start a conversation or a debate — pick a topic and let people weigh in."
              action={<Button title="Start a discussion" onPress={() => router.push('/new-discussion')} />}
            />
          )
        }
        renderItem={({ item }) => (
          <Column>
            <DiscussionCard d={item} />
          </Column>
        )}
        contentContainerStyle={{ paddingBottom: Spacing.six }}
      />
    </>
  );
}

function DiscussionCard({ d }: { d: Discussion }) {
  const t = useTheme();
  const total = d.withCount + d.againstCount;
  const withPct = total ? Math.round((d.withCount / total) * 100) : 50;
  return (
    <Link href={{ pathname: '/discussion/[id]', params: { id: d.id } }} asChild>
      <Pressable style={({ pressed }) => [styles.card, { borderColor: t.border, opacity: pressed ? 0.85 : 1 }]}>
        <View style={styles.meta}>
          <AppText variant="caption" color="primary" style={{ fontWeight: '800' }}>
            {d.kind === 'debate' ? '⚖️ DEBATE' : '💬 DISCUSSION'}
          </AppText>
          <AppText variant="caption">· {d.category}</AppText>
          {d.visibility === 'followers' && <AppText variant="caption">· 👥 Followers</AppText>}
          {d.ended && <AppText variant="caption">· Ended</AppText>}
        </View>
        <AppText variant="heading">{d.topic}</AppText>
        {d.description ? (
          <AppText color="textSecondary" numberOfLines={2}>
            {d.description}
          </AppText>
        ) : null}
        {d.kind === 'debate' && (
          <View style={{ gap: 4 }}>
            <View style={[styles.split, { backgroundColor: t.debateAgainst }]}>
              <View style={{ width: `${withPct}%`, backgroundColor: t.success, opacity: total ? 1 : 0.25 }} />
            </View>
            <View style={styles.meta}>
              <AppText variant="caption">👍 With {d.withCount}</AppText>
              <View style={{ flex: 1 }} />
              <AppText variant="caption">Against {d.againstCount} 👎</AppText>
            </View>
          </View>
        )}
        <View style={styles.meta}>
          <Avatar user={d.author} size={22} />
          <AppText variant="caption">
            {displayName(d.author)} · {timeAgo(d.createdAt)} · {d.replies} {d.replies === 1 ? 'reply' : 'replies'}
          </AppText>
        </View>
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  filters: { flexDirection: 'row', gap: Spacing.two, padding: Spacing.three },
  card: { marginHorizontal: Spacing.three, marginBottom: Spacing.three, padding: Spacing.three, borderRadius: Radius.lg, borderWidth: 1, gap: Spacing.two },
  meta: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one, flexWrap: 'wrap' },
  split: { height: 8, borderRadius: 4, overflow: 'hidden', flexDirection: 'row' },
});
