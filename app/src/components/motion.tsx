import { createContext, use, useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, FadeInDown, interpolate, interpolateColor, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

/** The app's shared motion. All of it stands still for people who turned animations off on their phone. */

interface Card {
  x: number;
  y: number;
  width: number;
  height: number;
  corner: number;
  from: string;
  to: string;
}
type Grow = (card: View | null, look: { from: string; to: string; corner: number }, open: () => void) => void;

const GrowContext = createContext<Grow>((_card, _look, open) => open());
/** Lets a tapped card grow until it fills the screen and becomes the next page. `to` is that page's background. */
export const useGrow = () => use(GrowContext);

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
        {card && <Animated.View pointerEvents="none" style={[styles.cover, style]} />}
      </View>
    </GrowContext>
  );
}

/** Comes up from below. Give the parts of a page the numbers 0, 1, 2 … and they arrive one after another. */
export function Rise({ i = 0, style, children }: { i?: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return (
    <Animated.View entering={FadeInDown.delay(80 + i * 80).duration(460).easing(Easing.out(Easing.cubic))} style={style}>
      {children}
    </Animated.View>
  );
}

/** A number that counts up to its value when it first appears. */
export function useCountUp(value: number, ms = 800) {
  const still = useReducedMotion();
  const [part, setPart] = useState(0);
  useEffect(() => {
    if (still) return;
    const start = Date.now();
    const timer = setInterval(() => {
      const p = Math.min(1, (Date.now() - start) / ms);
      setPart(1 - (1 - p) ** 3);
      if (p === 1) clearInterval(timer);
    }, 40);
    return () => clearInterval(timer);
  }, [still, ms]);
  return still ? value : Math.round(value * part);
}

const styles = StyleSheet.create({ cover: { position: 'absolute', overflow: 'hidden' } });
