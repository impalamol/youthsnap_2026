import { router, useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, useWindowDimensions, View, type ViewToken } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ReelCounter } from '@/components/reel-counter';
import { FollowButton, PersonName } from '@/components/person-name';
import { ReelAwards } from '@/components/award-marks';
import { Icon, type IconName } from '@/components/icon';
import { RichText } from '@/components/post-card';
import { SnapTimerPill } from '@/components/snap-timer';
import { TapToPlay } from '@/components/tap-to-play';
import { AppText, Avatar, Button } from '@/components/ui';
import { LikedOnMedia, MaxContentWidth, Spacing } from '@/constants/theme';
import { api, mediaUri, post as apiPost } from '@/lib/api';
import { useDataSaver } from '@/lib/data-saver';
import { compact } from '@/lib/format';
import { CLIP, CLIPS, clips } from '@/lib/names';
import type { Post } from '@/lib/types';
import { usePosts } from '@/lib/use-posts';
import { VIDEO_FILL, START_MUTED, setPlayerMuted } from '@/lib/video';

/** Reels (#ShowTheWorld): full-screen vertical feed of short videos, one per swipe. */
export default function ReelsScreen() {
  const [section, setSection] = useState<'reels' | 'two_minute'>('reels');
  const feed = usePosts(section === 'reels' ? '/posts/reels' : '/posts/reels?format=two_minute');
  const focused = useIsFocused();
  // Each reel fills the space above the tab bar. Start from the window height so the first
  // frame isn't blank, then use the measured size once layout reports it.
  const window = useWindowDimensions();
  const [measured, setMeasured] = useState(0);
  const height = measured || window.height;
  const [active, setActive] = useState(0);
  const [muted, setMuted] = useState(START_MUTED);
  const saver = useDataSaver();
  /** With Data Saver: the one that was tapped. */
  const [tapped, setTapped] = useState<number | null>(null);
  const viewed = useRef(new Set<number>());
  const [seen, setSeen] = useState(0);

  // FlatList requires this callback to never change identity.
  const onViewable = useCallback(({ viewableItems }: { viewableItems: ViewToken<Post>[] }) => {
    const first = viewableItems[0];
    if (first?.index != null) setActive(first.index);
  }, []);

  const show = (next: typeof section) => {
    setSection(next);
    setActive(0);
  };

  // Count a view the first time each reel becomes active.
  const current = feed.posts[active];
  useEffect(() => {
    if (current && focused && (!saver || tapped === current.id) && !viewed.current.has(current.id)) {
      viewed.current.add(current.id);
      setSeen((n) => n + 1);
      apiPost(`/posts/${current.id}/view`, { reel: true }).catch(() => {});
    }
  }, [current, focused, saver, tapped]);

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      {focused && <StatusBar style="light" />}
      <View style={{ flex: 1 }} onLayout={(e) => setMeasured(e.nativeEvent.layout.height)}>
        <View style={styles.titleBar}>
          <Section label={CLIPS} selected={section === 'reels'} onPress={() => show('reels')} />
          <Section label="2-min stories" selected={section === 'two_minute'} onPress={() => show('two_minute')} />
          <Section label="🏆 Challenges" selected={false} onPress={() => router.push('/challenges')} />
        </View>
        {/* Under the titles: together they don't fit on a small phone. */}
        <View style={styles.timer}>
          <ReelCounter seen={seen} />
          <SnapTimerPill onVideo />
        </View>
        {feed.loading ? (
          <View style={styles.center}>
            <ActivityIndicator color="#fff" />
          </View>
        ) : feed.posts.length === 0 ? (
          <View style={[styles.center, { gap: Spacing.three, padding: Spacing.four }]}>
            <Icon name="film-slate" size={48} color="#fff" />
            <AppText style={[styles.white, { textAlign: 'center' }]} variant="heading">
              {section === 'reels' ? `No ${clips} yet` : 'No 2-minute stories yet'}
            </AppText>
            <AppText style={[styles.dim, { textAlign: 'center' }]}>Show the world your talent — dance, acting, comedy, anything!</AppText>
            <Button title={`Post a ${CLIP.toLowerCase()}`} icon="video-camera-fill" onPress={() => router.push({ pathname: '/compose', params: { kind: 'video' } })} />
          </View>
        ) : (
          <FlatList
            key={section}
            data={feed.posts}
            keyExtractor={(p) => String(p.id)}
            renderItem={({ item, index }) => (
              <Reel
                post={item}
                height={height}
                active={focused && index === active}
                // Keep neighbours mounted (preloaded) but paused.
                mounted={saver ? index === active && tapped === item.id : Math.abs(index - active) <= 1}
                onPlay={saver && tapped !== item.id ? () => setTapped(item.id) : undefined}
                muted={muted}
                onToggleMute={() => setMuted((m) => !m)}
                onChange={feed.update}
              />
            )}
            pagingEnabled
            snapToInterval={height}
            decelerationRate="fast"
            showsVerticalScrollIndicator={false}
            getItemLayout={(_, index) => ({ length: height, offset: height * index, index })}
            onViewableItemsChanged={onViewable}
            viewabilityConfig={{ itemVisiblePercentThreshold: 70 }}
            onEndReached={feed.loadMore}
            onEndReachedThreshold={2}
            windowSize={3}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

function Section({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="tab" accessibilityState={{ selected }}>
      <AppText style={[styles.section, selected && styles.sectionSelected]}>{label}</AppText>
    </Pressable>
  );
}

function Reel({
  post,
  height,
  active,
  mounted,
  muted,
  onPlay,
  onToggleMute,
  onChange,
}: {
  post: Post;
  height: number;
  active: boolean;
  mounted: boolean;
  muted: boolean;
  /** Data Saver: it waits for a tap. */
  onPlay?: () => void;
  onToggleMute: () => void;
  onChange: (p: Post) => void;
}) {
  const like = async () => {
    const next = post.myReaction === 1 ? 0 : 1;
    onChange({ ...post, myReaction: next, likes: post.likes + (next === 1 ? 1 : -1) });
    try {
      const res = await api<{ post: Post }>('POST', `/posts/${post.id}/react`, { value: next });
      onChange(res.post);
    } catch {
      onChange(post);
    }
  };

  return (
    <View style={{ height, backgroundColor: '#000' }}>
      <View style={styles.frame}>
        {mounted && <ReelVideo uri={mediaUri(post.mediaUrl)!} active={active} muted={muted} />}
        <Pressable style={StyleSheet.absoluteFill} onPress={onToggleMute} accessibilityLabel={muted ? 'Unmute' : 'Mute'} />
        {onPlay && <TapToPlay onPress={onPlay} />}

        {/* Right-side actions */}
        <View style={styles.actions}>
          <ReelAwards awards={post.awards} />
          <Action icon={post.myReaction === 1 ? 'heart-fill' : 'heart'} color={post.myReaction === 1 ? LikedOnMedia : '#fff'} label={compact(post.likes)} onPress={like} accessibilityLabel="Like" />
          {post.controls.comments && (
            <Action
              icon="chat-circle"
              label={compact(post.commentCount)}
              onPress={() => router.push({ pathname: '/post/[id]', params: { id: post.id } })}
              accessibilityLabel="Comments"
            />
          )}
          {post.controls.share && (
            <Action
              icon="paper-plane-tilt"
              label="Share"
              onPress={() => router.push({ pathname: '/share/[id]', params: { id: post.id } })}
              accessibilityLabel="Share"
            />
          )}
          <Action icon={muted ? 'speaker-slash-fill' : 'speaker-high-fill'} onPress={onToggleMute} accessibilityLabel={muted ? 'Unmute' : 'Mute'} />
        </View>

        {/* Author + caption */}
        <View style={styles.info} pointerEvents="box-none">
          <Pressable
            style={styles.author}
            onPress={() => router.push({ pathname: '/user/[snapname]', params: { snapname: post.author.snapname } })}>
            <Avatar user={post.author} size={36} />
            <PersonName user={post.author} gender={post.authorGender} style={styles.white} gap="#fff" />
            {!post.isAuthor && <FollowButton snapname={post.author.snapname} onMedia />}
          </Pressable>
          {post.body ? <RichText text={post.body} numberOfLines={3} style={styles.white} linkColor={LikedOnMedia} /> : null}
          {post.views !== null && (
            <AppText variant="caption" style={styles.dim}>
              ▶ {compact(post.views)} views
            </AppText>
          )}
        </View>
      </View>
    </View>
  );
}

function ReelVideo({ uri, active, muted }: { uri: string; active: boolean; muted: boolean }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
  });
  useEffect(() => setPlayerMuted(player, muted), [muted, player]);
  useEffect(() => {
    if (active) player.play();
    else player.pause();
  }, [active, player]);
  return <VideoView player={player} style={VIDEO_FILL} contentFit="cover" nativeControls={false} surfaceType="textureView" />;
}

function Action({
  icon,
  color = '#fff',
  label,
  onPress,
  accessibilityLabel,
}: {
  icon: IconName;
  color?: string;
  label?: string;
  onPress: () => void;
  accessibilityLabel: string;
}) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={styles.action} accessibilityRole="button" accessibilityLabel={accessibilityLabel}>
      <Icon name={icon} size={22} color={color} />
      {label !== undefined && (
        <AppText variant="caption" style={styles.white}>
          {label}
        </AppText>
      )}
    </Pressable>
  );
}

// Keeps white text readable over bright videos.
const SHADOW = { textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } };

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  titleBar: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10, padding: Spacing.three, flexDirection: 'row', gap: Spacing.four },
  timer: { flexDirection: 'row', gap: Spacing.two, position: 'absolute', top: 56, left: Spacing.three, zIndex: 10 },
  section: { color: 'rgba(255,255,255,0.75)', fontSize: 15, fontWeight: '600', paddingBottom: 4, ...SHADOW },
  sectionSelected: { color: '#fff', fontWeight: '800', borderBottomWidth: 2, borderBottomColor: '#fff' },
  frame: { flex: 1, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  actions: { position: 'absolute', right: Spacing.three, bottom: Spacing.six, gap: Spacing.four, alignItems: 'center' },
  action: { alignItems: 'center', gap: 2 },
  info: { position: 'absolute', left: Spacing.three, right: 80, bottom: Spacing.four, gap: Spacing.two },
  author: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  white: { color: '#fff' },
  dim: { color: 'rgba(255,255,255,0.75)' },
});
