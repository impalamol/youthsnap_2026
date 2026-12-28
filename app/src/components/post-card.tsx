import { useVideoPlayer, VideoView } from 'expo-video';
import { Link, router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { PhotoCarousel } from '@/components/photo-carousel';
import { Sheet } from '@/components/sheet';
import { AwardBadge } from '@/components/award-badge';
import { AppText, Avatar } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { api, mediaUri } from '@/lib/api';
import { activity, compact, displayName, timeAgo, tokenize } from '@/lib/format';
import type { Author, Post, PostTag } from '@/lib/types';
import { VIDEO_FILL } from '@/lib/video';

/** Text with tappable #hashtags and @mentions. */
export function RichText({ text, numberOfLines, style, linkColor }: { text: string; numberOfLines?: number; style?: StyleProp<TextStyle>; linkColor?: string }) {
  const t = useTheme();
  return (
    <AppText numberOfLines={numberOfLines} style={style}>
      {tokenize(text).map((part, i) =>
        part.type === 'text' ? (
          part.value
        ) : (
          <Text
            key={i}
            style={{ color: linkColor ?? t.primary, fontWeight: '600' }}
            onPress={() =>
              router.push(
                part.type === 'tag'
                  ? { pathname: '/hashtag/[tag]', params: { tag: part.value } }
                  : { pathname: '/user/[snapname]', params: { snapname: part.value } },
              )
            }>
            {part.type === 'tag' ? '#' : '@'}
            {part.value}
          </Text>
        ),
      )}
    </AppText>
  );
}

export function AuthorLine({ author, createdAt, note, right }: { author: Author; createdAt?: string; note?: string; right?: React.ReactNode }) {
  const status = activity(author.activityStatus);
  return (
    <View style={styles.header}>
      <Link href={{ pathname: '/user/[snapname]', params: { snapname: author.snapname } }} asChild>
        <Pressable style={styles.headerLink} accessibilityRole="link">
          <Avatar user={author} size={42} showStatus />
          <View style={{ flex: 1 }}>
            <AppText variant="label" numberOfLines={1}>
              {displayName(author)}
              {author.nativeName ? <AppText variant="small" color="textSecondary">{`  ${author.nativeName}`}</AppText> : null}
            </AppText>
            <AppText variant="caption" numberOfLines={1}>
              @{author.snapname}
              {createdAt ? ` · ${timeAgo(createdAt)}` : ''}
              {note ? ` · ${note}` : ''}
              {author.activityStatus !== 'available' ? ` · ${status.emoji} ${status.label}` : ''}
            </AppText>
          </View>
        </Pressable>
      </Link>
      {right}
    </View>
  );
}

export function PostCard({
  post,
  onChange,
  onDelete,
  detail,
}: {
  post: Post;
  onChange: (post: Post) => void;
  onDelete?: (id: number) => void;
  detail?: boolean;
}) {
  const t = useTheme();
  const [menu, setMenu] = useState(false);
  const [reported, setReported] = useState(false);

  const react = async (value: -1 | 0 | 1) => {
    const next = post.myReaction === value ? 0 : value;
    // Optimistic update so the heart responds instantly on slow networks.
    const likes = post.likes + (next === 1 ? 1 : 0) - (post.myReaction === 1 ? 1 : 0);
    const dislikes = post.dislikes === null ? null : post.dislikes + (next === -1 ? 1 : 0) - (post.myReaction === -1 ? 1 : 0);
    onChange({ ...post, myReaction: next, likes, dislikes });
    try {
      const res = await api<{ post: Post }>('POST', `/posts/${post.id}/react`, { value: next });
      onChange(res.post);
    } catch {
      onChange(post);
    }
  };

  const toggleSave = async () => {
    const res = await api<{ post: Post }>(post.savedIn ? 'DELETE' : 'PUT', `/posts/${post.id}/save`, post.savedIn ? undefined : {});
    onChange(res.post);
  };

  const change = async (method: 'PUT' | 'DELETE', what: 'pin' | 'archive') => {
    try {
      const res = await api<{ post: Post }>(method, `/posts/${post.id}/${what}`);
      // An archived post leaves every list; on its own page it stays, so it can be brought back.
      if (what === 'archive' && !detail) onDelete?.(post.id);
      else onChange(res.post);
    } catch (e) {
      Alert.alert('Couldn’t do that', e instanceof Error ? e.message : 'Please try again.');
    }
  };

  const removeMyTag = async () => {
    try {
      onChange((await api<{ post: Post }>('DELETE', `/posts/${post.id}/tags/me`)).post);
    } catch (e) {
      Alert.alert('Couldn’t do that', e instanceof Error ? e.message : 'Please try again.');
    }
  };

  const share = () => router.push({ pathname: '/share/[id]', params: { id: post.id } });

  const open = () => !detail && router.push({ pathname: '/post/[id]', params: { id: post.id } });

  return (
    <View style={[styles.card, { backgroundColor: t.surface }]}>
      <AuthorLine
        author={post.author}
        createdAt={post.createdAt}
        note={post.archived ? 'Archived' : post.edited ? 'Edited' : undefined}
        right={
          <Pressable onPress={() => setMenu(true)} hitSlop={12} accessibilityLabel="Post options">
            <Icon name="dots-three" weight="bold" size={22} color={t.textSecondary} />
          </Pressable>
        }
      />

      {post.awards.length > 0 && (
        <View style={styles.awards}>
          {post.awards.map((kind) => (
            <AwardBadge key={kind} kind={kind} />
          ))}
        </View>
      )}

      <Pressable onPress={open} disabled={detail} style={{ gap: Spacing.two }}>
        {post.kind === 'dare' && (
          <View style={[styles.dareTag, { backgroundColor: t.accent }]}>
            <Text style={styles.dareText}>🔥 DARE</Text>
          </View>
        )}
        {post.challenge && (
          <Pressable
            onPress={() => router.push({ pathname: '/challenge/[id]', params: { id: post.challenge!.id } })}
            accessibilityRole="link"
            hitSlop={6}>
            <AppText variant="small" color="primary" style={{ fontWeight: '700' }}>
              🏆 {post.challenge.title}
            </AppText>
          </Pressable>
        )}
        {post.title ? <AppText variant="heading">{post.title}</AppText> : null}
        {post.body ? <RichText text={post.body} numberOfLines={detail ? undefined : 6} /> : null}
        {post.tags.length > 0 && <TagLine tags={post.tags} />}
        {post.photos.length > 0 && (
          <View>
            <PhotoCarousel photos={post.photos} label={post.title ?? 'Photo'} onDoubleTap={() => post.myReaction !== 1 && react(1)} />
          </View>
        )}
        {post.kind === 'video' && post.mediaUrl && <FeedVideo uri={mediaUri(post.mediaUrl)!} />}
        {post.kind === 'link' && post.linkUrl && (
          <Pressable
            onPress={() => Linking.openURL(post.linkUrl!)}
            style={[styles.link, { backgroundColor: t.background, borderColor: t.border }]}>
            <Icon name="link" size={18} color={t.primary} />
            {post.linkPreview ? (
              <View style={{ flex: 1, gap: 2 }}>
                {/* The real website is always shown, because a page can put anything in its title. */}
                <AppText variant="caption" numberOfLines={1}>
                  {new URL(post.linkUrl).hostname}
                </AppText>
                <AppText variant="label" numberOfLines={2}>
                  {post.linkPreview.title}
                </AppText>
                {post.linkPreview.description ? (
                  <AppText variant="small" color="textSecondary" numberOfLines={2}>
                    {post.linkPreview.description}
                  </AppText>
                ) : null}
              </View>
            ) : (
              <AppText variant="small" numberOfLines={1} style={{ flex: 1 }}>
                {post.linkUrl}
              </AppText>
            )}
          </Pressable>
        )}
      </Pressable>

      {(post.likedByFollowing.length > 0 || post.views !== null) && (
        <View style={styles.meta}>
          <AppText variant="caption" numberOfLines={1} style={{ flex: 1 }}>
            {post.likedByFollowing.length > 0 && (
              <>
                Liked by <AppText variant="caption" color="text" style={{ fontWeight: '700' }}>@{post.likedByFollowing[0]}</AppText>
                {post.likes > 1 ? ` and ${compact(post.likes - 1)} others` : ''}
              </>
            )}
          </AppText>
          {post.views !== null && (
            <View style={styles.views} accessible accessibilityLabel={`${post.views} views`}>
              <Icon name="eye" size={16} color={t.textSecondary} />
              <AppText variant="caption">{compact(post.views)}</AppText>
            </View>
          )}
        </View>
      )}

      <View style={styles.bar}>
        <View style={[styles.pill, { backgroundColor: t.surfaceStrong }]}>
          <BarButton
            icon={post.myReaction === 1 ? 'heart-fill' : 'heart'}
            color={post.myReaction === 1 ? t.primary : t.text}
            label={compact(post.likes)}
            onPress={() => react(1)}
            accessibilityLabel={post.myReaction === 1 ? 'Unlike' : 'Like'}
          />
          {post.dislikes !== null && (
            <BarButton
              icon={post.myReaction === -1 ? 'thumbs-down-fill' : 'thumbs-down'}
              color={t.text}
              label={compact(post.dislikes)}
              onPress={() => react(-1)}
              accessibilityLabel="Dislike"
            />
          )}
          {post.controls.comments && (
            <BarButton icon="chat-circle" color={t.text} label={compact(post.commentCount)} onPress={open} accessibilityLabel="Comments" />
          )}
        </View>
        {post.controls.comments && !detail ? (
          <Pressable onPress={open} style={[styles.pill, styles.comment, { backgroundColor: t.surfaceStrong }]} accessibilityRole="button" accessibilityLabel="Write a comment">
            <AppText variant="small" color="textSecondary" numberOfLines={1}>
              Comment…
            </AppText>
          </Pressable>
        ) : (
          <View style={{ flex: 1 }} />
        )}
        {post.controls.share && (
          <View style={[styles.pill, { backgroundColor: t.surfaceStrong }]}>
            <BarButton icon="paper-plane-tilt" color={t.text} label={post.shareCount ? compact(post.shareCount) : undefined} onPress={share} accessibilityLabel="Share" />
          </View>
        )}
        <View style={[styles.pill, { backgroundColor: t.surfaceStrong }]}>
          <BarButton
            icon={post.savedIn ? 'bookmark-fill' : 'bookmark'}
            color={post.savedIn ? t.primary : t.text}
            onPress={toggleSave}
            accessibilityLabel={post.savedIn ? 'Remove from saved' : 'Save'}
          />
        </View>
      </View>

      <Sheet
        visible={menu}
        onClose={() => setMenu(false)}
        actions={[
          { label: post.savedIn ? `Saved in “${post.savedIn}” — remove` : 'Save for later', icon: 'bookmark', onPress: toggleSave },
          { label: `View @${post.author.snapname}`, icon: 'user', onPress: () => router.push({ pathname: '/user/[snapname]', params: { snapname: post.author.snapname } }) },
          ...(post.tags.some((x) => x.isMe) ? [{ label: 'Remove my tag', icon: 'tag' as const, onPress: removeMyTag }] : []),
          ...(post.isAuthor
            ? [
                { label: 'Edit', icon: 'pencil-simple' as const, onPress: () => router.push({ pathname: '/edit-post/[id]', params: { id: post.id } }) },
                ...(post.archived
                  ? []
                  : [{ label: post.pinned ? 'Unpin from profile' : 'Pin to profile', icon: 'push-pin' as const, onPress: () => change(post.pinned ? 'DELETE' : 'PUT', 'pin') }]),
                { label: post.archived ? 'Show on profile again' : 'Archive', icon: 'archive' as const, onPress: () => change(post.archived ? 'DELETE' : 'PUT', 'archive') },
                { label: 'Delete post', icon: 'trash' as const, destructive: true, onPress: async () => {
                await api('DELETE', `/posts/${post.id}`);
                onDelete?.(post.id);
              } }]
            : [{ label: reported ? 'Reported — thanks' : 'Report post', icon: 'flag' as const, destructive: true, onPress: async () => {
                await api('POST', '/reports', { targetType: 'post', targetId: post.id, reason: 'Reported from post menu' });
                setReported(true);
              } }]),
        ]}
      />
    </View>
  );
}

/** "With ★ @someone": the people tagged in a post. */
export function TagLine({ tags }: { tags: PostTag[] }) {
  const t = useTheme();
  return (
    <AppText variant="small" color="textSecondary">
      With{' '}
      {tags.map(({ user, isPrivate }, i) => (
        <Text key={user.snapname}>
          {i > 0 ? ', ' : ''}
          <Text
            style={{ color: t.primary, fontWeight: '600' }}
            onPress={() => router.push({ pathname: '/user/[snapname]', params: { snapname: user.snapname } })}
            accessibilityRole="link">
            ★ @{user.snapname}
          </Text>
          {isPrivate ? ' 🔒' : ''}
        </Text>
      ))}
    </AppText>
  );
}

/** Reel inside the feed: tap to play with controls (no autoplay, to save mobile data). */
export function FeedVideo({ uri }: { uri: string }) {
  const t = useTheme();
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
  });
  return (
    <View style={[styles.video, { backgroundColor: t.surface }]}>
      <VideoView player={player} style={VIDEO_FILL} contentFit="cover" nativeControls surfaceType="textureView" />
    </View>
  );
}

