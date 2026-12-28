import { Image } from 'expo-image';
import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { useTabBarSpace } from '@/components/tab-bar';
import { AppText, Column, ErrorBanner, Loading } from '@/components/ui';
import { MaxContentWidth, Spacing, useTheme } from '@/constants/theme';
import { mediaUri } from '@/lib/api';
import { compact } from '@/lib/format';
import type { Post } from '@/lib/types';
import type { usePosts } from '@/lib/use-posts';

const COLUMNS = 3;

/** Three-column photo and video grid, used on profiles and Explore. */
export function PostGrid({ feed, header, empty }: { feed: ReturnType<typeof usePosts>; header?: ReactElement; empty?: ReactElement }) {
  const t = useTheme();
  const bottom = useTabBarSpace();
  return (
    <FlatList
      data={feed.posts}
      numColumns={COLUMNS}
      keyExtractor={(p) => String(p.id)}
      renderItem={({ item }) => <Tile post={item} />}
      columnWrapperStyle={styles.row}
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
      ListEmptyComponent={feed.loading ? <Loading /> : feed.error ? null : <Column>{empty}</Column>}
      onEndReached={feed.loadMore}
      onEndReachedThreshold={0.5}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={feed.refreshing} onRefresh={feed.refresh} tintColor={t.primary} colors={[t.primary]} />}
      contentContainerStyle={{ paddingBottom: bottom }}
      style={{ backgroundColor: t.background }}
    />
  );
}

function Tile({ post }: { post: Post }) {
  const t = useTheme();
  const isVideo = post.kind === 'video';
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/post/[id]', params: { id: post.id } })}
      accessibilityRole="link"
      accessibilityLabel={`${isVideo ? 'Video' : 'Photo'} by ${post.author.snapname}${post.title ? `: ${post.title}` : ''}`}
      style={({ pressed }) => [styles.tile, { backgroundColor: isVideo ? '#17191C' : t.surface, opacity: pressed ? 0.8 : 1 }]}>
      {isVideo ? (
        <>
          <AppText variant="caption" numberOfLines={3} style={styles.caption}>
            {post.body}
          </AppText>
          <View style={styles.views}>
            <Icon name="play-fill" size={13} color="#fff" />
            {post.views !== null && (
              <AppText variant="caption" style={{ color: '#fff', fontWeight: '700' }}>
                {compact(post.views)}
              </AppText>
            )}
          </View>
        </>
      ) : (
        <Image source={{ uri: mediaUri(post.mediaUrl) }} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={String(post.id)} transition={150} />
      )}
      {post.pinned && <Icon name="push-pin-fill" size={16} color="#fff" style={[styles.badge, { left: 7 }]} accessibilityLabel="Pinned" />}
      {(isVideo || post.photos.length > 1) && (
        <Icon name={isVideo ? 'film-slate-fill' : 'copy-fill'} size={16} color="#fff" style={[styles.badge, { right: 7 }]} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { gap: 2, marginBottom: 2, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  // maxWidth keeps a last row of one or two tiles the same size as the rest.
  tile: { flex: 1, maxWidth: '33.1%', aspectRatio: 4 / 5, overflow: 'hidden' },
  caption: { color: 'rgba(255,255,255,0.8)', padding: Spacing.two, paddingTop: Spacing.five },
  views: { position: 'absolute', left: 6, bottom: 6, flexDirection: 'row', alignItems: 'center', gap: 3 },
  badge: { position: 'absolute', top: 7, padding: 4, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.4)' },
});
