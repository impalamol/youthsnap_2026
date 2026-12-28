import { Image } from 'expo-image';
import { useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View, type ScrollView } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  interpolateColor,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { Icon } from '@/components/icon';
import { AppText } from '@/components/ui';
import { LikedOnMedia, MaxContentWidth, Radius, useTheme } from '@/constants/theme';
import { photoUri } from '@/lib/api';
import { useDataSaver } from '@/lib/data-saver';
import type { PostPhoto } from '@/lib/types';

const DOUBLE_TAP_MS = 280;
/** Several photos lie like a deck: the open one takes this much of the width, its neighbours look out from behind it. */
const CARD = 0.74;
const SIDE_SCALE = 0.86;
const SIDE_TILT = 4;
/** How far a photo moves inside its card while swiping, which gives depth. */
const DRIFT = 22;

/** Remembers this tap, and tells whether it follows another one quickly enough to be a double tap. */
function isSecondTap(last: { current: number }) {
  const now = Date.now();
  const second = now - last.current < DOUBLE_TAP_MS;
  last.current = second ? 0 : now;
  return second;
}

/** Tall and very wide photos are cropped to these shapes so one post never fills the whole feed. */
const clampAspect = (aspect: number) => Math.min(1.91, Math.max(0.8, aspect));

/** One photo runs edge to edge; several are a deck to swipe through. Double-tap likes, with a heart that pops over the photo. */
export function PhotoCarousel({
  photos,
  label,
  onDoubleTap,
  children,
}: {
  photos: PostPhoto[];
  label: string;
  onDoubleTap: () => void;
  /** Laid over the photos; stays in place while they swipe. */
  children?: ReactNode;
}) {
  const t = useTheme();
  const window = useWindowDimensions();
  const [measured, setMeasured] = useState(0);
  const width = measured || Math.min(window.width, MaxContentWidth);
  const many = photos.length > 1;
  const card = many ? Math.round(width * CARD) : width;
  const side = (width - card) / 2;
  const height = card / clampAspect(photos[0].aspect);
  const [index, setIndex] = useState(0);
  const [seen, setSeen] = useState(0);
  const show = (i: number) => {
    setIndex(i);
    setSeen((s) => Math.max(s, i));
  };
  const scroller = useRef<ScrollView>(null);

  /** Where the swipe is, counted in photos: 1.5 is halfway between the second and the third. */
  const place = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    place.set(e.contentOffset.x / card);
  }, [card]);
  const last = photos.length - 1;
  useAnimatedReaction(
    () => Math.min(last, Math.max(0, Math.round(place.get()))),
    (now, before) => {
      if (before !== null && now !== before) scheduleOnRN(show, now);
    },
    [last],
  );

  const lastTap = useRef(0);
  const saver = useDataSaver();

  const heart = useSharedValue(0);
  const heartStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, heart.get()), transform: [{ scale: heart.get() }] }));

  const onPress = (i: number) => {
    if (i !== index) return scroller.current?.scrollTo({ x: i * card, animated: true });
    if (isSecondTap(lastTap)) {
      heart.set(withSequence(withSpring(1, { damping: 9, stiffness: 220 }), withDelay(350, withTiming(0, { duration: 180 }))));
      onDoubleTap();
    }
  };

  return (
    <View style={{ width: '100%' }} onLayout={(e) => setMeasured(e.nativeEvent.layout.width)}>
      {!many && (
        // Needs no measuring and no scrolling: always exactly as wide as the post.
        <Pressable onPress={() => onPress(0)} accessibilityHint="Double tap to like" style={{ width: '100%', aspectRatio: clampAspect(photos[0].aspect), backgroundColor: t.surface }}>
          <Image source={{ uri: photoUri(photos[0].url, 'screen')! }} style={styles.full} contentFit="cover" transition={200} accessibilityLabel={label} />
        </Pressable>
      )}
      {many && <Animated.ScrollView
        ref={scroller}
        horizontal
        snapToInterval={card}
        disableIntervalMomentum
        decelerationRate="fast"
        nestedScrollEnabled
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={onScroll}
        contentContainerStyle={{ paddingHorizontal: side }}
        style={{ height }}>
        {photos.map((photo, i) => (
          <Card
            key={photo.url + i}
            // Loaded when it is next, and kept from then on.
            uri={i <= seen + (saver ? 0 : 1) ? photoUri(photo.url, 'screen')! : null}
            at={i}
            place={place}
            width={card}
            height={height}
            // The neighbours end just inside the edge of the post.
            tuck={width / 2 - 6 - (card * SIDE_SCALE) / 2}
            label={`${label}, ${i + 1} of ${photos.length}`}
            hint={i === index ? 'Double tap to like' : 'Shows this photo'}
            onPress={() => onPress(i)}
          />
        ))}
      </Animated.ScrollView>}

      <Animated.View style={[styles.heart, heartStyle]} pointerEvents="none">
        <Icon name="heart-fill" size={96} color={LikedOnMedia} />
      </Animated.View>

      <View style={[styles.over, { height, left: side, right: side }]} pointerEvents="box-none">
        {children}
      </View>

      {many && (
        <>
          <View style={[styles.counter, { left: side + 12 }]} pointerEvents="none">
            <AppText variant="caption" style={{ color: '#fff' }}>
              {index + 1}/{photos.length}
            </AppText>
          </View>
          <View style={styles.dots}>
            {photos.map((photo, i) => (
              <Dot key={photo.url + i} at={i} place={place} on={t.primary} off={t.border} />
            ))}
          </View>
        </>
      )}
    </View>
  );
}

