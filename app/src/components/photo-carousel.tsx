import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  interpolate,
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
import { LikedOnMedia, MaxContentWidth, Radius, Spacing, useTheme } from '@/constants/theme';
import { mediaUri } from '@/lib/api';
import type { PostPhoto } from '@/lib/types';

const DOUBLE_TAP_MS = 280;
/** With several photos, each takes this much of the width, so its neighbours peek out behind it. */
const SLIDE = 0.76;
/** Space above and below for the tilted corners. */
const TILT_ROOM = 14;

/** Tall and very wide photos are cropped to these shapes so one post never fills the whole feed. */
const clampAspect = (aspect: number) => Math.min(1.91, Math.max(0.8, aspect));

/** One photo, or a tilted stack to swipe through. Double-tap likes, with a heart that pops over the photo. */
export function PhotoCarousel({ photos, label, onDoubleTap }: { photos: PostPhoto[]; label: string; onDoubleTap: () => void }) {
  const t = useTheme();
  const window = useWindowDimensions();
  const [measured, setMeasured] = useState(0);
  const width = measured || Math.min(window.width, MaxContentWidth);
  const many = photos.length > 1;
  const slide = many ? Math.round(width * SLIDE) : width;
  const height = slide / clampAspect(photos[0].aspect);
  const [index, setIndex] = useState(0);
  const lastTap = useRef(0);

  const scroll = useSharedValue(0);
  const shown = useSharedValue(0);
  const last = photos.length - 1;
  const onScroll = useAnimatedScrollHandler((e) => {
    scroll.set(e.contentOffset.x);
    const next = Math.min(last, Math.max(0, Math.round(e.contentOffset.x / slide)));
    if (next !== shown.get()) {
      shown.set(next);
      scheduleOnRN(setIndex, next);
    }
  });

  const heart = useSharedValue(0);
  const heartStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, heart.get()), transform: [{ scale: heart.get() }] }));

  const onPress = () => {
    const now = Date.now();
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0;
      heart.set(withSequence(withSpring(1, { damping: 9, stiffness: 220 }), withDelay(350, withTiming(0, { duration: 180 }))));
      onDoubleTap();
    } else {
      lastTap.current = now;
    }
  };

  return (
    // Several photos run to the edges of the card, past its padding.
    <View style={many && styles.wide} onLayout={(e) => setMeasured(e.nativeEvent.layout.width)}>
      <Animated.ScrollView
        horizontal
        nestedScrollEnabled
        scrollEnabled={many}
        snapToInterval={slide}
        disableIntervalMomentum
        decelerationRate="fast"
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={onScroll}
        style={{ height: height + (many ? TILT_ROOM * 2 : 0) }}
        contentContainerStyle={{ paddingHorizontal: (width - slide) / 2, alignItems: 'center' }}>
        {photos.map((photo, i) => (
          <Slide key={photo.url + i} position={i} slide={slide} scroll={scroll}>
            <Pressable onPress={onPress} accessibilityHint="Double tap to like">
              <Image
                source={{ uri: mediaUri(photo.url) }}
                style={{ width: slide, height, borderRadius: Radius.lg, backgroundColor: t.surfaceStrong }}
                contentFit="cover"
                transition={200}
                accessibilityLabel={many ? `${label}, ${i + 1} of ${photos.length}` : label}
              />
            </Pressable>
          </Slide>
        ))}
      </Animated.ScrollView>

      <Animated.View style={[styles.heart, heartStyle]} pointerEvents="none">
        <Icon name="heart-fill" size={96} color={LikedOnMedia} />
      </Animated.View>

      {many && (
        <View style={styles.dots}>
          {photos.map((photo, i) => (
            <View key={photo.url + i} style={[styles.dot, { backgroundColor: i === index ? t.primary : t.border }, i === index && styles.current]} />
          ))}
          <AppText variant="caption" style={styles.counter}>
            {index + 1}/{photos.length}
          </AppText>
        </View>
      )}
    </View>
  );
}

/** Straight and in front in the middle; tilted, smaller and tucked behind at the sides. */
function Slide({ position, slide, scroll, children }: { position: number; slide: number; scroll: SharedValue<number>; children: React.ReactNode }) {
  const style = useAnimatedStyle(() => {
    const away = Math.max(-1, Math.min(1, position - scroll.get() / slide));
    return {
      zIndex: Math.abs(away) < 0.5 ? 2 : 1,
      transform: [
        { translateX: interpolate(away, [-1, 0, 1], [slide * 0.17, 0, -slide * 0.17]) },
        { rotate: `${away * 6}deg` },
        { scale: interpolate(Math.abs(away), [0, 1], [1, 0.84]) },
      ],
    };
  });
  return <Animated.View style={style}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  heart: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', zIndex: 3 },
  wide: { marginHorizontal: -Spacing.three },
  counter: { position: 'absolute', right: Spacing.three },
  dots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 5, minHeight: 18 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  current: { width: 18 },
});
