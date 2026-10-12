import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { PostList } from '@/components/post-list';
import { Chip, EmptyState } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { get } from '@/lib/api';
import { usePosts } from '@/lib/use-posts';

export default function SavedScreen() {
  const [category, setCategory] = useState<string | null>(null);
  const [categories, setCategories] = useState<{ category: string; count: number }[]>([]);
  const feed = usePosts(category ? `/posts/saved?category=${encodeURIComponent(category)}` : '/posts/saved');

  useEffect(() => {
    get<{ categories: { category: string; count: number }[] }>('/posts/saved').then((r) => setCategories(r.categories)).catch(() => {});
  }, []);

  return (
    <PostList
      feed={feed}
      header={
        categories.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', gap: Spacing.two, padding: Spacing.three }}>
              <Chip label="All" selected={!category} onPress={() => setCategory(null)} />
              {categories.map((c) => (
                <Chip key={c.category} label={`${c.category} (${c.count})`} selected={category === c.category} onPress={() => setCategory(c.category)} />
              ))}
            </View>
          </ScrollView>
        ) : undefined
      }
      empty={<EmptyState icon="bookmark-outline" title="Nothing saved yet" message="Tap the bookmark on any post to save it for later." />}
    />
  );
}
