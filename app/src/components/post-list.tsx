import { Link } from 'expo-router';
import { useIsFocused } from 'expo-router/react-navigation';
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View, type ViewToken } from 'react-native';

import { PostCard } from '@/components/post-card';
import { useTabBarSpace } from '@/components/tab-bar';
import { AppText, Avatar, Button, Column, ErrorBanner, Loading } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { get, post } from '@/lib/api';
import { displayName } from '@/lib/format';
import type { Author, Profile } from '@/lib/types';
import type { usePosts } from '@/lib/use-posts';

/** Spec: user & page suggestions appear after every 15 posts on the SnapLine and profiles. */
const SUGGESTION_INTERVAL = 15;

const HISTORY_MS = 10_000;
const VIEWABILITY = { itemVisiblePercentThreshold: 10 };

type Row = { type: 'post'; index: number } | { type: 'suggestions'; key: string };

export function PostList({
  feed,
  header,
  empty,
  autoScroll = null,
  remember = false,
  seeThrough = false,
}: {
  feed: ReturnType<typeof usePosts>;
  header?: ReactElement;
  empty?: ReactElement;
  /** Auto Scroller: seconds per post, or null when it's off. */
  autoScroll?: number | null;
  /** Adds posts seen here to the viewer's Last viewed list. */
  remember?: boolean;
  /** Lets the screen's own background show behind the posts. */
  seeThrough?: boolean;
}) {
  const t = useTheme();
  const bottom = useTabBarSpace();
  const list = useRef<FlatList<Row>>(null);
  const firstVisible = useRef(0);
  const focused = useIsFocused();
  const seen = useRef<number[]>([]);
  const posts = useRef(feed.posts);
  useEffect(() => {
    posts.current = feed.posts;
  }, [feed.posts]);
  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: ViewToken<Row>[] }) => {
    if (viewableItems.length) firstVisible.current = Math.min(...viewableItems.map((v) => v.index ?? 0));
    // The post at the top of the screen is the one being looked at.
    const top = viewableItems[0]?.item;
    const id = top?.type === 'post' ? posts.current[top.index]?.id : undefined;
    if (id !== undefined) seen.current = [...seen.current.filter((x) => x !== id), id].slice(-50);
  }, []);

  // Sent in batches, to go easy on the battery and mobile data.
  useEffect(() => {
    if (!remember) return;
    const send = () => {
      const ids = seen.current;
      seen.current = [];
      if (ids.length) post('/posts/history', { ids }).catch(() => {});
    };
    const timer = setInterval(send, HISTORY_MS);
    return () => {
      clearInterval(timer);
      send();
    };
  }, [remember]);
  const rows: Row[] = [];
  feed.posts.forEach((_, index) => {
    rows.push({ type: 'post', index });
    if ((index + 1) % SUGGESTION_INTERVAL === 0) rows.push({ type: 'suggestions', key: `s${index}` });
  });

  const count = rows.length;
  useEffect(() => {
    if (!autoScroll || !focused || !count) return;
    const go = (index: number) => {
      if (index < count) list.current?.scrollToIndex({ index, animated: true });
    };
    go(firstVisible.current);
    // Counts from the post on screen, so scrolling by hand in between works too.
    const timer = setInterval(() => go(firstVisible.current + 1), autoScroll * 1000);
    return () => clearInterval(timer);
  }, [autoScroll, focused, count]);

  return (
    <FlatList
      ref={list}
      onViewableItemsChanged={onViewableItemsChanged}
      viewabilityConfig={VIEWABILITY}
      onScrollToIndexFailed={({ averageItemLength, index }) => list.current?.scrollToOffset({ offset: averageItemLength * index, animated: true })}
      data={rows}
      keyExtractor={(r) => (r.type === 'post' ? `p${feed.posts[r.index].id}` : r.key)}
      renderItem={({ item }) => (
        <Column>
          {item.type === 'post' ? (
            <PostCard post={feed.posts[item.index]} onChange={feed.update} onDelete={feed.remove} />
          ) : (
            <Suggestions />
          )}
        </Column>
      )}
      ListHeaderComponent={
        <Column>
          {header}
          {feed.error && (
            <View style={{ padding: Spacing.three }}>
              <ErrorBanner message={feed.error} />
            </View>
          )}
        </Column>
      }
      ListEmptyComponent={feed.loading ? <Loading /> : <Column>{empty}</Column>}
      onEndReached={feed.loadMore}
      onEndReachedThreshold={0.5}
      refreshControl={<RefreshControl refreshing={feed.refreshing} onRefresh={feed.refresh} tintColor={t.primary} />}
      contentContainerStyle={{ paddingBottom: bottom }}
      style={{ backgroundColor: seeThrough ? 'transparent' : t.background }}
    />
  );
}

export function Suggestions({ title = 'People you may know' }: { title?: string }) {
  const t = useTheme();
  const [users, setUsers] = useState<Author[]>([]);
  const [followed, setFollowed] = useState<Map<string, 'Following' | 'Requested'>>(new Map());

  useEffect(() => {
    get<{ users: Author[] }>('/users/suggestions').then((r) => setUsers(r.users)).catch(() => {});
  }, []);

  if (users.length === 0) return null;

  return (
    <View style={[styles.wrap, { backgroundColor: t.surface }]}>
      <AppText variant="label" style={{ paddingHorizontal: Spacing.three }}>
        {title}
      </AppText>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {users.map((u) => {
          const state = followed.get(u.snapname);
          return (
            <View key={u.snapname} style={[styles.card, { backgroundColor: t.background, borderColor: t.border }]}>
              <Link href={{ pathname: '/user/[snapname]', params: { snapname: u.snapname } }} asChild>
                <Pressable style={{ alignItems: 'center', gap: Spacing.one }}>
                  <Avatar user={u} size={56} showStatus />
                  <AppText variant="label" numberOfLines={1}>
                    {displayName(u)}
                  </AppText>
                  <AppText variant="caption" numberOfLines={1}>
                    {u.nativeName ?? `@${u.snapname}`}
                  </AppText>
                </Pressable>
              </Link>
              <Button
                small
                title={state ?? 'Follow'}
                variant={state ? 'secondary' : 'primary'}
                onPress={async () => {
                  const { user } = await post<{ user: Profile }>(`/users/${u.snapname}/follow`);
                  setFollowed((m) => new Map(m).set(u.snapname, user.isFollowing ? 'Following' : 'Requested'));
                }}
                disabled={!!state}
                style={{ alignSelf: 'stretch' }}
              />
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginHorizontal: Spacing.two, marginBottom: Spacing.two, borderRadius: Radius.xl, paddingVertical: Spacing.three, gap: Spacing.two },
  scroll: { gap: Spacing.two, paddingHorizontal: Spacing.three },
  card: { width: 150, padding: Spacing.three, borderRadius: Radius.lg, borderWidth: StyleSheet.hairlineWidth, gap: Spacing.two, alignItems: 'center' },
});
