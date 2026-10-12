import Ionicons from '@expo/vector-icons/Ionicons';
import { Link } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthorLine, PostCard } from '@/components/post-card';
import { Suggestions } from '@/components/post-list';
import { AppText, Column, EmptyState, Loading } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { get } from '@/lib/api';
import type { Author, Post } from '@/lib/types';

interface Results {
  users: Author[];
  hashtags: { tag: string; count: number }[];
  posts: Post[];
}

export default function ExploreScreen() {
  const t = useTheme();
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
    <SafeAreaView style={{ flex: 1, backgroundColor: t.background }} edges={['top', 'left', 'right']}>
      <Column style={{ padding: Spacing.three }}>
        <View style={[styles.search, { backgroundColor: t.surface }]}>
          <Ionicons name="search" size={18} color={t.textSecondary} />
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
              <Ionicons name="close-circle" size={18} color={t.textSecondary} />
            </Pressable>
          ) : null}
        </View>
      </Column>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: Spacing.six }}>
        <Column>
          {!results ? (
            <>
              {trending.length > 0 && (
                <View style={styles.section}>
                  <AppText variant="heading">🔥 Trending this week</AppText>
                  {trending.map((h, i) => (
                    <TagRow key={h.tag} tag={h.tag} count={h.count} rank={i + 1} />
                  ))}
                </View>
              )}
              <Suggestions />
            </>
          ) : loading && !results.posts.length ? (
            <Loading />
          ) : results.users.length + results.hashtags.length + results.posts.length === 0 ? (
            <EmptyState icon="search-outline" title="Nothing found" message={`No results for “${q}”.`} />
          ) : (
            <>
              {results.users.length > 0 && (
                <View style={styles.section}>
                  <AppText variant="label" color="textSecondary">PEOPLE</AppText>
                  {results.users.map((u) => (
                    <AuthorLine key={u.snapname} author={u} />
                  ))}
                </View>
              )}
              {results.hashtags.length > 0 && (
                <View style={styles.section}>
                  <AppText variant="label" color="textSecondary">HASHTAGS</AppText>
                  {results.hashtags.map((h) => (
                    <TagRow key={h.tag} tag={h.tag} count={h.count} />
                  ))}
                </View>
              )}
              {results.posts.length > 0 && (
                <>
                  <View style={[styles.section, { paddingBottom: 0 }]}>
                    <AppText variant="label" color="textSecondary">POSTS</AppText>
                  </View>
                  {results.posts.map((p) => (
                    <PostCard key={p.id} post={p} onChange={updatePost} />
                  ))}
                </>
              )}
            </>
          )}
        </Column>
      </ScrollView>
    </SafeAreaView>
  );
}

function TagRow({ tag, count, rank }: { tag: string; count: number; rank?: number }) {
  const t = useTheme();
  return (
    <Link href={{ pathname: '/hashtag/[tag]', params: { tag } }} asChild>
      <Pressable style={styles.tagRow} accessibilityRole="link">
        <View style={[styles.tagIcon, { backgroundColor: t.surface }]}>
          <AppText variant="label" color="primary">
            {rank ?? '#'}
          </AppText>
        </View>
        <View style={{ flex: 1 }}>
          <AppText variant="label">#{tag}</AppText>
          <AppText variant="caption">
            {count} {count === 1 ? 'post' : 'posts'}
          </AppText>
        </View>
        <Ionicons name="chevron-forward" size={18} color={t.textSecondary} />
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderRadius: Radius.pill, paddingHorizontal: Spacing.three },
  input: { flex: 1, minHeight: 44, fontSize: 15 },
  section: { padding: Spacing.three, gap: Spacing.three },
  tagRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  tagIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