function Card({
  uri,
  at,
  place,
  width,
  height,
  tuck,
  label,
  hint,
  onPress,
}: {
  uri: string | null;
  at: number;
  place: SharedValue<number>;
  width: number;
  height: number;
  /** How far a neighbour's middle is from the open photo's middle. */
  tuck: number;
  label: string;
  hint: string;
  onPress: () => void;
}) {
  const t = useTheme();
  const card = useAnimatedStyle(() => {
    const from = at - place.get();
    const near = Math.min(1, Math.max(-1, from));
    const away = Math.abs(from);
    // Halfway through a swipe the two cards lie side by side, so they can change places without a jump.
    const spread = Math.sin(Math.PI * near) * Math.max(0, width * 0.47 - tuck / 2);
    return {
      zIndex: 100 - Math.round(away * 10),
      opacity: interpolate(away, [1, 2], [1, 0], Extrapolation.CLAMP),
      transform: [
        { translateX: near * tuck + spread - from * width },
        { scale: interpolate(away, [0, 1], [1, SIDE_SCALE], Extrapolation.CLAMP) },
        { rotate: `${near * SIDE_TILT}deg` },
      ],
    };
  });
  const shade = useAnimatedStyle(() => ({ opacity: interpolate(Math.abs(place.get() - at), [0, 1], [0, 0.35], Extrapolation.CLAMP) }));
  const photo = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(place.get() - at, [-1, 0, 1], [-DRIFT, 0, DRIFT], Extrapolation.CLAMP) }],
  }));
  const press = { onPress, accessibilityHint: hint };
  return (
    <Animated.View style={[{ width, height }, card]}>
      <Pressable {...press} style={[styles.card, { borderColor: t.surface, backgroundColor: t.surfaceStrong }]}>
        {/* Wider than the card, so its edges never show while it drifts. */}
        <Animated.View style={[{ width: width + 2 * DRIFT, height, marginLeft: -DRIFT }, photo]}>
          <Image source={uri ? { uri } : null} style={{ flex: 1 }} contentFit="cover" transition={200} accessibilityLabel={label} />
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: t.surface }, shade]} pointerEvents="none" />
      </Pressable>
    </Animated.View>
  );
}

function Dot({ at, place, on, off }: { at: number; place: SharedValue<number>; on: string; off: string }) {
  const style = useAnimatedStyle(() => {
    const near = interpolate(Math.abs(place.get() - at), [0, 1], [1, 0], Extrapolation.CLAMP);
    return { width: 6 + near * 14, backgroundColor: interpolateColor(near, [0, 1], [off, on]) };
  });
  return <Animated.View style={[styles.dot, style]} />;
}

const styles = StyleSheet.create({
  full: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  card: { flex: 1, borderRadius: 22, borderWidth: 3, overflow: 'hidden' },
  heart: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  over: { position: 'absolute', top: 0 },
  // On the left: the right corner is for medals.
  counter: { position: 'absolute', top: 12, backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.pill },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 5, paddingTop: 10 },
  dot: { height: 6, borderRadius: 3 },
});
