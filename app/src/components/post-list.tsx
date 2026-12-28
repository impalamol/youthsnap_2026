import { router, useScrollToTop } from 'expo-router';
import { useIsFocused } from 'expo-router/react-navigation';
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View, type ViewToken } from 'react-native';

import { Rise, useGrow, useSettled } from '@/components/motion';
import { PersonName, SnapStarMark } from '@/components/person-name';
import { PostCard } from '@/components/post-card';
import { AppText, Avatar, Button, Column, ErrorBanner, Loading } from '@/components/ui';
import { FeedCard, Spacing, useTheme } from '@/constants/theme';
import { get, post } from '@/lib/api';
import { useHearts } from '@/lib/hearts';
import type { Author, Profile } from '@/lib/types';
import type { usePosts } from '@/lib/use-posts';

/** Spec: user & page suggestions appear after every 15 posts. The SnapLine has them early as well (owner), after the 3rd post. */
const SUGGESTION_INTERVAL = 15;
const FIRST_SUGGESTION = 3;

const HISTORY_MS = 10_000;
const VIEWABILITY = { itemVisiblePercentThreshold: 10 };

type Row = { type: 'post'; index: number } | { type: 'suggestions'; key: string };

export function PostList({
  feed,
  header,
  empty,
  autoScroll = null,
  remember = false,
  suggestEarly = false,
}: {
  feed: ReturnType<typeof usePosts>;
  header?: ReactElement;
  empty?: ReactElement;
  /** Auto Scroller: seconds per post, or null when it's off. */
  autoScroll?: number | null;
  /** Adds posts seen here to the viewer's Last viewed list. */
  remember?: boolean;
  /** People to follow after the 3rd post, or at the end of a shorter list. */
  suggestEarly?: boolean;
}) {
  const t = useTheme();
  const list = useRef<FlatList<Row>>(null);
  useScrollToTop(list); // tapping the open tab again
  const firstVisible = useRef(0);
  const focused = useIsFocused();
  const seen = useRef<number[]>([]);
  const posts = useRef(feed.posts);
  useEffect(() => {
    posts.current = feed.posts;
  }, [feed.posts]);
  // The list never accepts another function here, so it is made once and kept (also while the app is being edited).
  const [onViewableItemsChanged] = useState(() => ({ viewableItems }: { viewableItems: ViewToken<Row>[] }) => {
    if (viewableItems.length) firstVisible.current = Math.min(...viewableItems.map((v) => v.index ?? 0));
    // The post at the top of the screen is the one being looked at.
    const top = viewableItems[0]?.item;
    const id = top?.type === 'post' ? posts.current[top.index]?.id : undefined;
    if (id !== undefined) seen.current = [...seen.current.filter((x) => x !== id), id].slice(-50);
  });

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
  const early = suggestEarly ? Math.min(FIRST_SUGGESTION, feed.posts.length) : 0;
  feed.posts.forEach((_, index) => {
    rows.push({ type: 'post', index });
    if (index + 1 === early) rows.push({ type: 'suggestions', key: 'early' });
    else if ((index + 1) % SUGGESTION_INTERVAL === 0) rows.push({ type: 'suggestions', key: `s${index}` });
  });

  const count = rows.length;
  const settled = useSettled(count > 0);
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
      // Two screens before and after: every video further away gives its player back, which a cheap phone needs.
      windowSize={5}
      initialNumToRender={3}
      maxToRenderPerBatch={3}
      onViewableItemsChanged={onViewableItemsChanged}
      viewabilityConfig={VIEWABILITY}
      onScrollToIndexFailed={({ averageItemLength, index }) => list.current?.scrollToOffset({ offset: averageItemLength * index, animated: true })}
      data={rows}
      keyExtractor={(r) => (r.type === 'post' ? `p${feed.posts[r.index].id}` : r.key)}
      renderItem={({ item, index }) => (
        <Rise i={index} still={settled || index > 3}>
          <Column>
            {item.type === 'post' ? (
              <PostCard post={feed.posts[item.index]} onChange={feed.update} onDelete={feed.remove} />
            ) : (
              <Suggestions />
            )}
          </Column>
        </Rise>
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
      contentContainerStyle={{ paddingBottom: Spacing.six }}
      style={{ backgroundColor: t.background }}
    />
  );
}

export function Suggestions({ title = 'People you may know' }: { title?: string }) {
  const { reload } = useHearts();
  const t = useTheme();
  const [users, setUsers] = useState<Author[]>([]);
  const [followed, setFollowed] = useState<Map<string, 'Following' | 'Requested'>>(new Map());

  useEffect(() => {
    get<{ users: Author[] }>('/users/suggestions').then((r) => setUsers(r.users)).catch(() => {});
  }, []);

  if (users.length === 0) return null;

  return (
    <View style={[styles.wrap, { backgroundColor: t.surface }]}>
      <View style={[styles.strip, { backgroundColor: t.surfaceSoft }]}>
        <AppText variant="label" style={{ flex: 1 }}>{title}</AppText>
        <Pressable onPress={() => router.push('/snapstars')} hitSlop={12} accessibilityRole="link" style={styles.more}>
          <SnapStarMark />
          <AppText variant="caption" color="primary" style={{ fontWeight: '600' }}>SnapStars</AppText>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {users.map((u) => {
          const state = followed.get(u.snapname);
          return (
            <SuggestionCard key={u.snapname} user={u}>
              <Button
                small
                title={state ?? 'Follow'}
                variant={state ? 'secondary' : 'primary'}
                onPress={async () => {
                  const { user } = await post<{ user: Profile }>(`/users/${u.snapname}/follow`);
                  setFollowed((m) => new Map(m).set(u.snapname, user.isFollowing ? 'Following' : 'Requested'));
                  reload();
                }}
                disabled={!!state}
                style={{ alignSelf: 'stretch' }}
              />
            </SuggestionCard>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** Somebody to follow. The card grows into their profile. */
function SuggestionCard({ user, children }: { user: Author; children: ReactNode }) {
  const t = useTheme();
  const grow = useGrow();
  const card = useRef<View>(null);
  const open = () =>
    grow(card.current, { from: t.surfaceSoft, to: t.background, corner: FeedCard.corner }, () =>
      router.push({ pathname: '/user/[snapname]', params: { snapname: user.snapname, grown: '1' } }),
    );
  return (
    <View ref={card} collapsable={false} style={[styles.card, { backgroundColor: t.surfaceSoft }]}>
      <Pressable onPress={open} accessibilityRole="link" style={{ alignItems: 'center', gap: Spacing.one }}>
        <Avatar user={user} size={56} showStatus />
        <PersonName user={user} gap={t.surfaceSoft} />
        <AppText variant="caption" numberOfLines={1}>
          {user.isStar ? 'SnapStar' : `@${user.snapname}`}
        </AppText>
      </Pressable>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  // The same shape as a post.
  wrap: { marginHorizontal: FeedCard.margin, marginBottom: 10, padding: FeedCard.edge, borderRadius: FeedCard.corner + FeedCard.edge, gap: FeedCard.edge + 1, overflow: 'hidden' },
  more: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  strip: { flexDirection: 'row', alignItems: 'center', borderRadius: FeedCard.corner, paddingHorizontal: 14, paddingVertical: 12 },
  scroll: { gap: FeedCard.edge + 1 },
  card: { width: 150, padding: Spacing.three, borderRadius: FeedCard.corner, gap: Spacing.two, alignItems: 'center' },
});