function BarButton({
  icon,
  color,
  label,
  onPress,
  accessibilityLabel,
}: {
  icon: IconName;
  color: string;
  label?: string;
  onPress: () => void;
  accessibilityLabel: string;
}) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={styles.barButton} accessibilityRole="button" accessibilityLabel={accessibilityLabel}>
      <Icon name={icon} size={21} color={color} />
      {label !== undefined && <AppText variant="small" color="textSecondary">{label}</AppText>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: Spacing.two, marginBottom: Spacing.two, padding: Spacing.three, borderRadius: Radius.xl, gap: Spacing.two, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  headerLink: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  video: { width: '100%', aspectRatio: 9 / 16, maxHeight: 520, borderRadius: Radius.lg, overflow: 'hidden' },
  link: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, padding: Spacing.three, borderRadius: Radius.md, borderWidth: 1 },
  awards: { alignItems: 'flex-end', gap: Spacing.one },
  dareTag: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 3, borderRadius: Radius.pill },
  dareText: { color: '#fff', fontWeight: '800', fontSize: 11, letterSpacing: 1 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  bar: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingTop: Spacing.one },
  pill: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, height: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: 11, borderRadius: 22 },
  comment: { flex: 1, justifyContent: 'flex-start', paddingHorizontal: Spacing.three },
  barButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  views: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
