import { Image } from 'expo-image';
import { router, Stack, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, FadeInDown, FadeInLeft, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSpring, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import { Icon } from '@/components/icon';
import { FollowButton, SnapStarMark } from '@/components/person-name';
import { AppText, Avatar, Column, Loading } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { get, mediaUri } from '@/lib/api';
import { displayName } from '@/lib/format';
import { useHearts } from '@/lib/hearts';
import type { Post } from '@/lib/types';
import { VIDEO_FILL, setPlayerMuted } from '@/lib/video';

interface Frame {
  day: string;
  post: Post;
}
interface Box {
  day: string;
  frame: (Frame & { bio: string | null }) | null;
  past: Frame[];
}

const DARK = '#0D0516';
const YELLOW = '#F5DC2A';
const COLORS = ['#F9D313', '#F2603C', '#8E56C9', '#2F86D6', '#10B195'];
const TILTS = [-17, -11, -5];

const dateOf = (day: string, options: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00`).toLocaleDateString('en-IN', options);
/** How long until it is midnight in India, when the next person comes. */
const timeLeft = (day: string) => Math.max(0, Date.parse(`${day}T00:00:00+05:30`) + 24 * 60 * 60_000 - Date.now());
const openProfile = (snapname: string) => router.push({ pathname: '/user/[snapname]', params: { snapname } });

/** FameBox: one active person a day, on a stage of their own. */
export default function FameBoxScreen() {
  const [box, setBox] = useState<Box | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    get<Box>('/famebox').then(setBox).catch(() => setFailed(true));
  }, []);
  useFocusEffect(load);

  return (
    <SafeAreaView style={styles.screen}>
      <Stack.Screen options={{ headerShown: false }} />
      <StatusBar style="light" />
      {!box ? (
        failed ? <Note text="FameBox couldn’t be opened. Please try again." /> : <Loading />
      ) : (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: Spacing.five }}>
          <Column>
            <Title day={box.day} />
            {box.frame ? <Today key={box.frame.post.id} {...box.frame} /> : <Note text="The stage is empty. Post, comment and like from a public account: tomorrow it could be you." />}
            <Countdown day={box.day} onEnd={load} />
            {box.past.length > 0 && <Past frames={box.past} />}
          </Column>
        </ScrollView>
      )}
      <Pressable
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        hitSlop={12}
        style={styles.close}
        accessibilityRole="button"
        accessibilityLabel="Close">
        <Icon name="x" size={20} color="#fff" />
      </Pressable>
    </SafeAreaView>
  );
}

function Title({ day }: { day: string }) {
  return (
    <View style={styles.titleBox} accessible accessibilityRole="header" accessibilityLabel={`FameBox, ${dateOf(day, { day: 'numeric', month: 'long' })}. Who is in the frame today`}>
      <AppText style={styles.date}>FAMEBOX · {dateOf(day, { day: 'numeric', month: 'long' }).toUpperCase()}</AppText>
      {['WHO IS IN', 'THE FRAME'].map((line, i) => (
        <Animated.View key={line} entering={FadeInLeft.delay(80 + i * 110).duration(420)}>
          <AppText style={styles.title}>{line}</AppText>
        </Animated.View>
      ))}
      <Animated.View entering={FadeInLeft.delay(300).duration(420)}>
        <AppText style={[styles.title, { color: YELLOW }]}>TODAY?</AppText>
      </Animated.View>
    </View>
  );
}

function Today({ post, bio }: NonNullable<Box['frame']>) {
  const { hearts } = useHearts();
  // With nothing left to follow, the way to the profile is the main button.
  const followed = Object.hasOwn(hearts, post.author.snapname);
  const screen = Math.min(useWindowDimensions().width, 480);
  const width = Math.round(screen * 0.64);
  const height = Math.round(width * 1.28);
  const rise = useSharedValue(0);
  const sway = useSharedValue(-1);
  useEffect(() => {
    rise.set(withDelay(350, withSpring(1, { damping: 13, stiffness: 90 })));
    sway.set(withRepeat(withTiming(1, { duration: 3800, easing: Easing.inOut(Easing.sin) }), -1, true));
  }, [rise, sway]);
  const frame = useAnimatedStyle(() => ({
    opacity: Math.min(1, rise.get() * 2),
    transform: [
      { perspective: 900 },
      { translateY: (1 - rise.get()) * 140 + sway.get() * 4 },
      { scale: 0.7 + rise.get() * 0.3 },
      { rotateY: `${sway.get() * 7}deg` },
    ],
  }));
  const name = displayName(post.author).toUpperCase();
  // As large as fits on one line.
  const size = Math.max(26, Math.min(64, (screen - 40) / (name.length * 0.66)));

  return (
    <View style={{ alignItems: 'center' }}>
      <View style={{ width: screen, height: height + 64, alignItems: 'center', justifyContent: 'center' }}>
        <Rays size={screen * 1.7} />
        <Sparks width={screen} height={height} />
        <Animated.View style={[{ width, height, alignItems: 'center', justifyContent: 'center' }, frame]}>
          {TILTS.map((tilt, i) => (
            <Sheet key={tilt} tilt={tilt} order={i} width={width + 20} height={height + 20} />
          ))}
          <View style={styles.media}>
            {post.kind === 'video' ? (
              <Video url={mediaUri(post.mediaUrl)!} />
            ) : (
              <Pressable onPress={() => openProfile(post.author.snapname)} style={VIDEO_FILL} accessibilityRole="link">
                <Image source={{ uri: mediaUri(post.photos[0].url) }} style={VIDEO_FILL} contentFit="cover" transition={200} accessibilityLabel={`Photo by ${post.author.snapname}`} />
              </Pressable>
            )}
          </View>
        </Animated.View>
      </View>

      <Animated.View entering={FadeInDown.delay(650).duration(450)} style={styles.person}>
        <Pressable onPress={() => openProfile(post.author.snapname)} accessibilityRole="link" style={{ alignItems: 'center' }}>
          <AppText numberOfLines={1} style={[styles.name, { fontSize: size, lineHeight: size * 1.12 }]}>{name}</AppText>
          <View style={styles.handle}>
            {post.author.isStar && <SnapStarMark size={18} />}
            <AppText style={styles.dim}>@{post.author.snapname}</AppText>
          </View>
        </Pressable>
        {!!bio && <AppText numberOfLines={2} style={styles.bio}>{bio}</AppText>}
        <View style={styles.actions}>
          <FollowButton big snapname={post.author.snapname} />
          <Pressable onPress={() => openProfile(post.author.snapname)} style={[styles.profile, followed && styles.main]} accessibilityRole="link">
            <AppText style={[styles.profileText, followed && { color: DARK }]}>See profile</AppText>
          </Pressable>
        </View>
      </Animated.View>
    </View>
  );
}

/** Plays by itself without sound. A tap turns the sound on or off. */
function Video({ url }: { url: string }) {
  const [muted, setMuted] = useState(true);
  const player = useVideoPlayer(url, (p) => {
    p.loop = true;
    p.muted = true;
  });
  useFocusEffect(
    useCallback(() => {
      player.play();
      return () => {
        try {
          player.pause();
        } catch {
          // The player is already gone when the whole screen closes.
        }
      };
    }, [player]),
  );
  const toggle = () => {
    setPlayerMuted(player, !muted);
    setMuted(!muted);
  };
  return (
    <Pressable onPress={toggle} style={VIDEO_FILL} accessibilityRole="button" accessibilityLabel={muted ? 'Turn sound on' : 'Turn sound off'}>
      <VideoView player={player} style={VIDEO_FILL} contentFit="cover" nativeControls={false} surfaceType="textureView" />
      <View style={styles.sound}>
        <Icon name={muted ? 'speaker-slash' : 'speaker-high'} size={18} color="#fff" />
      </View>
    </Pressable>
  );
}

/** Stage light that turns slowly behind the frame. */
function Rays({ size }: { size: number }) {
  const turn = useSharedValue(0);
  useEffect(() => {
    turn.set(withRepeat(withTiming(360, { duration: 60_000, easing: Easing.linear }), -1));
  }, [turn]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get()}deg` }] }));
  const count = COLORS.length * 2;
  const at = (angle: number) => `${100 + 100 * Math.cos(angle)} ${100 + 100 * Math.sin(angle)}`;
  return (
    <Animated.View style={[{ position: 'absolute', width: size, height: size }, style]} pointerEvents="none">
      <Svg width="100%" height="100%" viewBox="0 0 200 200">
        <Defs>
          {COLORS.map((color, i) => (
            <RadialGradient key={color} id={`ray${i}`} cx={100} cy={100} r={100} gradientUnits="userSpaceOnUse">
              <Stop offset="0.2" stopColor={color} stopOpacity={0.6} />
              <Stop offset="1" stopColor={color} stopOpacity={0} />
            </RadialGradient>
          ))}
        </Defs>
        {Array.from({ length: count }, (_, i) => {
          const from = (i / count) * 2 * Math.PI;
          return <Path key={i} d={`M100 100L${at(from)}L${at(from + Math.PI / count)}Z`} fill={`url(#ray${i % COLORS.length})`} />;
        })}
      </Svg>
    </Animated.View>
  );
}

