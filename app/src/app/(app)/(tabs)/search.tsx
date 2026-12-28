import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TextInput } from '@/components/text';
import { Icon } from '@/components/icon';
import { Rise, useGrow } from '@/components/motion';
import { AuthorLine, PostCard } from '@/components/post-card';
import { PostGrid } from '@/components/post-grid';
import { Suggestions } from '@/components/post-list';
import { AppText, Chip, Column, EmptyState, Loading } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { get } from '@/lib/api';
import { clips } from '@/lib/names';
import type { Author, Post } from '@/lib/types';
import { usePosts } from '@/lib/use-posts';

interface Results {
  users: Author[];
  hashtags: { tag: string; count: number }[];
  posts: Post[];
}

export default function ExploreScreen() {
  const t = useTheme();
  const feed = usePosts('/posts/explore');
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Results | null>(null);
  const [loading, setLoading] = useState(false);
  const [trending, setTrending] = useState<{ tag: string; count: number }[]>([]);

  useEffect(() => {
    get<{ tags: { tag: string; count: number }[] }>('/posts/trending-hashtags').then((r) => setTrending(r.tags)).catch(() => {});
  }, []);

  const onChangeQuery = (value: string) => {
    setQ(value);
    if (!value.trim()) setResults(null);
  };

  useEffect(() => {
    if (!q.trim()) return;
    const id = setTimeout(() => {
      setLoading(true);
      get<Results>(`/search?q=${encodeURIComponent(q.trim())}`)
        .then(setResults)
        .catch(() => {})
        .finally(() => setLoading(false));
    }, 300);
    return () => clearTimeout(id);
  }, [q]);

  const updatePost = (p: Post) => setResults((r) => r && { ...r, posts: r.posts.map((x) => (x.id === p.id ? p : x)) });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.surface }} edges={['top', 'left', 'right']}>
      <Column style={{ paddingHorizontal: Spacing.three, paddingVertical: 10 }}>
        <View style={[styles.search, { backgroundColor: t.background }]}>
          <Icon name="magnifying-glass" size={16} color={t.textSecondary} />
          <TextInput
            value={q}
            onChangeText={onChangeQuery}
            placeholder="Search people, #hashtags, posts — any language"
            placeholderTextColor={t.textSecondary}
            style={[styles.input, { color: t.text }]}
            autoCapitalize="none"
            accessibilityLabel="Search"
          />
          {q ? (
            <Pressable onPress={() => onChangeQuery('')} accessibilityLabel="Clear search">
              <Icon name="x-circle-fill" size={16} color={t.textSecondary} />
            </Pressable>
          ) : null}
        </View>
      </Column>

      {!results ? (
        <PostGrid
          feed={feed}
          header={
            <View style={{ gap: Spacing.three, paddingTop: 12, paddingBottom: Spacing.three }}>
              <Rise>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.trending}>
                  <Chip label="✨ SnapForU" onPress={() => router.push('/foryou')} />
                  <Chip label="🔥 Trending" onPress={() => router.push('/trending')} />
                  {trending.map((h) => (
                    <Chip key={h.tag} label={`#${h.tag}`} onPress={() => router.push({ pathname: '/hashtag/[tag]', params: { tag: h.tag } })} />
                  ))}
                </ScrollView>
              </Rise>
              <Rise i={1}>
                <Suggestions />
              </Rise>
            </View>
          }
          empty={<EmptyState icon="images" title="You’re all caught up" message={`New photos and ${clips} from people you don’t follow yet show up here.`} />}
        />
      ) : (
        <ScrollView style={{ backgroundColor: t.background }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: Spacing.six }}>
          <Column>
            {loading && !results.posts.length ? (
              <Loading />
            ) : results.users.length + results.hashtags.length + results.posts.length === 0 ? (
              <EmptyState icon="magnifying-glass" title="Nothing found" message={`No results for “${q}”.`} />
            ) : (
              <>
                {results.users.length > 0 && (
                  <View style={styles.section}>
                    <AppText variant="label" color="textSecondary">People</AppText>
                    {results.users.map((u, i) => (
                      <Rise key={u.snapname} i={Math.min(i, 5)}>
                        <AuthorLine author={u} />
                      </Rise>
                    ))}
                  </View>
                )}
                {results.hashtags.length > 0 && (
                  <View style={styles.section}>
                    <AppText variant="label" color="textSecondary">Hashtags</AppText>
                    {results.hashtags.map((h, i) => (
                      <Rise key={h.tag} i={Math.min(i + 1, 5)}>
                        <TagRow tag={h.tag} count={h.count} />
                      </Rise>
                    ))}
                  </View>
                )}
                {results.posts.length > 0 && (
                  <>
                    <View style={[styles.section, { paddingBottom: 0 }]}>
                      <AppText variant="label" color="textSecondary">Posts</AppText>
                    </View>
                    {results.posts.map((p, i) => (
                      <Rise key={p.id} i={Math.min(i + 2, 5)}>
                        <PostCard post={p} onChange={updatePost} />
                      </Rise>
                    ))}
                  </>
                )}
              </>
            )}
          </Column>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function TagRow({ tag, count }: { tag: string; count: number }) {
  const t = useTheme();
  const grow = useGrow();
  const row = useRef<View>(null);
  const open = () =>
    grow(row.current, { from: t.surface, to: t.background, corner: 20 }, () => router.push({ pathname: '/hashtag/[tag]', params: { tag, grown: '1' } }));
  return (
    <Pressable ref={row} onPress={open} style={styles.tagRow} accessibilityRole="link">
      <View style={[styles.tagIcon, { backgroundColor: t.surface }]}>
        <AppText variant="label" color="primary">
          #
        </AppText>
      </View>
      <View style={{ flex: 1 }}>
        <AppText variant="label">#{tag}</AppText>
        <AppText variant="caption">
          {count} {count === 1 ? 'post' : 'posts'}
        </AppText>
      </View>
      <Icon name="caret-right" size={16} color={t.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderRadius: Radius.pill, paddingHorizontal: Spacing.three },
  input: { flex: 1, minHeight: 44, fontSize: 15 },
  trending: { gap: Spacing.two, paddingHorizontal: Spacing.three },
  section: { padding: Spacing.three, gap: Spacing.three },
  tagRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  tagIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
