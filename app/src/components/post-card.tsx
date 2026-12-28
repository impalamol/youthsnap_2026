import { useVideoPlayer, VideoView } from 'expo-video';
import { Link, router } from 'expo-router';
import { useIsFocused } from 'expo-router/react-navigation';
import { useEffect, useRef, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';

import { Text } from '@/components/text';
import { Icon, type IconName } from '@/components/icon';
import { Pop, useCountUp, useGrow } from '@/components/motion';
import { PhotoCarousel } from '@/components/photo-carousel';
import { ReportSheet } from '@/components/report-sheet';
import { Sheet } from '@/components/sheet';
import { InlineAwards, MediaAwards } from '@/components/award-marks';
import { FollowButton, PersonName } from '@/components/person-name';
import { SurveyBox } from '@/components/survey';
import { copy, tick } from '@/lib/touch';
import { SaveSheet } from '@/components/save-sheet';
import { AudioCard } from '@/components/voice-message';
import { TapToPlay } from '@/components/tap-to-play';
import { AppText, Avatar } from '@/components/ui';
import { FeedCard, LogoColors, Radius, Spacing, useTheme } from '@/constants/theme';
import { api, mediaUri } from '@/lib/api';
import { useDataSaver } from '@/lib/data-saver';
import { MOODS, activity, compact, timeAgo, tokenize } from '@/lib/format';
import { topicLabel } from '@/lib/topics';
import type { Author, Gender, Post, PostTag } from '@/lib/types';
import { announcePost } from '@/lib/use-posts';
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

export function AuthorLine({
  author,
  gender,
  createdAt,
  note,
  right,
}: {
  author: Author;
  /** Only on a post, see PersonName. */
  gender?: Gender | null;
  createdAt?: string;
  note?: string;
  right?: React.ReactNode;
}) {
  const status = activity(author.activityStatus);
  return (
    <View style={styles.header}>
      <Link href={{ pathname: '/user/[snapname]', params: { snapname: author.snapname } }} asChild>
        <Pressable style={styles.headerLink} accessibilityRole="link">
          <Avatar user={author} size={42} showStatus />
          <View style={{ flex: 1, gap: 1 }}>
            <PersonName user={author} gender={gender} />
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

/** About how many lines a text takes on a phone; exact enough to know whether it needs a "more". */
export const linesOf = (text: string) => text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 44)), 0);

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
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const maxLines = post.format === 'poem' ? 12 : post.format === 'blog' ? 6 : 3;
  const clipped = !detail && !expanded && linesOf(post.body) > maxLines;
  const [reported, setReported] = useState(false);
  const [reporting, setReporting] = useState(false);

  // Quick taps are sent one after the other, and only the answer to the last one counts.
  const taps = useRef(0);
  const sending = useRef<Promise<unknown>>(Promise.resolve());
  const react = async (value: -1 | 0 | 1) => {
    tick();
    const tap = ++taps.current;
    const next = post.myReaction === value ? 0 : value;
    // Optimistic update so the heart responds instantly on slow networks.
    const likes = post.likes + (next === 1 ? 1 : 0) - (post.myReaction === 1 ? 1 : 0);
    const dislikes = post.dislikes === null ? null : post.dislikes + (next === -1 ? 1 : 0) - (post.myReaction === -1 ? 1 : 0);
    onChange({ ...post, myReaction: next, likes, dislikes });
    try {
      const request = sending.current.then(() => api<{ post: Post }>('POST', `/posts/${post.id}/react`, { value: next }));
      sending.current = request.catch(() => {});
      const res = await request;
      if (tap === taps.current) onChange(res.post);
    } catch {
      if (tap === taps.current) onChange(post);
    }
  };

  const hide = async (method: 'PUT', path: string) => {
    try {
      await api(method, path);
      gone();
    } catch (e) {
      Alert.alert('Something went wrong', e instanceof Error ? e.message : 'Please try again.');
    }
  };

  const openLikes = () => router.push({ pathname: '/likes/[id]', params: { id: post.id } });

  const toggleSave = async () => {
    // Saved already: the sheet moves it to another collection or takes it out.
    if (post.savedIn) return setSaving(true);
    try {
      onChange((await api<{ post: Post }>('PUT', `/posts/${post.id}/save`, {})).post);
      setSaving(true);
    } catch (e) {
      Alert.alert('Not saved', e instanceof Error ? e.message : 'Please try again.');
    }
  };

  const reshare = async () => {
    tick();
    const on = !post.reshared;
    onChange({ ...post, reshared: on, reshareCount: post.reshareCount + (on ? 1 : -1) });
    try {
      onChange((await api<{ post: Post }>(on ? 'PUT' : 'DELETE', `/posts/${post.id}/reshare`)).post);
    } catch (e) {
      onChange(post);
      Alert.alert('Not reshared', e instanceof Error ? e.message : 'Please try again.');
    }
  };

  const change = async (method: 'PUT' | 'DELETE', what: 'pin' | 'archive') => {
    try {
      const res = await api<{ post: Post }>(method, `/posts/${post.id}/${what}`);
      // An archived post leaves every list; on its own page it stays, so it can be brought back.
      if (what === 'archive' && !detail) gone();
      else onChange(res.post);
      if (what === 'pin') announcePost({ type: 'order' });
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

  const grow = useGrow();
  const card = useRef<View>(null);
  // Only on the post's own page: in the list it would never be quiet.
  const likes = useCountUp(post.likes, !!detail);
  const commentCount = useCountUp(post.commentCount, !!detail);
  const gone = () => {
    announcePost({ type: 'gone', id: post.id });
    onDelete?.(post.id);
  };
  const mood = post.authorMood ? MOODS[post.authorMood] : undefined;
  const share = () => router.push({ pathname: '/share/[id]', params: { id: post.id } });

  const views = post.views === null ? null : `${compact(post.views)} ${post.views === 1 ? 'view' : 'views'}`;
  const likesLine = post.likedByFollowing.length > 0 || (detail && post.likes > 0);
  // Beside the buttons if there is no line for it above them, as long as the numbers are short enough to fit.
  const viewsInBar = views !== null && !likesLine && post.views! < 1000 && post.likes < 1000 && post.dislikes === null;

  const open = () =>
    !detail &&
    grow(card.current, { from: t.surface, to: t.background, corner: FeedCard.corner + FeedCard.edge }, () =>
      router.push({ pathname: '/post/[id]', params: { id: post.id, grown: '1' } }),
    );

  return (
    <View ref={card} collapsable={false} style={[styles.card, { backgroundColor: t.surface }]}>
      {post.resharedBy && (
        <Pressable
          onPress={() => router.push({ pathname: '/user/[snapname]', params: { snapname: post.resharedBy!.snapname } })}
          style={styles.reshared}
          accessibilityRole="link">
          <Icon name="repeat" size={14} color={t.textSecondary} />
          <AppText variant="caption">@{post.resharedBy.snapname} reshared this</AppText>
        </Pressable>
      )}
      <View style={[styles.strip, { backgroundColor: t.surfaceSoft }]}>
        <AuthorLine
          author={post.author}
          gender={post.authorGender}
          createdAt={post.createdAt}
          note={post.archived ? 'Archived' : post.edited ? 'Edited' : undefined}
          right={
            <View style={styles.headerRight}>
              {!post.isAuthor && <FollowButton snapname={post.author.snapname} />}
              {post.photos.length === 0 && post.kind !== 'video' && <InlineAwards awards={post.awards} />}
              {mood && <AppText style={{ fontSize: 17 }} accessibilityLabel={`Mood: ${mood.label}`}>{mood.emoji}</AppText>}
              <Pressable onPress={() => setMenu(true)} hitSlop={12} accessibilityLabel="Post options">
                <Icon name="dots-three" weight="bold" size={20} color={t.textSecondary} />
              </Pressable>
            </View>
          }
        />
      </View>

      <Pressable onPress={open} disabled={detail} style={styles.content}>
        {post.kind === 'dare' && (
          <View style={[styles.dareTag, { backgroundColor: t.accent }]}>
            <Text style={styles.dareText}>🔥 DARE</Text>
          </View>
        )}
        {(post.format === 'poem' || post.format === 'blog' || post.format === 'survey' || post.format === 'audio') && (
          <View style={[styles.tag, { backgroundColor: LogoColors[post.format === 'poem' ? 4 : post.format === 'blog' ? 1 : post.format === 'survey' ? 0 : 3] }]}>
            <Text style={styles.tagText}>
              {post.format === 'poem' ? '🪶 Speak in Poetry' : post.format === 'blog' ? `📖 Blog · ${post.readMinutes} min read` : post.format === 'survey' ? '📊 Survey' : '🎙️ Audio'}
            </Text>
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
        {post.topic && (
          <Pressable
            onPress={() => router.push({ pathname: '/foryou', params: { topic: post.topic! } })}
            accessibilityRole="link"
            hitSlop={8}
            style={{ alignSelf: 'flex-start' }}>
            <AppText variant="caption" color="primary" style={{ fontWeight: '600' }}>
              {topicLabel(post.topic)}
            </AppText>
          </Pressable>
        )}
        {post.title ? <AppText variant="heading">{post.title}</AppText> : null}
        {post.body ? (
          <RichText
            text={post.body}
            numberOfLines={clipped ? maxLines : undefined}
            style={post.format === 'poem' ? [styles.poem, { borderLeftColor: t.primary }] : detail && post.format === 'blog' ? styles.article : undefined}
          />
        ) : null}
        {clipped && post.format !== 'blog' && (
          <Pressable onPress={() => setExpanded(true)} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'flex-start' }}>
            <AppText variant="small" color="textSecondary">more</AppText>
          </Pressable>
        )}
        {post.format === 'audio' && post.mediaUrl && <AudioCard url={post.mediaUrl} durationMs={post.durationMs ?? 1} />}
        {post.survey && <SurveyBox postId={post.id} survey={post.survey} onChange={onChange} />}
        {post.format === 'blog' && !detail && (
          <AppText variant="small" color="primary" style={{ fontWeight: '700' }}>
            Read more
          </AppText>
        )}
        {post.tags.length > 0 && <TagLine tags={post.tags} />}
        {post.photos.length > 0 && (
          <View style={styles.photos}>
            <PhotoCarousel photos={post.photos} label={post.title ?? 'Photo'} onDoubleTap={() => post.myReaction !== 1 && react(1)}>
              <MediaAwards awards={post.awards} />
            </PhotoCarousel>
          </View>
        )}
        {post.kind === 'video' && post.mediaUrl && (
          <View style={styles.photos}>
            <FeedVideo uri={mediaUri(post.mediaUrl)!} aspect={post.videoAspect} />
            <MediaAwards awards={post.awards} video />
          </View>
        )}
        {post.kind === 'link' && post.linkUrl && (
          <Pressable
            onPress={() => Linking.openURL(post.linkUrl!)}
            style={[styles.link, { backgroundColor: t.background, borderColor: t.border }]}>
            <Icon name="link" size={16} color={t.primary} />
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

      {(likesLine || (views && !viewsInBar)) && (
        <View style={styles.meta}>
          <AppText variant="caption" onPress={post.likes > 0 ? openLikes : undefined} accessibilityRole={post.likes > 0 ? 'link' : undefined} style={{ flex: 1 }}>
            {post.likedByFollowing.length > 0 ? (
              <>
                Liked by <AppText variant="caption" color="text" style={{ fontWeight: '700' }}>@{post.likedByFollowing[0]}</AppText>
                {post.likes > 1 ? ` and ${compact(post.likes - 1)} ${post.likes === 2 ? 'other' : 'others'}` : ''}
              </>
            ) : detail && post.likes > 0 ? (
              'See who liked this'
            ) : null}
          </AppText>
          {views && !viewsInBar && <AppText variant="caption">{views}</AppText>}
        </View>
      )}

      <View style={styles.bar}>
        <View style={[styles.group, { backgroundColor: t.surfaceSoft }]}>
          <BarButton
            icon={post.myReaction === 1 ? 'heart-fill' : 'heart'}
            color={post.myReaction === 1 ? t.primary : t.text}
            label={compact(likes)}
            pop={post.myReaction === 1}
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
            <BarButton icon="chat-circle" color={t.text} label={compact(commentCount)} onPress={open} accessibilityLabel="Comments" />
          )}
          {post.controls.share && !post.isAuthor && (
            <BarButton
              icon="repeat"
              color={post.reshared ? t.primary : t.text}
              label={post.reshareCount ? compact(post.reshareCount) : undefined}
              onPress={reshare}
              accessibilityLabel={post.reshared ? 'Undo reshare' : 'Reshare to your followers'}
            />
          )}
          {post.controls.share && <BarButton icon="paper-plane-tilt" color={t.text} label={post.shareCount ? compact(post.shareCount) : undefined} onPress={share} accessibilityLabel="Share" />}
        </View>
        <View style={{ flex: 1 }} />
        {viewsInBar && <AppText variant="caption" style={{ marginRight: 4 }}>{views}</AppText>}
        <View style={[styles.group, { backgroundColor: t.surfaceSoft }]}>
          <BarButton
            icon={post.savedIn ? 'bookmark-fill' : 'bookmark'}
            color={post.savedIn ? t.primary : t.text}
            onPress={toggleSave}
            accessibilityLabel={post.savedIn ? `Saved in ${post.savedIn}` : 'Save'}
          />
        </View>
      </View>

      {saving && <SaveSheet post={post} onChange={onChange} onClose={() => setSaving(false)} />}
      <Sheet
        visible={menu}
        onClose={() => setMenu(false)}
        actions={[
          { label: post.savedIn ? `Saved in “${post.savedIn}”` : 'Save to a collection', icon: 'bookmark', onPress: toggleSave },
          { label: `View @${post.author.snapname}`, icon: 'user', onPress: () => router.push({ pathname: '/user/[snapname]', params: { snapname: post.author.snapname } }) },
          ...(post.title || post.body ? [{ label: 'Copy text', icon: 'copy' as const, onPress: () => copy([post.title, post.body].filter(Boolean).join('\n\n')) }] : []),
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
                gone();
              } }]
            : [
                ...(!detail
                  ? [{ label: 'Not interested', icon: 'eye-slash' as const, onPress: () => hide('PUT', `/posts/${post.id}/hide`) }]
                  : []),
                { label: reported ? 'Reported — thanks' : 'Report post', icon: 'flag' as const, destructive: true, onPress: () => setReporting(!reported) }]),
        ]}
      />
      <ReportSheet visible={reporting} onClose={() => setReporting(false)} type="post" id={post.id} onDone={() => setReported(true)} />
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
/** As wide as the post, in the shape of the video. If the shape isn't known the whole video is shown inside a tall frame. */
export function FeedVideo({ uri, aspect }: { uri: string; aspect?: number | null }) {
  const t = useTheme();
  const saver = useDataSaver();
  const [tapped, setTapped] = useState(false);
  const wait = saver && !tapped;
  const player = useVideoPlayer(wait ? null : uri, (p) => {
    p.loop = true;
    if (tapped) p.play();
  });
  // Goes quiet when another page is opened over it.
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) player.pause();
  }, [focused, player]);
  return (
    <View style={[styles.video, { backgroundColor: aspect ? t.surface : '#000', aspectRatio: aspect ? Math.min(1.91, Math.max(0.67, aspect)) : 0.8 }]}>
      <VideoView player={player} style={VIDEO_FILL} contentFit={aspect ? 'cover' : 'contain'} nativeControls={!wait} surfaceType="textureView" />
      {wait && <TapToPlay onPress={() => setTapped(true)} />}
    </View>
  );
}

