import { Image } from 'expo-image';
import { router, Stack, useFocusEffect } from 'expo-router';
import { useIsFocused } from 'expo-router/react-navigation';
import { StatusBar } from 'expo-status-bar';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, useAnimatedStyle, useSharedValue, withDelay, withSpring } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GOLD_TEXT, GoldStar, NIGHT, RainbowFill, RainbowSpark, Shade, Spotlights, Twinkle } from '@/components/fame-stage';
import { Icon } from '@/components/icon';
import { FollowButton } from '@/components/person-name';
import { useCountUp, useGrow } from '@/components/motion';
import { AppText, Loading } from '@/components/ui';
import { useTheme } from '@/constants/theme';
import { get, mediaUri } from '@/lib/api';
import { compact, displayName } from '@/lib/format';
import type { Author, Post } from '@/lib/types';
import { VIDEO_FILL } from '@/lib/video';
import { goBack } from '@/lib/nav';

interface Frame {
  day: string;
  user: Author;
  bio: string | null;
  /** The profile picture without its background, when it shows one clear person. */
  cutout: string | null;
  /** Their most liked and viewed photos and videos, best first. */
  posts: Post[];
}
interface Box {
  day: string;
  frame: Frame | null;
  past: Frame[];
}

const LILAC = '#DDB0FF';
const INK = '#1B0630';

/** Space around the glass card, and inside it. */
const SIDE = 12;
const INSIDE = 16;
const CARD_GAP = 8;
/** How far the glass card lies over the picture. */
const OVERLAP = 44;

const initials = (name: string) => name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const dateOf = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' });
/** How long until it is midnight in India, when the next person comes. */
const timeLeft = (day: string) => Math.max(0, Date.parse(`${day}T00:00:00+05:30`) + 24 * 60 * 60_000 - Date.now());

/** FameBox: one active person a day, in a glowing frame. Swipe for the days before. */
export default function FameBoxScreen() {
  const focused = useIsFocused();
  const [box, setBox] = useState<Box | null>(null);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(0);
  const [size, setSize] = useState({ width: 0, height: 0 });

  const load = useCallback(() => {
    get<Box>('/famebox').then(setBox).catch(() => setFailed(true));
  }, []);
  useFocusEffect(load);

  const frames = box ? [...(box.frame ? [box.frame] : []), ...box.past] : [];

  return (
    <SafeAreaView style={styles.screen}>
      <Stack.Screen options={{ headerShown: false }} />
      <StatusBar style="light" />
      <Spotlights />
      <View style={styles.top}>
        <RainbowSpark size={26} />
        <AppText style={styles.brand} accessibilityRole="header">FameBox</AppText>
        <View style={{ flex: 1 }} />
        {box && <NextIn day={box.day} onEnd={load} />}
        <Pressable
          onPress={() => (router.canGoBack() ? goBack() : router.replace('/'))}
          hitSlop={12}
          style={styles.close}
          accessibilityRole="button"
          accessibilityLabel="Close">
          <Icon name="x" size={20} color="#fff" />
        </Pressable>
      </View>

      <View style={{ flex: 1 }} onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
        {!box && !failed && <Loading />}
        {(failed || (box && frames.length === 0)) && (
          <View style={styles.note}>
            <Icon name="sparkle-fill" size={44} color={LILAC} />
            <AppText style={styles.noteText}>
              {failed ? 'FameBox couldn’t be opened. Please try again.' : 'This frame is waiting for someone. Post, comment and like from a public account, and tomorrow it could be you.'}
            </AppText>
          </View>
        )}
        {size.width > 0 && frames.length > 0 && (
          <FlatList
            data={frames}
            keyExtractor={(f) => f.day}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            getItemLayout={(_, index) => ({ length: size.width, offset: size.width * index, index })}
            initialNumToRender={1}
            windowSize={3}
            extraData={[active, focused]}
            scrollEventThrottle={32}
            onScroll={(e) => setActive(Math.round(e.nativeEvent.contentOffset.x / size.width))}
            renderItem={({ item, index }) => <Person {...item} today={item.day === box!.day} size={size} active={focused && index === active} />}
          />
        )}
      </View>

      {frames.length > 1 && (
        <View style={styles.dots}>
          {frames.map((f, i) => (
            <View key={f.day} style={[styles.dot, i === active && styles.dotOn]} />
          ))}
        </View>
      )}
    </SafeAreaView>
  );
}

