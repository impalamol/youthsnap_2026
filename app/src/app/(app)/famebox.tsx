import { Image } from 'expo-image';
import { router, Stack, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSpring } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { Icon, type IconName } from '@/components/icon';
import { FollowButton } from '@/components/person-name';
import { AppText, Avatar, Column, Loading } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { get, mediaUri } from '@/lib/api';
import { compact, displayName } from '@/lib/format';
import type { Post } from '@/lib/types';
import { VIDEO_FILL } from '@/lib/video';

interface Frame {
  day: string;
  post: Post;
}
interface Box {
  day: string;
  frame: (Frame & { followers: number; following: number }) | null;
  past: Frame[];
}

const DARK = '#12081C';
const PLAY = '#F5DC2A';
const FRAME = { width: 216, height: 288 };
const TILTS = [-16, -10, -5];

const dateOf = (day: string, options: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00`).toLocaleDateString('en-IN', options);

/** FameBox: who is in the frame today. */
export default function FameBoxScreen() {
  const [box, setBox] = useState<Box | null>(null);
  const [failed, setFailed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      get<Box>('/famebox').then(setBox).catch(() => setFailed(true));
    }, []),
  );

  return (
    <SafeAreaView style={styles.screen}>
      <Stack.Screen options={{ headerShown: false }} />
      <StatusBar style="light" />
      <View style={styles.top}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
          <Icon name="x" size={22} color="#fff" />
        </Pressable>
        <AppText style={styles.brand}>
          Fame<AppText style={[styles.brand, { color: PLAY }]}>Box</AppText>
        </AppText>
        <View style={{ width: 22 }} />
      </View>
      {!box ? (
        failed ? <EmptyBox text="FameBox couldn’t be opened. Please try again." /> : <Loading />
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: Spacing.six }}>
          <Column style={{ paddingHorizontal: Spacing.four }}>
            <AppText style={styles.month}>{dateOf(box.day, { month: 'long' }).toUpperCase()}</AppText>
            <AppText style={styles.date}>{dateOf(box.day, { day: '2-digit' })}, {box.day.slice(0, 4)}</AppText>
            <AppText style={styles.title} accessibilityRole="header">
              WHO IS IN{'\n'}THE FRAME{'\n'}TODAY
            </AppText>
            {box.frame ? <Today key={box.frame.post.id} {...box.frame} /> : <EmptyBox text="Nobody yet. Post, comment and like from a public account: tomorrow it could be you." />}
            <AppText variant="caption" style={[styles.dim, { textAlign: 'center', marginTop: Spacing.three }]}>Every day we pick one active person at random, so more people get to know them.</AppText>
            {box.past.length > 0 && (
              <>
                <AppText style={styles.section}>Days before</AppText>
                {box.past.map(({ day, post }) => (
                  <Pressable key={day} onPress={() => router.push({ pathname: '/post/[id]', params: { id: post.id } })} style={styles.past} accessibilityRole="link">
                    <Avatar user={post.author} size={40} />
                    <View style={{ flex: 1 }}>
                      <AppText style={styles.white} numberOfLines={1}>{displayName(post.author)}</AppText>
                      <AppText variant="caption" style={styles.dim}>{dateOf(day, { day: 'numeric', month: 'long' })}</AppText>
                    </View>
                    <Icon name="play-fill" size={16} color={PLAY} />
                  </Pressable>
                ))}
              </>
            )}
          </Column>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function Today({ post, followers, following }: NonNullable<Box['frame']>) {
  const profile = () => router.push({ pathname: '/user/[snapname]', params: { snapname: post.author.snapname } });

  return (
    <View style={{ alignItems: 'center' }}>
      <View style={styles.stage}>
        {TILTS.map((tilt, i) => (
          <Sheet key={tilt} tilt={tilt} order={i} />
        ))}
        {post.kind === 'video' ? (
          <Video url={mediaUri(post.mediaUrl)!} />
        ) : (
          <Image source={{ uri: mediaUri(post.photos[0].url) }} style={styles.video} contentFit="cover" transition={200} accessibilityLabel={`Photo by ${post.author.snapname}`} />
        )}
      </View>

      <Pressable onPress={profile} accessibilityRole="link" style={{ alignItems: 'center' }}>
        <AppText style={styles.name}>{displayName(post.author)}</AppText>
        <AppText variant="small" style={styles.dim}>
          @{post.author.snapname} · {compact(followers)} {followers === 1 ? 'follower' : 'followers'} · {compact(following)} following
        </AppText>
      </Pressable>
      <View style={{ marginTop: 12 }}>
        <FollowButton snapname={post.author.snapname} />
      </View>

      <Pressable onPress={() => router.push({ pathname: '/post/[id]', params: { id: post.id } })} style={styles.numbers} accessibilityRole="link" accessibilityLabel="Open the post">
        {post.views !== null && <Count icon="eye" value={post.views} />}
        <Count icon="heart" value={post.likes} />
        <Count icon="chat-circle" value={post.commentCount} />
        <Count icon="paper-plane-tilt" value={post.shareCount} />
      </Pressable>
    </View>
  );
}

function Video({ url }: { url: string }) {
  const [playing, setPlaying] = useState(false);
  const player = useVideoPlayer(url, (p) => {
    p.loop = true;
  });
  const toggle = () => {
    if (playing) player.pause();
    else player.play();
    setPlaying(!playing);
  };
  return (
    <Pressable onPress={toggle} style={styles.video} accessibilityRole="button" accessibilityLabel={playing ? 'Pause' : 'Play the video'}>
      <VideoView player={player} style={VIDEO_FILL} contentFit="cover" nativeControls={false} surfaceType="textureView" />
      {!playing && (
        <View style={styles.play}>
          <Icon name="play-fill" size={26} color={DARK} />
        </View>
      )}
    </Pressable>
  );
}

/** One of the coloured sheets behind the video. They swing open one after another. */
function Sheet({ tilt, order }: { tilt: number; order: number }) {
  const turn = useSharedValue(0);
  useEffect(() => {
    turn.set(withDelay(150 + order * 90, withSpring(tilt, { damping: 11, stiffness: 70 })));
  }, [turn, tilt, order]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get()}deg` }] }));
  const id = `sheet${order}`;
  return (
    <Animated.View style={[styles.sheet, { opacity: 0.45 + order * 0.25 }, style]} pointerEvents="none">
      <Svg width="100%" height="100%" viewBox="0 0 100 130" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={id} x1="1" y1="0" x2="0.2" y2="1">
            <Stop offset="0" stopColor="#F9D313" />
            <Stop offset="0.3" stopColor="#F2603C" />
            <Stop offset="0.6" stopColor="#8E56C9" />
            <Stop offset="0.85" stopColor="#2F86D6" />
            <Stop offset="1" stopColor="#10B195" />
          </LinearGradient>
        </Defs>
        <Rect width="100" height="130" rx="8" fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}

