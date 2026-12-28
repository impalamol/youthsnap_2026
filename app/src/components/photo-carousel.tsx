import { Image } from 'expo-image';
import { useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated';

import { Icon } from '@/components/icon';
import { AppText } from '@/components/ui';
import { LikedOnMedia, MaxContentWidth, Radius, useTheme } from '@/constants/theme';
import { mediaUri } from '@/lib/api';
import type { PostPhoto } from '@/lib/types';

const DOUBLE_TAP_MS = 280;

/** Tall and very wide photos are cropped to these shapes so one post never fills the whole feed. */
const clampAspect = (aspect: number) => Math.min(1.91, Math.max(0.8, aspect));

/** Swipeable photos with dots. Double-tap likes, with a heart that pops over the photo. */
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
  const height = width / clampAspect(photos[0].aspect);
  const [index, setIndex] = useState(0);
  const lastTap = useRef(0);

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
    <View style={{ width: '100%' }} onLayout={(e) => setMeasured(e.nativeEvent.layout.width)}>
      <ScrollView
        horizontal
        pagingEnabled
        nestedScrollEnabled
        scrollEnabled={photos.length > 1}
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={32}
        onScroll={(e) => setIndex(Math.min(photos.length - 1, Math.max(0, Math.round(e.nativeEvent.contentOffset.x / width))))}
        style={{ height, backgroundColor: t.surface }}>
        {photos.map((photo, i) => (
          <Pressable key={photo.url + i} onPress={onPress} accessibilityHint="Double tap to like">
            <Image
              source={{ uri: mediaUri(photo.url) }}
              style={{ width, height }}
              contentFit="cover"
              transition={200}
              accessibilityLabel={photos.length > 1 ? `${label}, ${i + 1} of ${photos.length}` : label}
            />
          </Pressable>
        ))}
      </ScrollView>

      <Animated.View style={[styles.heart, heartStyle]} pointerEvents="none">
        <Icon name="heart-fill" size={96} color={LikedOnMedia} />
      </Animated.View>

      <View style={[styles.over, { height }]} pointerEvents="box-none">
        {children}
      </View>

      {photos.length > 1 && (
        <>
          <View style={styles.counter} pointerEvents="none">
            <AppText variant="caption" style={{ color: '#fff' }}>
              {index + 1}/{photos.length}
            </AppText>
          </View>
          <View style={styles.dots}>
            {photos.map((photo, i) => (
              <View key={photo.url + i} style={[styles.dot, { backgroundColor: i === index ? t.primary : t.border }]} />
            ))}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  heart: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  over: { position: 'absolute', top: 0, left: 0, right: 0 },
  // On the left: the right corner is for medals.
  counter: { position: 'absolute', top: 12, left: 12, backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.pill },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 5, paddingTop: 10 },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