function Person({ day, user: author, bio, cutout, posts, today, size, active }: Frame & { today: boolean; size: { width: number; height: number }; active: boolean }) {
  const name = displayName(author);
  const wide = Math.min(size.width - 2 * SIDE, 480);
  const card = Math.floor((wide - 2 * INSIDE - 2 * CARD_GAP) / 3);
  const openProfile = () => router.push({ pathname: '/user/[snapname]', params: { snapname: author.snapname } });
  const share = () => {
    Share.share({ message: `${name} (@${author.snapname}) is in the FameBox on YouthSnap!` }).catch(() => {});
  };

  const rise = useSharedValue(0);
  useEffect(() => {
    rise.set(withDelay(150, withSpring(1, { damping: 14, stiffness: 80 })));
  }, [rise]);
  const frame = useAnimatedStyle(() => ({ opacity: Math.min(1, rise.get() * 1.5), transform: [{ translateY: (1 - rise.get()) * 60 }] }));

  return (
    <ScrollView style={size} contentContainerStyle={styles.page} showsVerticalScrollIndicator={false}>
      {/* The picture takes all the height that the card leaves free. */}
      <View style={[styles.stage, { width: wide }]}>
        {cutout ? (
          <>
            <Animated.View entering={FadeIn.duration(500)} style={[styles.frame, styles.frameBehind]} />
            {/* The person stands in front of the frame. */}
            <Animated.View style={[VIDEO_FILL, frame]}>
              <Pressable onPress={openProfile} style={{ flex: 1 }} accessibilityRole="link" accessibilityLabel={`Open the profile of ${name}`}>
                <Image source={{ uri: mediaUri(cutout) }} style={VIDEO_FILL} contentFit="contain" contentPosition="bottom" transition={300} />
              </Pressable>
            </Animated.View>
          </>
        ) : (
          <Animated.View style={[styles.frame, frame]}>
            <Pressable onPress={openProfile} style={styles.face} accessibilityRole="link" accessibilityLabel={`Open the profile of ${name}`}>
              {author.avatarUrl ? <Image source={{ uri: mediaUri(author.avatarUrl) }} style={VIDEO_FILL} contentFit="cover" transition={300} /> : <AppText style={styles.initials}>{initials(author.name)}</AppText>}
              <Shade from={0.6} color={NIGHT} />
            </Pressable>
          </Animated.View>
        )}
        <Twinkle size={20} left="0%" top="12%" />
        <Twinkle size={18} left="95%" top="30%" wait={700} />
        <Twinkle size={18} left="94%" top="66%" wait={1200} />
      </View>

      <Animated.View entering={FadeInDown.delay(300).duration(500)} style={[styles.glass, { width: wide }]}>
        <View style={styles.star} pointerEvents="none">
          <GoldStar size={54} />
        </View>
        <View style={styles.person}>
          <View style={{ flex: 1 }}>
            <AppText numberOfLines={2} style={styles.name}>{name}</AppText>
            <AppText numberOfLines={1} style={styles.snapname}>@{author.snapname}</AppText>
          </View>
          <Pressable onPress={share} hitSlop={8} style={styles.share} accessibilityRole="button" accessibilityLabel={`Share ${name}`}>
            <Icon name="paper-plane-tilt" size={19} color={INK} />
          </Pressable>
        </View>
        {!!bio && <AppText numberOfLines={1} style={styles.bio}>{bio.split('\n')[0]}</AppText>}
        {!today && <AppText style={styles.date}>In the FameBox on {dateOf(day)}</AppText>}

        {posts.length > 0 && (
          <>
            <View style={styles.bestRow}>
              <AppText style={styles.bestTitle}>Top posts</AppText>
              <Pressable onPress={openProfile} hitSlop={12} style={styles.all} accessibilityRole="link">
                <AppText style={styles.allText}>View all</AppText>
                <Icon name="arrow-up-right" size={14} color="#fff" />
              </Pressable>
            </View>
            <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false} snapToInterval={card + CARD_GAP} decelerationRate="fast" contentContainerStyle={styles.cards}>
              {posts.map((p) => (
                <PostCard key={p.id} post={p} near={active} width={card} />
              ))}
            </ScrollView>
          </>
        )}

        <View style={styles.actions}>
          <FollowButton big snapname={author.snapname} />
          <Pressable onPress={openProfile} style={({ pressed }) => [styles.profile, pressed && { opacity: 0.85 }]} accessibilityRole="link">
            <RainbowFill />
            <AppText style={styles.profileText}>See profile</AppText>
            <Icon name="arrow-up-right" size={18} color={INK} />
          </Pressable>
        </View>
      </Animated.View>
    </ScrollView>
  );
}