function BarButton({
  icon,
  color,
  label,
  onPress,
  accessibilityLabel,
  pop = false,
}: {
  icon: IconName;
  color: string;
  label?: string;
  onPress: () => void;
  accessibilityLabel: string;
  /** The icon jumps when this becomes true. */
  pop?: boolean;
}) {
  return (
    <Pressable onPress={onPress} hitSlop={{ top: 6, bottom: 6 }} style={({ pressed }) => [styles.barButton, pressed && { opacity: 0.6 }]} accessibilityRole="button" accessibilityLabel={accessibilityLabel}>
      <Pop on={pop}>
        <Icon name={icon} color={color} />
      </Pop>
      {label !== undefined && <AppText variant="small" color="textSecondary">{label}</AppText>}
    </Pressable>
  );
}

const { margin: MARGIN, edge: EDGE, corner: CORNER, inset: INSET } = FeedCard;

const styles = StyleSheet.create({
  reshared: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: INSET, paddingTop: 6, marginBottom: -4 },
  // Clear steps: person, words, picture, buttons.
  // The card's own padding is the border you see around the strip and the photos; the corners inside follow the outer ones.
  card: { marginHorizontal: MARGIN, marginBottom: 10, padding: EDGE, paddingBottom: 12, borderRadius: CORNER + EDGE, gap: 12 },
  strip: { borderRadius: CORNER, paddingHorizontal: 10, paddingVertical: 10, paddingRight: 14 },
  content: { gap: 10, paddingHorizontal: INSET },
  meta: { flexDirection: 'row', gap: Spacing.two, paddingHorizontal: INSET },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  headerLink: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  // No maxHeight here: with a fixed shape, a phone would make the video narrower to keep to it.
  video: { width: '100%', overflow: 'hidden' },
  link: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, padding: Spacing.three, borderRadius: Radius.md, borderWidth: 1 },
  dareTag: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 3, borderRadius: Radius.pill },
  dareText: { color: '#fff', fontWeight: '700', fontSize: 10.5, letterSpacing: 0.8 },
  tag: { alignSelf: 'flex-start', borderRadius: Radius.sm, paddingHorizontal: 10, paddingVertical: 4 },
  tagText: { color: '#101214', fontSize: 11, fontWeight: '600' },
  poem: { fontStyle: 'italic', fontSize: 15, lineHeight: 26, paddingLeft: Spacing.three, borderLeftWidth: 3 },
  article: { fontSize: 15, lineHeight: 26 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  // Photos are as wide as the strip.
  photos: { marginHorizontal: -INSET, marginTop: 2, borderRadius: CORNER, overflow: 'hidden' },
  bar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, paddingHorizontal: INSET - 4 },
  barButton: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, minWidth: 40, justifyContent: 'center', paddingHorizontal: 10 },
  group: { flexDirection: 'row', alignItems: 'center', borderRadius: Radius.pill, paddingHorizontal: 3 },
});
