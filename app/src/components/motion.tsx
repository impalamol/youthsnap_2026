import { Image } from 'expo-image';
import { createContext, use, useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, FadeInDown, interpolate, interpolateColor, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated';

/** The app's shared motion. All of it stands still for people who turned animations off on their phone. */

interface Card {
  x: number;
  y: number;
  width: number;
  height: number;
  corner: number;
  from: string;
  to: string;
  image?: string;
}
type Look = Pick<Card, 'corner' | 'from' | 'to' | 'image'>;
type Grow = (card: View | null, look: Look, open: () => void) => void;

const GrowContext = createContext<Grow>((_card, _look, open) => open());
/**
 * Lets a tapped card grow until it fills the screen and becomes the next page. `to` is that page's background, `image`
 * a picture that grows with it. Give the page the parameter `grown: '1'`, so it doesn't slide in as well (see `grownPage`).
 */
export const useGrow = () => use(GrowContext);

/** Screen options for pages that a card can grow into, but that also open in the usual way. */
export const grownPage =
  (options: { title: string }) =>
  ({ route }: { route: { params?: object } }) => ({ ...options, ...(route.params && 'grown' in route.params && { animation: 'fade' as const }) });

const GROW_MS = 420;

export function GrowProvider({ children }: { children: ReactNode }) {
  const root = useRef<View>(null);
  const busy = useRef(false);
  const still = useReducedMotion();
  const [card, setCard] = useState<Card | null>(null);
  const [screen, setScreen] = useState({ width: 0, height: 0 });
  const grown = useSharedValue(0);
  const cover = useSharedValue(1);

  const grow: Grow = (view, look, open) => {
    if (busy.current) return; // a second tap while it grows
    if (still || !view || !root.current) return open();
    busy.current = true;
    root.current.measureInWindow((left, top) =>
      view.measureInWindow((x, y, width, height) => {
        grown.set(0);
        cover.set(1);
        setCard({ x: x - left, y: y - top, width, height, ...look });
        grown.set(withTiming(1, { duration: GROW_MS, easing: Easing.bezier(0.32, 0, 0.1, 1) }));
        // The next page opens underneath, then the cover fades.
        setTimeout(open, GROW_MS - 60);
        cover.set(withDelay(GROW_MS + 140, withTiming(0, { duration: 240 })));
        setTimeout(() => {
          setCard(null);
          busy.current = false;
        }, GROW_MS + 400);
      }),
    );
  };

  const style = useAnimatedStyle(() => {
    if (!card) return { opacity: 0 };
    const p = grown.get();
    return {
      opacity: cover.get(),
      left: interpolate(p, [0, 1], [card.x, 0]),
      top: interpolate(p, [0, 1], [card.y, 0]),
      width: interpolate(p, [0, 1], [card.width, screen.width]),
      height: interpolate(p, [0, 1], [card.height, screen.height]),
      borderRadius: interpolate(p, [0, 0.7, 1], [card.corner, card.corner, 0]),
      backgroundColor: interpolateColor(p, [0, 0.35, 1], [card.from, card.from, card.to]),
    };
  });

  return (
    <GrowContext value={grow}>
      <View ref={root} collapsable={false} style={{ flex: 1 }} onLayout={(e) => setScreen({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
        {children}
        {card && (
          <Animated.View pointerEvents="none" style={[styles.cover, style]}>
            {card.image && <Image source={{ uri: card.image }} style={StyleSheet.absoluteFill} contentFit="cover" />}
          </Animated.View>
        )}
      </View>
    </GrowContext>
  );
}

/**
 * Comes up from below. Give the parts of a page the numbers 0, 1, 2 … and they arrive one after another. Rows of a list
 * are made anew while scrolling: pass `still` once the list has been on screen for a moment (see `useSettled`).
 */
export function Rise({ i = 0, still, style, children }: { i?: number; still?: boolean; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return (
    <Animated.View entering={still ? undefined : FadeInDown.delay(60 + i * 70).duration(440).easing(Easing.out(Easing.cubic))} style={style}>
      {children}
    </Animated.View>
  );
}

/** Turns true shortly after a list first has something to show. */
export function useSettled(ready: boolean) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => setSettled(true), 1000);
    return () => clearTimeout(timer);
  }, [ready]);
  return settled;
}

/** Jumps a little when `on` becomes true, for a like. */
export function Pop({ on, children }: { on: boolean; children: ReactNode }) {
  const size = useSharedValue(1);
  const before = useRef(on);
  useEffect(() => {
    if (on && !before.current) size.set(withSequence(withTiming(1.4, { duration: 110 }), withSpring(1, { damping: 7, stiffness: 260 })));
    before.current = on;
  }, [on, size]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: size.get() }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

/** A number that counts up to its value when it first appears, unless `on` is false. */
export function useCountUp(value: number, on = true) {
  const reduced = useReducedMotion();
  const still = reduced || !on;
  const [part, setPart] = useState(0);
  useEffect(() => {
    if (still) return;
    const start = Date.now();
    const timer = setInterval(() => {
      const p = Math.min(1, (Date.now() - start) / 800);
      setPart(1 - (1 - p) ** 3);
      if (p === 1) clearInterval(timer);
    }, 40);
    return () => clearInterval(timer);
  }, [still]);
  return still ? value : Math.round(value * part);
}

const styles = StyleSheet.create({ cover: { position: 'absolute', overflow: 'hidden' } });