const SPARKS = Array.from({ length: 12 }, (_, i) => ({ x: ((i * 37) % 100) / 100, size: 3 + (i % 3) * 2, ms: 3600 + ((i * 710) % 2600), wait: (i * 430) % 3000, color: COLORS[i % COLORS.length] }));

function Sparks({ width, height }: { width: number; height: number }) {
  return SPARKS.map((spark, i) => <Spark key={i} {...spark} left={spark.x * width} height={height} />);
}

function Spark({ left, height, size, ms, wait, color }: { left: number; height: number; size: number; ms: number; wait: number; color: string }) {
  const up = useSharedValue(0);
  useEffect(() => {
    up.set(withDelay(wait, withRepeat(withTiming(1, { duration: ms, easing: Easing.out(Easing.quad) }), -1)));
  }, [up, ms, wait]);
  const style = useAnimatedStyle(() => ({ opacity: Math.sin(up.get() * Math.PI), transform: [{ translateY: -up.get() * height }] }));
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left, bottom: 0, width: size, height: size, borderRadius: size, backgroundColor: color }, style]} />;
}

/** One of the coloured sheets behind the picture. They swing open one after another. */
function Sheet({ tilt, order, width, height }: { tilt: number; order: number; width: number; height: number }) {
  const turn = useSharedValue(0);
  useEffect(() => {
    turn.set(withDelay(700 + order * 90, withSpring(tilt, { damping: 9, stiffness: 70 })));
  }, [turn, tilt, order]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get()}deg` }] }));
  const id = `sheet${order}`;
  return (
    <Animated.View style={[{ position: 'absolute', width, height, opacity: 0.6 + order * 0.2 }, style]} pointerEvents="none">
      <Svg width="100%" height="100%" viewBox="0 0 100 128" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={id} x1="1" y1="0" x2="0.2" y2="1">
            {COLORS.map((color, i) => (
              <Stop key={color} offset={i / (COLORS.length - 1)} stopColor={color} />
            ))}
          </LinearGradient>
        </Defs>
        <Rect width="100" height="128" rx="7" fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}

function Countdown({ day, onEnd }: { day: string; onEnd: () => void }) {
  const [left, setLeft] = useState(() => timeLeft(day));
  useEffect(() => {
    const timer = setInterval(() => {
      const now = timeLeft(day);
      setLeft(now);
      if (now === 0) {
        clearInterval(timer);
        onEnd();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [day, onEnd]);
  const seconds = Math.floor(left / 1000);
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map((n) => String(n).padStart(2, '0'));
  return (
    <View style={styles.next}>
      <AppText style={styles.nextLabel}>NEXT IN THE FRAME</AppText>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {parts.map((part, i) => (
          <View key={i} style={styles.digits}>
            <AppText style={styles.digitsText}>{part}</AppText>
          </View>
        ))}
      </View>
      <AppText variant="small" style={[styles.dim, { textAlign: 'center' }]}>One active person every day. It could be you.</AppText>
    </View>
  );
}

function Past({ frames }: { frames: Frame[] }) {
  return (
    <>
      <AppText style={styles.section}>WERE IN THE FRAME</AppText>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pastRow}>
        {frames.map(({ day, post }, i) => (
          <Pressable key={day} onPress={() => openProfile(post.author.snapname)} style={styles.past} accessibilityRole="link">
            <View style={styles.pastFrame}>
              <View style={[styles.pastSheet, { backgroundColor: COLORS[i % COLORS.length] }]} />
              <Avatar user={post.author} size={76} />
            </View>
            <AppText variant="small" style={styles.white} numberOfLines={1}>{displayName(post.author).split(' ')[0]}</AppText>
            <AppText variant="caption" style={styles.dim}>{dateOf(day, { day: 'numeric', month: 'short' })}</AppText>
          </Pressable>
        ))}
      </ScrollView>
    </>
  );
}

const Note = ({ text }: { text: string }) => <AppText style={[styles.dim, { textAlign: 'center', padding: Spacing.five }]}>{text}</AppText>;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: DARK, overflow: 'hidden' },
  close: { position: 'absolute', top: 14, right: 16, width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
  titleBox: { paddingHorizontal: 20, paddingTop: 18, zIndex: 1 },
  date: { color: 'rgba(255,255,255,0.75)', fontSize: 12, lineHeight: 18, fontWeight: '700', letterSpacing: 1.6, marginBottom: 6 },
  title: { color: '#fff', fontSize: 50, lineHeight: 51, fontWeight: '900', letterSpacing: -1 },
  media: { ...VIDEO_FILL, borderRadius: 18, overflow: 'hidden', backgroundColor: '#000', borderWidth: 3, borderColor: '#fff' },
  sound: { position: 'absolute', right: 10, bottom: 10, width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
  person: { alignSelf: 'stretch', alignItems: 'center', paddingHorizontal: 20, marginTop: -26 },
  name: { color: '#fff', fontWeight: '900', letterSpacing: -0.5, textShadowColor: 'rgba(13,5,22,0.9)', textShadowOffset: { width: 0, height: 3 }, textShadowRadius: 14 },
  handle: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  bio: { color: '#fff', fontSize: 15, lineHeight: 21, textAlign: 'center', marginTop: 10 },
  actions: { flexDirection: 'row', gap: 10, alignSelf: 'stretch', marginTop: 18 },
  profile: { flex: 1, height: 54, borderRadius: 27, borderWidth: 2, borderColor: 'rgba(255,255,255,0.5)', alignItems: 'center', justifyContent: 'center' },
  main: { backgroundColor: YELLOW, borderColor: YELLOW },
  profileText: { color: '#fff', fontSize: 17, lineHeight: 22, fontWeight: '700' },
  next: { alignItems: 'center', gap: 10, marginTop: Spacing.five, paddingHorizontal: 20 },
  nextLabel: { color: YELLOW, fontSize: 12, lineHeight: 18, fontWeight: '800', letterSpacing: 1.6 },
  digits: { minWidth: 62, height: 58, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  digitsText: { color: '#fff', fontSize: 30, lineHeight: 36, fontWeight: '900', fontVariant: ['tabular-nums'] },
  section: { color: '#fff', fontSize: 12, lineHeight: 18, fontWeight: '800', letterSpacing: 1.6, marginTop: Spacing.five, marginLeft: 20 },
  pastRow: { gap: 18, paddingHorizontal: 20, paddingTop: 16 },
  past: { width: 88, alignItems: 'center', gap: 2 },
  pastFrame: { width: 88, height: 90, alignItems: 'center', justifyContent: 'center' },
  pastSheet: { position: 'absolute', width: 78, height: 78, borderRadius: 18, transform: [{ rotate: '-12deg' }] },
  white: { color: '#fff' },
  dim: { color: 'rgba(255,255,255,0.7)' },
});
