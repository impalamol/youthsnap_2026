import { Image } from 'expo-image';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { PersonName } from '@/components/person-name';
import { TextInput } from '@/components/text';
import { Icon } from '@/components/icon';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { ReportLink } from '@/components/report-link';
import { Sheet } from '@/components/sheet';
import { StoryCanvas } from '@/components/story-canvas';
import { AppText, Avatar } from '@/components/ui';
import { LikedOnMedia, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { api, get, mediaUri, post } from '@/lib/api';
import { displayName, timeAgo } from '@/lib/format';
import type { Author, Story } from '@/lib/types';
import { VIDEO_FILL, START_MUTED, setPlayerMuted } from '@/lib/video';
import { goBack } from '@/lib/nav';

const TICK_MS = 50;

interface Activity {
  viewers: { user: Author; viewedAt: string; liked: boolean }[];
  replies: { id: number; body: string; createdAt: string; user: Author }[];
}

const REPORT_REASONS = ['Nudity or sexual content', 'Bullying or hate', 'Violence or danger', 'Harms a child', 'Spam or fraud'];

export default function StoryViewer() {
  // `highlight` shows one of the person's highlights instead of their current stories.
  const { snapname, queue, highlight } = useLocalSearchParams<{ snapname: string; queue?: string; highlight?: string }>();
  const [data, setData] = useState<{ user: Author; stories: Story[]; title?: string } | null>(null);
  const [progress, setProgress] = useState({ index: 0, elapsed: 0 });
  const [held, setHeld] = useState(false);
  const [muted, setMuted] = useState(START_MUTED);
  const [reply, setReply] = useState('');
  const [replyFocused, setReplyFocused] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [activityOpen, setActivityOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    get<{ user: Author; stories: Story[]; title?: string }>(highlight ? `/stories/highlights/${highlight}` : `/stories/user/${snapname}`)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        // Start at the first story you haven't seen yet.
        const firstUnseen = highlight ? 0 : res.stories.findIndex((s) => !s.seen);
        setProgress({ index: firstUnseen > 0 ? firstUnseen : 0, elapsed: 0 });
      })
      .catch(() => !cancelled && setData({ user: { snapname, name: snapname } as Author, stories: [] }));
    return () => {
      cancelled = true;
    };
  }, [snapname, highlight]);

  const stories = data?.stories ?? [];
  const story = stories[progress.index] as Story | undefined;
  const finished = data !== null && progress.index >= stories.length;
  const focused = useIsFocused();
  const paused = !focused || held || replyFocused || activityOpen || reporting || !story;

  // Leave when the last story ends: continue to the next person in the tray, or close.
  useEffect(() => {
    if (!finished) return;
    const [next, ...rest] = (queue ?? '').split(',').filter(Boolean);
    if (next) router.replace({ pathname: '/stories/[snapname]', params: { snapname: next, queue: rest.join(',') } });
    else if (router.canGoBack()) goBack();
    else router.replace('/');
  }, [finished, queue]);

  // Progress timer — photos last 10 s, videos their own length.
  useEffect(() => {
    if (paused || !story) return;
    const id = setInterval(() => {
      setProgress((p) => (p.elapsed + TICK_MS >= story.durationMs ? { index: p.index + 1, elapsed: 0 } : { ...p, elapsed: p.elapsed + TICK_MS }));
    }, TICK_MS);
    return () => clearInterval(id);
  }, [paused, story]);

  // Record the view.
  useEffect(() => {
    if (story && !story.isAuthor) post(`/stories/${story.id}/view`).catch(() => {});
  }, [story]);

  const go = (delta: number) => setProgress((p) => ({ index: Math.max(0, p.index + delta), elapsed: 0 }));
  const updateStory = (patch: Partial<Story>) =>
    setData((d) => d && { ...d, stories: d.stories.map((s, i) => (i === progress.index ? { ...s, ...patch } : s)) });

  const toggleLike = async () => {
    if (!story) return;
    updateStory({ liked: !story.liked });
    await api(story.liked ? 'DELETE' : 'PUT', `/stories/${story.id}/like`).catch(() => updateStory({ liked: story.liked }));
  };

  const sendReply = async () => {
    if (!story || !reply.trim()) return;
    try {
      await post(`/stories/${story.id}/comments`, { body: reply.trim() });
      setReply('');
      setToast('Reply sent 💌');
    } catch (e) {
      setToast(e instanceof Error ? e.message : 'Reply not sent.');
    }
    setTimeout(() => setToast(null), 2000);
  };

  const report = async (reason: string) => {
    if (!story) return;
    await post('/reports', { targetType: 'story', targetId: story.id, reason }).then(
      () => setToast('Reported. Thank you.'),
      () => setToast('Not sent. Try again.'),
    );
    setTimeout(() => setToast(null), 2000);
  };

  const openActivity = async () => {
    if (!story) return;
    setActivityOpen(true);
    setActivity(await get<Activity>(`/stories/${story.id}/activity`).catch(() => ({ viewers: [], replies: [] })));
  };

  const remove = async () => {
    if (!story) return;
    await api('DELETE', `/stories/${story.id}`);
    setData((d) => d && { ...d, stories: d.stories.filter((s) => s.id !== story.id) });
    setProgress((p) => ({ index: p.index, elapsed: 0 }));
  };

  if (!data || !story) {
    return (
      <View style={[styles.screen, styles.center]}>
        <ActivityIndicator color="#fff" />
      </View>
    );
  }

  return (
    <KeyboardScreen background="#000" style={styles.frame}>
      <StatusBar style="light" />
        {/* Media */}
        <View style={styles.media}>
          <StoryCanvas overlays={story.overlays}>
            {story.mediaType === 'video' ? (
              <StoryVideo key={story.id} uri={mediaUri(story.mediaUrl)!} paused={paused} muted={muted} />
            ) : (
              <Image source={{ uri: mediaUri(story.mediaUrl) }} style={StyleSheet.absoluteFill} contentFit="contain" />
            )}
          </StoryCanvas>
          {/* Tap zones: left third = back, rest = forward; hold anywhere to pause. */}
          <View style={styles.tapZones}>
            <Pressable
              style={{ flex: 1 }}
              onPress={() => go(-1)}
              onLongPress={() => setHeld(true)}
              onPressOut={() => setHeld(false)}
              accessibilityLabel="Previous story"
            />
            <Pressable
              style={{ flex: 2 }}
              onPress={() => go(1)}
              onLongPress={() => setHeld(true)}
              onPressOut={() => setHeld(false)}
              accessibilityLabel="Next story"
            />
          </View>
          {story.caption ? (
            <View style={styles.caption} pointerEvents="none">
              <AppText style={styles.captionText}>{story.caption}</AppText>
            </View>
          ) : null}
        </View>

        {/* Header: progress bars + author */}
        <View style={styles.header}>
          <View style={styles.bars}>
            {stories.map((s, i) => (
              <View key={s.id} style={styles.barTrack}>
                <View
                  style={[
                    styles.barFill,
                    { width: `${i < progress.index ? 100 : i === progress.index ? Math.min(100, (progress.elapsed / s.durationMs) * 100) : 0}%` },
                  ]}
                />
              </View>
            ))}
          </View>
          <View style={styles.authorRow}>
            <Pressable
              style={styles.author}
              onPress={() => router.push({ pathname: '/user/[snapname]', params: { snapname: data.user.snapname } })}>
              <Avatar user={data.user} size={34} />
              <PersonName user={data.user} style={styles.white} gap="#fff" />
              <AppText style={styles.dim} variant="small">
                {data.title ? `${data.title} · ` : ''}
                {timeAgo(story.createdAt)}
              </AppText>
            </Pressable>
            {story.mediaType === 'video' && (
              <Pressable onPress={() => setMuted((m) => !m)} hitSlop={10} accessibilityLabel={muted ? 'Unmute' : 'Mute'}>
                <Icon name={muted ? 'speaker-slash-fill' : 'speaker-high-fill'} size={20} color="#fff" />
              </Pressable>
            )}
            {story.isAuthor && highlight && (
              <Pressable onPress={() => router.replace({ pathname: '/highlight-edit', params: { id: highlight } })} hitSlop={10} accessibilityLabel="Edit highlight">
                <Icon name="pencil-simple" size={20} color="#fff" />
              </Pressable>
            )}
            {story.isAuthor && !highlight && (
              <Pressable onPress={remove} hitSlop={10} accessibilityLabel="Delete story">
                <Icon name="trash" size={20} color="#fff" />
              </Pressable>
            )}
            {!story.isAuthor && (
              <Pressable onPress={() => setReporting(true)} hitSlop={10} accessibilityLabel="Report story">
                <Icon name="flag" size={20} color="#fff" />
              </Pressable>
            )}
            <Pressable
              onPress={() => (router.canGoBack() ? goBack() : router.replace('/'))}
              hitSlop={10}
              accessibilityLabel="Close stories">
              <Icon name="x" size={22} color="#fff" />
            </Pressable>
          </View>
        </View>

        {/* Footer */}
        <View style={styles.footer}>
          {toast && <AppText style={[styles.white, { textAlign: 'center' }]}>{toast}</AppText>}
          {story.isAuthor ? (
            <Pressable style={styles.activityButton} onPress={openActivity} accessibilityRole="button">
              <Icon name="eye" size={20} color="#fff" />
              <AppText style={styles.white}>
                {story.viewCount ?? 0} {story.viewCount === 1 ? 'view' : 'views'} · ❤️ {story.likeCount ?? 0} · 💬 {story.replyCount ?? 0}
              </AppText>
            </Pressable>
          ) : (
            <View style={styles.replyRow}>
              {story.allowComments ? (
                <TextInput
                  value={reply}
                  onChangeText={setReply}
                  onFocus={() => setReplyFocused(true)}
                  onBlur={() => setReplyFocused(false)}
                  onSubmitEditing={sendReply}
                  placeholder={`Reply to ${displayName(data.user).split(' ')[0]}…`}
                  placeholderTextColor="rgba(255,255,255,0.7)"
                  style={styles.replyInput}
                  maxLength={500}
                  accessibilityLabel="Reply to story"
                />
              ) : (
                <View style={{ flex: 1 }} />
              )}
              {story.allowComments && reply.trim() ? (
                <Pressable onPress={sendReply} hitSlop={8} accessibilityLabel="Send reply">
                  <Icon name="paper-plane-right-fill" size={20} color="#fff" />
                </Pressable>
              ) : story.allowLikes ? (
                <Pressable onPress={toggleLike} hitSlop={8} accessibilityLabel={story.liked ? 'Unlike story' : 'Like story'}>
                  <Icon name={story.liked ? 'heart-fill' : 'heart'} size={22} color={story.liked ? LikedOnMedia : '#fff'} />
                </Pressable>
              ) : null}
            </View>
          )}
        </View>

      <Sheet
        visible={reporting}
        onClose={() => setReporting(false)}
        title="Report this story"
        actions={REPORT_REASONS.map((reason) => ({ label: reason, icon: 'flag' as const, destructive: true, onPress: () => report(reason) }))}
      />
      <Sheet visible={activityOpen} onClose={() => setActivityOpen(false)} title="Story activity">
        <ScrollView style={{ maxHeight: 420 }}>
          {!activity ? (
            <ActivityIndicator />
          ) : (
            <View style={{ gap: Spacing.three }}>
              {activity.replies.length > 0 && (
                <View style={{ gap: Spacing.two }}>
                  <AppText variant="label" color="textSecondary">REPLIES</AppText>
                  {activity.replies.map((r) => (
                    <View key={r.id} style={styles.personRow}>
                      <Avatar user={r.user} size={36} />
                      <View style={{ flex: 1 }}>
                        <AppText variant="label">{displayName(r.user)}</AppText>
                        <AppText variant="small">{r.body}</AppText>
                        <ReportLink type="story_reply" id={r.id} />
                      </View>
                    </View>
                  ))}
                </View>
              )}
              <AppText variant="label" color="textSecondary">
                SEEN BY {activity.viewers.length}
              </AppText>
              {activity.viewers.length === 0 && <AppText color="textSecondary">No views yet.</AppText>}
              {activity.viewers.map((v) => (
                <View key={v.user.snapname} style={styles.personRow}>
                  <Avatar user={v.user} size={36} />
                  <View style={{ flex: 1 }}>
                    <AppText variant="label">{displayName(v.user)}</AppText>
                    <AppText variant="caption">{timeAgo(v.viewedAt)}</AppText>
                  </View>
                  {v.liked && <Icon name="heart-fill" size={16} color={LikedOnMedia} />}
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      </Sheet>
    </KeyboardScreen>
  );
}

function StoryVideo({ uri, paused, muted }: { uri: string; paused: boolean; muted: boolean }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = false;
    p.muted = muted;
    p.play();
  });
  useEffect(() => setPlayerMuted(player, muted), [muted, player]);
  useEffect(() => {
    if (paused) player.pause();
    else player.play();
  }, [paused, player]);
  return <VideoView player={player} style={VIDEO_FILL} contentFit="contain" nativeControls={false} surfaceType="textureView" />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  center: { alignItems: 'center', justifyContent: 'center' },
  frame: { flex: 1, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  media: { flex: 1, borderRadius: Radius.md, overflow: 'hidden', backgroundColor: '#111' },
  tapZones: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, flexDirection: 'row' },
  header: { position: 'absolute', top: 0, left: 0, right: 0, padding: Spacing.two, gap: Spacing.two },
  bars: { flexDirection: 'row', gap: 4 },
  barTrack: { flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)', overflow: 'hidden' },
  barFill: { height: 3, backgroundColor: '#fff' },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  author: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  white: { color: '#fff' },
  dim: { color: 'rgba(255,255,255,0.75)' },
  caption: { position: 'absolute', bottom: Spacing.five, left: Spacing.three, right: Spacing.three, alignItems: 'center' },
  captionText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  footer: { padding: Spacing.three, gap: Spacing.two },
  replyRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  replyInput: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.6)',
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.three,
    color: '#fff',
    fontSize: 15,
  },
  activityButton: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, alignSelf: 'center', padding: Spacing.two },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
});
