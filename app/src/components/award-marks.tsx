import { router } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

import { AWARD_LABELS } from '@/components/award-badge';
import type { AwardKind } from '@/lib/types';

type MedalKind = Exclude<AwardKind, 'viral'>;

/** Bronze for a day, silver for a week, gold for a month, diamond for a year. */
const METALS: Record<MedalKind, { rim: string; face: string; star: string }> = {
  day: { rim: '#A8622A', face: '#D9935A', star: '#FFE3C8' },
  week: { rim: '#8C98A4', face: '#CBD3DB', star: '#FFFFFF' },
  month: { rim: '#C98A00', face: '#FFC83D', star: '#FFF6D6' },
  year: { rim: '#1B8FD6', face: '#8FDCFF', star: '#FFFFFF' },
};

/** The medal a post won, without words. Tapping it opens the winners. */
export function Medal({ kind, size = 46, style }: { kind: MedalKind; size?: number; style?: StyleProp<ViewStyle> }) {
  const metal = METALS[kind];
  return (
    <Pressable onPress={() => router.push('/trending')} hitSlop={4} style={style} accessibilityRole="button" accessibilityLabel={spoken(kind)}>
      <Svg width={size} height={size * 1.25} viewBox="0 0 48 60">
        <Path d="M10 1h12l7 24-10 4z" fill="#0B76E0" />
        <Path d="M38 1H26l-7 24 10 4z" fill="#4DB5FF" />
        <Circle cx={24} cy={40} r={19} fill="#fff" />
        <Circle cx={24} cy={40} r={17.5} fill={metal.rim} />
        <Circle cx={24} cy={40} r={14} fill={metal.face} />
        <Path d="M24 30.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5-5.9-3.1-5.9 3.1 1.2-6.5-4.8-4.6 6.6-.9z" fill={metal.star} />
      </Svg>
    </Pressable>
  );
}

const FLAMES = [
  { color: '#FF3D1F', d: 'M25 2c3 9 15 15 15 31 0 12-7 21-16 21S8 46 8 35c0-7 4-11 6-17 2 3 3 5 4 8 4-6 8-14 7-24z', ms: 620, sway: 4, stretch: 0.1 },
  { color: '#FF9A1F', d: 'M25 17c2 7 9 11 9 21 0 9-4 15-10 15s-11-5-11-13c0-5 3-8 4-12 1 2 2 3 3 5 3-4 5-9 5-16z', ms: 470, sway: -5, stretch: 0.14 },
  { color: '#FFE066', d: 'M25 32c1 4 4 7 4 12 0 5-2 9-5 9s-6-3-6-8c0-5 5-7 7-13z', ms: 380, sway: 6, stretch: 0.2 },
];

/** ViralFire: a burning flame, without words. It stands still for people who turned animations off on their phone. */
export function ViralFire({ size = 50, style }: { size?: number; style?: StyleProp<ViewStyle> }) {
  const still = useReducedMotion();
  return (
    <Pressable
      onPress={() => router.push('/trending')}
      hitSlop={4}
      style={[{ width: size, height: size * 1.17 }, style]}
      accessibilityRole="button"
      accessibilityLabel={spoken('viral')}>
      {FLAMES.map((flame) => (
        <Flame key={flame.color} {...flame} size={size} still={still} />
      ))}
      {!still && [0, 1, 2].map((i) => <Spark key={i} index={i} size={size} />)}
    </Pressable>
  );
}

const spoken = (kind: AwardKind) => AWARD_LABELS[kind].replace(/^\S+ /, '');

function Flame({ color, d, ms, sway, stretch, size, still }: (typeof FLAMES)[number] & { size: number; still: boolean }) {
  const swing = useSharedValue(0.5);
  useEffect(() => {
    if (still) return;
    swing.set(0);
    swing.set(withRepeat(withTiming(1, { duration: ms, easing: Easing.inOut(Easing.quad) }), -1, true));
    return () => cancelAnimation(swing);
  }, [ms, still, swing]);
  const style = useAnimatedStyle(() => ({
    transform: [{ rotate: `${(swing.get() - 0.5) * sway * 2}deg` }, { scaleY: 1 - stretch / 2 + swing.get() * stretch }, { scaleX: 1 + stretch / 4 - (swing.get() * stretch) / 2 }],
  }));
  return (
    <Animated.View style={[styles.flame, style]}>
      <Svg width={size} height={size * 1.17} viewBox="0 0 48 56">
        <Path d={d} fill={color} />
      </Svg>
    </Animated.View>
  );
}

function Spark({ index, size }: { index: number; size: number }) {
  const rise = useSharedValue(0);
  useEffect(() => {
    rise.set(withDelay(index * 450, withRepeat(withTiming(1, { duration: 1300, easing: Easing.out(Easing.quad) }), -1)));
    return () => cancelAnimation(rise);
  }, [index, rise]);
  const style = useAnimatedStyle(() => ({
    opacity: rise.get() === 0 ? 0 : 1 - rise.get(),
    transform: [{ translateY: -rise.get() * size * 0.7 }, { translateX: Math.sin(rise.get() * 5 + index * 2) * size * 0.08 }],
  }));
  return <Animated.View style={[styles.spark, { left: size * (0.32 + index * 0.16), top: size * 0.42 }, style]} />;
}

/** Medal top right and ViralFire bottom right, over a photo. A video keeps its controls at the bottom free, so the flame goes under the medal. */
export function MediaAwards({ awards, video }: { awards: AwardKind[]; video?: boolean }) {
  const medal = awards.find((k) => k !== 'viral') as MedalKind | undefined;
  const viral = awards.includes('viral');
  if (!medal && !viral) return null;
  return (
    <View style={[StyleSheet.absoluteFill, styles.corners, video && { justifyContent: 'flex-start', gap: 8 }]} pointerEvents="box-none">
      {medal ? <Medal kind={medal} /> : <View />}
      {viral && <ViralFire />}
    </View>
  );
}

/** Above the buttons of a reel. */
export function ReelAwards({ awards }: { awards: AwardKind[] }) {
  return awards.map((kind) => (kind === 'viral' ? <ViralFire key={kind} size={38} /> : <Medal key={kind} kind={kind} size={34} />));
}

/** The same marks in a row, for posts without a photo or video. */
export function InlineAwards({ awards }: { awards: AwardKind[] }) {
  return (
    <View style={styles.row}>
      {awards.map((kind) => (kind === 'viral' ? <ViralFire key={kind} size={26} /> : <Medal key={kind} kind={kind} size={26} />))}
    </View>
  );
}

const styles = StyleSheet.create({
  corners: { alignItems: 'flex-end', justifyContent: 'space-between', paddingHorizontal: 14, paddingBottom: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flame: { position: 'absolute', left: 0, top: 0, transformOrigin: '50% 95%' },
  spark: { position: 'absolute', width: 4, height: 4, borderRadius: 2, backgroundColor: '#FFB53D' },
});
