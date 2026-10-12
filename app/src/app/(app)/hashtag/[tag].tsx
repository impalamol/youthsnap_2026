import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { PostList } from '@/components/post-list';
import { AppText, EmptyState } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { get } from '@/lib/api';
import { usePosts } from '@/lib/use-posts';

export default function HashtagScreen() {
  const { tag } = useLocalSearchParams<{ tag: string }>();
  const endpoint = `/posts/hashtag/${encodeURIComponent(tag)}`;
  const feed = usePosts(endpoint);
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    get<{ postCount: number }>(endpoint).then((r) => setCount(r.postCount)).catch(() => {});
  }, [endpoint]);

  return (
    <>
      <Stack.Screen options={{ title: `#${tag}` }} />
      <PostList
        feed={feed}
        header={
          <View style={{ padding: Spacing.three, gap: Spacing.one }}>
            <AppText variant="title">#{tag}</AppText>
            {count !== null && (
              <AppText color="textSecondary">
                Used in {count} {count === 1 ? 'post' : 'posts'}
              </AppText>
            )}
          </View>
        }
        empty={<EmptyState icon="pricetag-outline" title="No posts with this hashtag yet" message="Be the first to use it!" />}
      />
    </>
  );
}
