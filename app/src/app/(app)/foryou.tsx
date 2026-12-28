import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { PostList } from '@/components/post-list';
import { Chip, Column, EmptyState } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { TOPIC_GROUPS } from '@/lib/topics';
import { usePosts } from '@/lib/use-posts';

/** SnapForU: what is going on in films, tech, cars, jobs and so on. */
export default function ForYouScreen() {
  const params = useLocalSearchParams<{ topic?: string }>();
  const start = TOPIC_GROUPS.find((g) => g.id === params.topic || g.topics.some((x) => x.id === params.topic)) ?? TOPIC_GROUPS[0];
  const [group, setGroup] = useState(start);
  const [topic, setTopic] = useState(params.topic && start.topics.length > 1 && start.id !== params.topic ? params.topic : null);
  // Someone who tapped a topic on a post wants to see posts, also when none of them is trending.
  const [sort, setSort] = useState<'trending' | 'new'>(params.topic ? 'new' : 'trending');
  const feed = usePosts(`/posts/foryou?topic=${topic ?? group.id}&sort=${sort}`);

  return (
    <PostList
      feed={feed}
      header={
        <Column style={{ paddingVertical: Spacing.three, gap: 12 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {TOPIC_GROUPS.map((g) => (
              <Chip
                key={g.id}
                label={g.label}
                selected={g.id === group.id}
                onPress={() => {
                  setGroup(g);
                  setTopic(null);
                }}
              />
            ))}
          </ScrollView>
          {group.topics.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
              <Chip label="All" selected={topic === null} onPress={() => setTopic(null)} />
              {group.topics.map((x) => (
                <Chip key={x.id} label={x.label} selected={topic === x.id} onPress={() => setTopic(x.id)} />
              ))}
            </ScrollView>
          )}
          <ScrollView horizontal contentContainerStyle={styles.row}>
            <Chip label="🔥 Trending" selected={sort === 'trending'} onPress={() => setSort('trending')} />
            <Chip label="New" selected={sort === 'new'} onPress={() => setSort('new')} />
          </ScrollView>
        </Column>
      }
      empty={
        sort === 'trending' ? (
          <EmptyState icon="flame" title="Nothing is trending here yet" message="Look at the new posts, or share one yourself." />
        ) : (
          <EmptyState icon="images" title="No posts here yet" message="Choose this topic when you create a post, and yours will be the first." />
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  row: { gap: Spacing.two, paddingHorizontal: Spacing.three },
});