/** One of their best posts. `near` is false while another person is on screen, so their videos aren't loaded. */
function PostCard({ post, near, width }: { post: Post; near: boolean; width: number }) {
  const isVideo = post.kind === 'video';
  const t = useTheme();
  const grow = useGrow();
  const card = useRef<View>(null);
  const views = useCountUp(post.views ?? 0);
  const likes = useCountUp(post.likes);
  return (
    <Pressable
      ref={card}
      onPress={() =>
        grow(card.current, { from: '#2A0F4A', to: t.background, corner: 16, image: isVideo ? undefined : mediaUri(post.photos[0].url) }, () =>
          router.push({ pathname: '/post/[id]', params: { id: post.id, grown: '1' } }),
        )
      }
      accessibilityRole="link"
      accessibilityLabel={`${isVideo ? 'Video' : 'Photo'}, ${post.likes} likes`}
      style={({ pressed }) => [styles.card, { width, height: Math.round(width * 1.22) }, pressed && { opacity: 0.8 }]}>
      {!isVideo ? <Image source={{ uri: mediaUri(post.photos[0].url) }} style={VIDEO_FILL} contentFit="cover" transition={200} /> : near && <StillVideo url={mediaUri(post.mediaUrl)!} />}
      <Shade />
      <View style={styles.numbers}>
        {(isVideo || post.views !== null) && (
          <View style={styles.count}>
            <Icon name={isVideo ? 'play-fill' : 'eye'} size={12} color="#fff" />
            {post.views !== null && <AppText style={styles.number} maxFontSizeMultiplier={1.1}>{compact(views)}</AppText>}
          </View>
        )}
        <View style={styles.count}>
          <Icon name="heart" size={12} color="#fff" />
          <AppText style={styles.number} maxFontSizeMultiplier={1.1}>{compact(likes)}</AppText>
        </View>
      </View>
    </Pressable>
  );
}

/** The first picture of a video, not playing. */
function StillVideo({ url }: { url: string }) {
  const player = useVideoPlayer(url, (p) => {
    p.muted = true;
    p.currentTime = 1;
  });
  // Wide films have black bars inside the video itself. Zoomed in, they fall outside the card.
  return (
    <View style={[VIDEO_FILL, { transform: [{ scale: 1.36 }] }]}>
      <VideoView player={player} style={VIDEO_FILL} contentFit="cover" nativeControls={false} surfaceType="textureView" />
    </View>
  );
}

function NextIn({ day, onEnd }: { day: string; onEnd: () => void }) {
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
  const minutes = Math.ceil(left / 60_000);
  return (
    <View style={styles.nextRow}>
      <Icon name="clock" size={14} color="#fff" />
      <AppText style={styles.next}>Next in {minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: NIGHT, overflow: 'hidden' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, height: 60 },
  brand: { color: '#fff', fontSize: 19, lineHeight: 26, fontWeight: '700' },
  nextRow: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: 17, borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)', backgroundColor: 'rgba(20,6,30,0.45)' },
  close: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)', backgroundColor: 'rgba(20,6,30,0.45)' },
  page: { flexGrow: 1, alignItems: 'center', paddingTop: 10 },
  stage: { flexGrow: 1, minHeight: 250 },
  frame: { position: 'absolute', top: 0, bottom: 0, left: 24, right: 24, borderRadius: 36, borderWidth: 2, borderColor: '#FFD873', boxShadow: '0 0 26px 2px rgba(255,170,40,0.7)' },
  frameBehind: { top: 52, backgroundColor: 'rgba(120,50,190,0.35)' },
  face: { flex: 1, borderRadius: 34, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: '#3A1266' },
  initials: { color: LILAC, fontSize: 92, lineHeight: 116, fontWeight: '800', marginBottom: OVERLAP },
  glass: { marginTop: -OVERLAP, borderRadius: 30, borderWidth: 1, borderColor: 'rgba(255,190,230,0.5)', backgroundColor: 'rgba(38,18,46,0.98)', paddingVertical: 20 },
  star: { position: 'absolute', top: -29, alignSelf: 'center' },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: INSIDE },
  name: { color: '#fff', fontSize: 27, lineHeight: 33, fontWeight: '700' },
  snapname: { color: LILAC, fontSize: 14, lineHeight: 20 },
  share: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  bio: { color: '#fff', fontSize: 14, lineHeight: 20, marginTop: 6, paddingHorizontal: INSIDE },
  date: { color: GOLD_TEXT, fontSize: 13, lineHeight: 18, marginTop: 4, paddingHorizontal: INSIDE },
  bestRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, marginBottom: 10, paddingHorizontal: INSIDE },
  bestTitle: { color: '#fff', fontSize: 16, lineHeight: 22, fontWeight: '600' },
  all: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  allText: { color: '#fff', fontSize: 13, lineHeight: 18 },
  cards: { gap: CARD_GAP, paddingHorizontal: INSIDE },
  card: { borderRadius: 16, overflow: 'hidden', backgroundColor: '#2A0F4A' },
  // Across the whole card, so numbers like 99.9K fit beside each other.
  numbers: { position: 'absolute', left: 4, right: 4, bottom: 7, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' },
  count: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  number: { color: '#fff', fontSize: 11, lineHeight: 15, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 18, paddingHorizontal: INSIDE },
  profile: { flex: 1, height: 46, borderRadius: 23, overflow: 'hidden', flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  profileText: { color: INK, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, paddingVertical: 12 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.35)' },
  dotOn: { width: 20, backgroundColor: GOLD_TEXT },
  next: { color: '#fff', fontSize: 13, lineHeight: 18 },
  note: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 28, padding: 36 },
  noteText: { color: '#fff', fontSize: 18, lineHeight: 27, textAlign: 'center' },
});
