import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { FollowButton, PersonName } from '@/components/person-name';
import { AppText, Avatar, EmptyState, Loading } from '@/components/ui';
import { FeedCard, Spacing, useTheme } from '@/constants/theme';
import { get } from '@/lib/api';
import { compact } from '@/lib/format';
import type { Author } from '@/lib/types';

interface Star {
  user: Author;
  rank: number;
  followers: number;
}

/** Everyone who is a SnapStar now, best first. */
export default function SnapStarsScreen() {
  const t = useTheme();
  const [stars, setStars] = useState<Star[] | null>(null);
  const [failed, setFailed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      get<{ stars: Star[] }>('/snapstars').then((r) => setStars(r.stars)).catch(() => setFailed(true));
    }, []),
  );

  if (!stars) return failed ? <EmptyState icon="sparkle" title="Couldn’t load SnapStars" message="Please try again." /> : <Loading />;
  return (
    <FlatList
      data={stars}
      keyExtractor={(s) => s.user.snapname}
      style={{ backgroundColor: t.background }}
      contentContainerStyle={styles.list}
      ListHeaderComponent={
        <AppText variant="small" color="textSecondary" style={styles.about}>
          The people with the most followers and activity in the last 30 days. Post often and get likes, comments and views to join them.
        </AppText>
      }
      ListEmptyComponent={<EmptyState icon="sparkle" title="No SnapStars yet" message="The first ones show up here soon." />}
      renderItem={({ item }) => (
        <Pressable
          onPress={() => router.push({ pathname: '/user/[snapname]', params: { snapname: item.user.snapname } })}
          accessibilityRole="link"
          style={[styles.row, { backgroundColor: t.surface }]}>
          <AppText variant="label" style={styles.rank}>{item.rank}</AppText>
          <Avatar user={item.user} size={48} />
          <View style={{ flex: 1 }}>
            <PersonName user={item.user} />
            <AppText variant="caption" numberOfLines={1}>
              @{item.user.snapname} · {compact(item.followers)} {item.followers === 1 ? 'follower' : 'followers'}
            </AppText>
          </View>
          <FollowButton snapname={item.user.snapname} />
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  list: { padding: FeedCard.margin, gap: FeedCard.margin, paddingBottom: Spacing.six },
  about: { paddingHorizontal: Spacing.two, paddingVertical: Spacing.one },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: FeedCard.corner },
  rank: { minWidth: 22, textAlign: 'center' },
});