function Count({ icon, value }: { icon: IconName; value: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Icon name={icon} size={20} color="#fff" />
      <AppText variant="small" style={styles.white}>{compact(value)}</AppText>
    </View>
  );
}

const EmptyBox = ({ text }: { text: string }) => (
  <AppText style={[styles.dim, { textAlign: 'center', padding: Spacing.five }]}>{text}</AppText>
);

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: DARK },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.three, height: 48 },
  brand: { color: '#fff', fontSize: 18, lineHeight: 24, fontWeight: '800' },
  month: { color: '#fff', fontSize: 14, lineHeight: 20, letterSpacing: 1, marginTop: Spacing.two },
  date: { color: '#fff', fontSize: 16, lineHeight: 22, fontWeight: '700' },
  title: { color: '#fff', fontSize: 34, lineHeight: 40, fontWeight: '900', marginTop: 6 },
  stage: { width: FRAME.width + 90, height: FRAME.height + 90, alignItems: 'center', justifyContent: 'center', marginVertical: Spacing.two },
  sheet: { position: 'absolute', width: FRAME.width + 22, height: FRAME.height + 22 },
  video: { ...FRAME, borderRadius: 14, overflow: 'hidden', backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  play: { width: 60, height: 60, borderRadius: 30, backgroundColor: PLAY, alignItems: 'center', justifyContent: 'center' },
  name: { color: '#fff', fontSize: 22, lineHeight: 30, fontWeight: '700' },
  numbers: { flexDirection: 'row', gap: 20, marginTop: Spacing.three, paddingHorizontal: 18, height: 44, alignItems: 'center', borderRadius: Radius.pill, backgroundColor: 'rgba(255,255,255,0.1)' },
  section: { color: '#fff', fontSize: 15, lineHeight: 20, fontWeight: '700', marginTop: Spacing.five, marginBottom: Spacing.two },
  past: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  white: { color: '#fff' },
  dim: { color: 'rgba(255,255,255,0.7)' },
});
