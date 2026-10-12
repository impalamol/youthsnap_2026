import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { Link, router } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, Share, StyleSheet, Text, View } from 'react-native';

import { Sheet } from '@/components/sheet';
import { AppText, Avatar } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { api, mediaUri } from '@/lib/api';
import { activity, compact, displayName, timeAgo, tokenize } from '@/lib/format';
import type { Author, Post } from '@/lib/types';

/** Text with tappable #hashtags and @mentions. */
export function RichText({ text, numberOfLines }: { text: string; numberOfLines?: number }) {
  const t = useTheme();
  return (
    <AppText numberOfLines={numberOfLines}>
      {tokenize(text).map((part, i) =>
        part.type === 'text' ? (
          part.value
        ) : (
          <Text
            key={i}
            style={{ color: t.primary, fontWeight: '600' }}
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

export function AuthorLine({ author, createdAt, right }: { author: Author; createdAt?: string; right?: React.ReactNode }) {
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

  const share = () =>
    Share.share({ message: `${displayName(post.author)} on YouthSnap: ${post.title ?? post.body}`.slice(0, 280) }).catch(() => {});

  const open = () => !detail && router.push({ pathname: '/post/[id]', params: { id: post.id } });

  return (
    <View style={[styles.card, { borderColor: t.border, backgroundColor: t.background }]}>
      <AuthorLine
        author={post.author}
        createdAt={post.createdAt}
        right={
          <Pressable onPress={() => setMenu(true)} hitSlop={12} accessibilityLabel="Post options">
            <Ionicons name="ellipsis-horizontal" size={20} color={t.textSecondary} />
          </Pressable>
        }
      />

      <Pressable onPress={open} disabled={detail} style={{ gap: Spacing.two }}>
        {post.kind === 'dare' && (
          <View style={[styles.dareTag, { backgroundColor: t.accent }]}>
            <Text style={styles.dareText}>🔥 DARE</Text>
          </View>
        )}
        {post.title ? <AppText variant="heading">{post.title}</AppText> : null}
        {post.body ? <RichText text={post.body} numberOfLines={detail ? undefined : 6} /> : null}
        {post.kind === 'photo' && post.mediaUrl && (
          <Image
            source={{ uri: mediaUri(post.mediaUrl) }}
            style={[styles.media, { backgroundColor: t.surface }]}
            contentFit="cover"
            transition={200}
            accessibilityLabel={post.title ?? 'Photo'}
          />
        )}
        {post.kind === 'link' && post.linkUrl && (
          <Pressable
            onPress={() => Linking.openURL(post.linkUrl!)}
            style={[styles.link, { backgroundColor: t.surface, borderColor: t.border }]}>
            <Ionicons name="link" size={18} color={t.primary} />
            <AppText variant="small" numberOfLines={1} style={{ flex: 1 }}>
              {post.linkUrl}
            </AppText>
          </Pressable>
        )}
      </Pressable>

      {post.likedByFollowing.length > 0 && (
        <AppText variant="caption">
          Liked by <AppText variant="caption" color="text" style={{ fontWeight: '700' }}>@{post.likedByFollowing[0]}</AppText>
          {post.likes > 1 ? ` and ${compact(post.likes - 1)} others` : ''}
        </AppText>
      )}

      <View style={styles.bar}>
        <BarButton
          icon={post.myReaction === 1 ? 'heart' : 'heart-outline'}
          color={post.myReaction === 1 ? t.accent : t.textSecondary}
          label={compact(post.likes)}
          onPress={() => react(1)}
          accessibilityLabel={post.myReaction === 1 ? 'Unlike' : 'Like'}
        />
        {post.dislikes !== null && (
          <BarButton
            icon={post.myReaction === -1 ? 'thumbs-down' : 'thumbs-down-outline'}
            color={post.myReaction === -1 ? t.text : t.textSecondary}
            label={compact(post.dislikes)}
            onPress={() => react(-1)}
            accessibilityLabel="Dislike"
          />
        )}
        {post.controls.comments && (
          <BarButton icon="chatbubble-outline" color={t.textSecondary} label={compact(post.commentCount)} onPress={open} accessibilityLabel="Comments" />
        )}
        {post.controls.share && <BarButton icon="paper-plane-outline" color={t.textSecondary} onPress={share} accessibilityLabel="Share" />}
        <View style={{ flex: 1 }} />
        {post.views !== null && (
          <View style={styles.views}>
            <Ionicons name="eye-outline" size={16} color={t.textSecondary} />
            <AppText variant="caption">{compact(post.views)}</AppText>
          </View>
        )}
        <BarButton
          icon={post.savedIn ? 'bookmark' : 'bookmark-outline'}
          color={post.savedIn ? t.primary : t.textSecondary}
          onPress={toggleSave}
          accessibilityLabel={post.savedIn ? 'Remove from saved' : 'Save'}
        />
      </View>

      <Sheet
        visible={menu}
        onClose={() => setMenu(false)}
        actions={[
          { label: post.savedIn ? `Saved in “${post.savedIn}” — remove` : 'Save for later', icon: 'bookmark-outline', onPress: toggleSave },
          { label: `View @${post.author.snapname}`, icon: 'person-outline', onPress: () => router.push({ pathname: '/user/[snapname]', params: { snapname: post.author.snapname } }) },
          ...(post.isAuthor
            ? [{ label: 'Delete post', icon: 'trash-outline' as const, destructive: true, onPress: async () => {
                await api('DELETE', `/posts/${post.id}`);
                onDelete?.(post.id);
              } }]
            : [{ label: reported ? 'Reported — thanks' : 'Report post', icon: 'flag-outline' as const, destructive: true, onPress: async () => {
                await api('POST', '/reports', { targetType: 'post', targetId: post.id, reason: 'Reported from post menu' });
                setReported(true);
              } }]),
        ]}
      />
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
  icon: React.ComponentProps<typeof Ionicons>['name'];
  color: string;
  label?: string;
  onPress: () => void;
  accessibilityLabel: string;
}) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={styles.barButton} accessibilityRole="button" accessibilityLabel={accessibilityLabel}>
      <Ionicons name={icon} size={21} color={color} />
      {label !== undefined && <AppText variant="small" color="textSecondary">{label}</AppText>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderBottomWidth: StyleSheet.hairlineWidth, padding: Spacing.three, gap: Spacing.two },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  headerLink: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  media: { width: '100%', aspectRatio: 1, borderRadius: Radius.md },
  link: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, padding: Spacing.three, borderRadius: Radius.md, borderWidth: 1 },
  dareTag: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 3, borderRadius: Radius.pill },
  dareText: { color: '#fff', fontWeight: '800', fontSize: 11, letterSpacing: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: Spacing.four, paddingTop: Spacing.one },
  barButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32 },
  views: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
