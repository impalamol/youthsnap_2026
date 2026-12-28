import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AwardBadge } from '@/components/award-badge';
import { PostList } from '@/components/post-list';
import { AppText, Avatar, Column, EmptyState } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { get } from '@/lib/api';
import { displayName } from '@/lib/format';
import type { AwardKind, Post } from '@/lib/types';
import { usePosts } from '@/lib/use-posts';

export default function TrendingScreen() {
  const t = useTheme();
  const feed = usePosts('/posts/trending');
  const [winners, setWinners] = useState<{ kind: AwardKind; post: Post }[]>([]);

  useEffect(() => {
    get<{ winners: { kind: AwardKind; post: Post }[] }>('/posts/trending').then((r) => setWinners(r.winners)).catch(() => {});
  }, []);

  return (
    <PostList
      feed={feed}
      header={
        <Column style={{ padding: Spacing.three, gap: Spacing.two }}>
          {winners.length > 0 && <AppText variant="heading">Winners</AppText>}
          {winners.map(({ kind, post }) => (
            <Pressable
              key={kind}
              onPress={() => router.push({ pathname: '/post/[id]', params: { id: post.id } })}
              accessibilityRole="link"
              style={[styles.winner, { backgroundColor: t.surface }]}>
              <Avatar user={post.author} size={40} />
              <View style={{ flex: 1 }}>
                <AppText variant="label" numberOfLines={1}>{displayName(post.author)}</AppText>
                <AppText variant="caption" numberOfLines={1}>{post.title || post.body || `@${post.author.snapname}`}</AppText>
              </View>
              <AwardBadge kind={kind} />
            </Pressable>
          ))}
          <AppText variant="heading" style={winners.length ? { marginTop: Spacing.two } : undefined}>Trending now</AppText>
          <AppText variant="caption">Posts seen and shared by the most people in the last 7 days.</AppText>
        </Column>
      }
      empty={<EmptyState icon="flame-outline" title="Nothing is trending yet" message="Posts that many people see and share show up here." />}
    />
  );
}

const styles = StyleSheet.create({
  winner: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, padding: Spacing.two, borderRadius: Radius.md },
});
