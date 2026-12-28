import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { PostCard } from '@/components/post-card';
import { AppText, Column, ErrorBanner, Loading } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { get } from '@/lib/api';
import { compact } from '@/lib/format';
import type { Post } from '@/lib/types';

interface Statistics {
  days: number;
  totals: { followers: number; posts: number; likes: number; views: number };
  recent: { followers: number; posts: number; likes: number; comments: number; shares: number; people: number };
  topPosts: Post[];
}

export default function StatisticsScreen() {
  const t = useTheme();
  const [stats, setStats] = useState<Statistics | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    get<Statistics>('/insights/statistics').then(setStats).catch((e) => setError(e instanceof Error ? e.message : 'Could not load.'));
  }, []);

  if (!stats) return error ? <Column style={{ padding: Spacing.three }}><ErrorBanner message={error} /></Column> : <Loading />;

  const update = (post: Post) => setStats((s) => s && { ...s, topPosts: s.topPosts.map((x) => (x.id === post.id ? post : x)) });
  const remove = (id: number) => setStats((s) => s && { ...s, topPosts: s.topPosts.filter((x) => x.id !== id) });

  return (
    <ScrollView style={{ backgroundColor: t.background }} contentContainerStyle={{ paddingBottom: Spacing.six }}>
      <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
        <AppText variant="caption">Only you can see this.</AppText>
        <AppText variant="heading">Last {stats.days} days</AppText>
        <Tiles
          items={[
            ['People reached', stats.recent.people],
            ['New followers', stats.recent.followers],
            ['Likes', stats.recent.likes],
            ['Comments', stats.recent.comments],
            ['Shares', stats.recent.shares],
            ['Posts', stats.recent.posts],
          ]}
        />
        <AppText variant="heading">In total</AppText>
        <Tiles
          items={[
            ['Followers', stats.totals.followers],
            ['Posts', stats.totals.posts],
            ['Likes', stats.totals.likes],
            ['Views', stats.totals.views],
          ]}
        />
        {stats.topPosts.length > 0 && <AppText variant="heading">Most liked posts</AppText>}
      </Column>
      <Column>
        {stats.topPosts.map((p) => (
          <PostCard key={p.id} post={p} onChange={update} onDelete={remove} />
        ))}
      </Column>
    </ScrollView>
  );
}

function Tiles({ items }: { items: [label: string, value: number][] }) {
  const t = useTheme();
  return (
    <View style={styles.tiles}>
      {items.map(([label, value]) => (
        <View key={label} style={[styles.tile, { backgroundColor: t.surface }]}>
          <AppText variant="title">{compact(value)}</AppText>
          <AppText variant="caption">{label}</AppText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  tile: { flexBasis: '45%', flexGrow: 1, padding: Spacing.three, borderRadius: Radius.md },
});
