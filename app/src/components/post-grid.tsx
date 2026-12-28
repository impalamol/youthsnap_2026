import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useRef, useState, type ReactElement } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Rise, useGrow, useSettled } from '@/components/motion';
import { Sheet } from '@/components/sheet';
import { AppText, Column, ErrorBanner, Loading } from '@/components/ui';
import { MaxContentWidth, Spacing, useTheme } from '@/constants/theme';
import { api, photoUri } from '@/lib/api';
import { compact } from '@/lib/format';
import { tick } from '@/lib/touch';
import type { Post } from '@/lib/types';
import { announcePost, type usePosts } from '@/lib/use-posts';

const COLUMNS = 3;

/** Three-column photo and video grid, used on profiles and Explore. */
export function PostGrid({
  feed,
  header,
  empty,
  manage,
}: {
  feed: ReturnType<typeof usePosts>;
  header?: ReactElement;
  empty?: ReactElement;
  /** Your own posts: touch and hold one to pin, edit or archive it. */
  manage?: boolean;
}) {
  const t = useTheme();
  const settled = useSettled(feed.posts.length > 0);
  const [held, setHeld] = useState<Post | null>(null);

  const change = async (post: Post, on: boolean, what: 'pin' | 'archive') => {
    try {
      const res = await api<{ post: Post }>(on ? 'PUT' : 'DELETE', `/posts/${post.id}/${what}`);
      if (what === 'pin') {
        announcePost({ type: 'changed', post: res.post });
        announcePost({ type: 'order' });
      } else if (on) announcePost({ type: 'gone', id: post.id });
      else {
        feed.remove(post.id);
        announcePost({ type: 'new' });
      }
    } catch (e) {
      Alert.alert('Couldn’t do that', e instanceof Error ? e.message : 'Please try again.');
    }
  };

  return (
    <>
    <FlatList
      windowSize={7}
      data={feed.posts}
      numColumns={COLUMNS}
      keyExtractor={(p) => String(p.id)}
      renderItem={({ item, index }) => <Tile post={item} onHold={manage ? () => { tick(); setHeld(item); } : undefined} place={settled || index >= 12 ? null : index} />}
      columnWrapperStyle={styles.row}
      ListHeaderComponent={
        <Column>
          {header}
          {manage && feed.posts.length > 0 && feed.posts.every((p) => !p.pinned && !p.archived) && (
            <AppText variant="caption" style={styles.hint}>Touch and hold a post to pin it to the top</AppText>
          )}
          {feed.error && (
            <View style={{ padding: Spacing.three }}>
              <ErrorBanner message={feed.error} />
            </View>
          )}
        </Column>
      }
      ListEmptyComponent={feed.loading ? <Loading /> : feed.error ? null : <Column>{empty}</Column>}
      onEndReached={feed.loadMore}
      onEndReachedThreshold={0.5}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={feed.refreshing} onRefresh={feed.refresh} tintColor={t.primary} colors={[t.primary]} />}
      contentContainerStyle={{ paddingBottom: Spacing.six }}
      style={{ backgroundColor: t.background }}
    />
    <Sheet
      visible={!!held}
      onClose={() => setHeld(null)}
      actions={
        held
          ? [
              ...(held.archived ? [] : [{ label: held.pinned ? 'Unpin from profile' : 'Pin to profile', icon: 'push-pin' as const, onPress: () => change(held, !held.pinned, 'pin') }]),
              { label: 'Edit', icon: 'pencil-simple', onPress: () => router.push({ pathname: '/edit-post/[id]', params: { id: held.id } }) },
              { label: held.archived ? 'Show on profile again' : 'Archive', icon: 'archive', onPress: () => change(held, !held.archived, 'archive') },
            ]
          : []
      }
    />
    </>
  );
}

/** `place` is where it is on the first screen, for its turn to appear, or null. */
function Tile({ post, place, onHold }: { post: Post; place: number | null; onHold?: () => void }) {
  const t = useTheme();
  const grow = useGrow();
  const tile = useRef<View>(null);
  const isVideo = post.kind === 'video';
  const color = isVideo ? '#17191C' : t.surface;
  const open = () =>
    grow(tile.current, { from: color, to: t.background, corner: 0, image: isVideo ? undefined : photoUri(post.mediaUrl, 'tile') }, () =>
      router.push({ pathname: '/post/[id]', params: { id: post.id, grown: '1' } }),
    );
  return (
    <Rise i={place === null ? 0 : Math.floor(place / COLUMNS) + (place % COLUMNS) / 2} still={place === null} style={styles.tile}>
      <Pressable
        ref={tile}
        onPress={open}
        onLongPress={onHold}
        delayLongPress={350}
        accessibilityActions={onHold ? [{ name: 'longpress', label: 'Pin, edit or archive' }] : undefined}
        onAccessibilityAction={onHold}
        accessibilityRole="link"
        accessibilityLabel={`${isVideo ? 'Video' : 'Photo'} by ${post.author.snapname}${post.title ? `: ${post.title}` : ''}`}
        style={({ pressed }) => [{ flex: 1, backgroundColor: color, opacity: pressed ? 0.8 : 1 }]}>
        {isVideo ? (
          <>
            <AppText variant="caption" numberOfLines={3} style={styles.caption}>
              {post.body}
            </AppText>
            <View style={styles.views}>
              <Icon name="play-fill" size={14} color="#fff" />
              {post.views !== null && (
                <AppText variant="caption" style={{ color: '#fff', fontWeight: '700' }}>
                  {compact(post.views)}
                </AppText>
              )}
            </View>
          </>
        ) : (
          <Image source={{ uri: photoUri(post.mediaUrl, 'tile') }} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={String(post.id)} transition={150} />
        )}
        {post.pinned && <Icon name="push-pin-fill" size={16} color="#fff" style={[styles.badge, { left: 7 }]} accessibilityLabel="Pinned" />}
        {(isVideo || post.photos.length > 1) && (
          <Icon name={isVideo ? 'film-slate-fill' : 'copy-fill'} size={16} color="#fff" style={[styles.badge, { right: 7 }]} />
        )}
      </Pressable>
    </Rise>
  );
}

const styles = StyleSheet.create({
  hint: { textAlign: 'center', paddingVertical: 8 },
  row: { gap: 2, marginBottom: 2, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  // maxWidth keeps a last row of one or two tiles the same size as the rest.
  tile: { flex: 1, maxWidth: '33.1%', aspectRatio: 4 / 5, overflow: 'hidden' },
  caption: { color: 'rgba(255,255,255,0.8)', padding: Spacing.two, paddingTop: Spacing.five },
  views: { position: 'absolute', left: 6, bottom: 6, flexDirection: 'row', alignItems: 'center', gap: 3 },
  badge: { position: 'absolute', top: 7, padding: 4, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.4)' },
});
