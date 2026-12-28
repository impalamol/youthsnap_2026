import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, Polygon, RadialGradient, Rect, Stop } from 'react-native-svg';

export const NIGHT = '#0E0220';
export const GOLD_TEXT = '#FFCF4A';
const FILL = StyleSheet.absoluteFill;

/** The dark stage of FameBox, with a violet light from the left and a golden one from the right. */
export function Spotlights() {
  const sway = useSharedValue(-1);
  useEffect(() => {
    sway.set(withRepeat(withTiming(1, { duration: 5200, easing: Easing.inOut(Easing.sin) }), -1, true));
  }, [sway]);
  const left = useAnimatedStyle(() => ({ transform: [{ rotate: `${sway.get() * 2.5}deg` }] }));
  const right = useAnimatedStyle(() => ({ transform: [{ rotate: `${sway.get() * -2.5}deg` }] }));
  return (
    <View style={FILL} pointerEvents="none">
      <Svg width="100%" height="100%" viewBox="0 0 100 216" preserveAspectRatio="none">
        <Defs>
          <RadialGradient id="stageGlow" cx={50} cy={112} r={80} gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor="#6A1FB0" stopOpacity={0.6} />
            <Stop offset="1" stopColor="#6A1FB0" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width={100} height={216} fill="url(#stageGlow)" />
      </Svg>
      {/* Drawn once and then only turned, which costs a phone almost nothing. */}
      <Animated.View renderToHardwareTextureAndroid style={[FILL, { transformOrigin: 'top left' }, left]}>
        <Beam id="violet" color="#C04DFF" from={[-10, -4]} to={[18, 66]} />
      </Animated.View>
      <Animated.View renderToHardwareTextureAndroid style={[FILL, { transformOrigin: 'top right' }, right]}>
        <Beam id="golden" color="#FFB52E" from={[104, 110]} to={[34, 82]} />
      </Animated.View>
    </View>
  );
}

/** Several cones inside each other have soft edges. */
function Beam({ id, color, from, to }: { id: string; color: string; from: [number, number]; to: [number, number] }) {
  const softer = Array.from({ length: 14 }, (_, i) => i * 2 - 4);
  return (
    <Svg width="100%" height="100%" viewBox="0 0 100 216" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="120" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor={color} stopOpacity={0.11} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      {softer.map((s) => (
        <Polygon key={s} points={`${from[0]},-4 ${from[1]},-4 ${to[1] - s},120 ${to[0] + s},120`} fill={`url(#${id})`} />
      ))}
    </Svg>
  );
}

const RAINBOW = ['#9BE7F5', '#FFE58A', '#FFC36B', '#FF86B8', '#A9B4FF'];

function Rainbow({ id }: { id: string }) {
  return (
    <Defs>
      <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
        {RAINBOW.map((color, i) => (
          <Stop key={color} offset={i / (RAINBOW.length - 1)} stopColor={color} />
        ))}
      </LinearGradient>
    </Defs>
  );
}

/** Soft colors from left to right, behind the main button. */
export function RainbowFill() {
  return (
    <View style={FILL} pointerEvents="none">
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Rainbow id="rainbowFill" />
        <Rect width={100} height={100} fill="url(#rainbowFill)" />
      </Svg>
    </View>
  );
}

/** A star with four points. */
const SPARK = 'M12 0c.7 8 4 11.300 12 12-8 .7-11.300 4-12 12-.7-8-4-11.300-12-12 8-.7 11.300-4 12-12z';

/** The sign of FameBox. */
export function RainbowSpark({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rainbow id="rainbowSpark" />
      <Path d={SPARK} fill="url(#rainbowSpark)" />
    </Svg>
  );
}

/** Darker towards the bottom, so white text can be read on a picture. */
export function Shade({ color = '#0B0212', from = 0.55 }: { color?: string; from?: number }) {
  const id = `shade${from * 100}`;
  return (
    <View style={FILL} pointerEvents="none">
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset={from} stopColor={color} stopOpacity={0} />
            <Stop offset="1" stopColor={color} stopOpacity={0.88} />
          </LinearGradient>
        </Defs>
        <Rect width={100} height={100} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

const STAR = Array.from({ length: 10 }, (_, i) => {
  const angle = (i * Math.PI) / 5 - Math.PI / 2;
  const r = i % 2 ? 20 : 47;
  return [50 + r * Math.cos(angle), 52 + r * Math.sin(angle)].map((v) => v.toFixed(1)).join(',');
});
const FACETS = ['#FFF3B5', '#E79A1B', '#FFD75E', '#C97A0C', '#FFC93C', '#D98E16', '#FFDF78', '#B96C08', '#FFE99A', '#F0AC2B'];

/** A golden star with ten sides, each catching the light its own way. */
export function GoldStar({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      {STAR.map((point, i) => (
        <Polygon key={i} points={`50,52 ${point} ${STAR[(i + 1) % 10]}`} fill={FACETS[i]} />
      ))}
    </Svg>
  );
}

/** A small light that comes and goes. */
export function Twinkle({ size, left, top, wait = 0 }: { size: number; left: `${number}%`; top: `${number}%`; wait?: number }) {
  const light = useSharedValue(0.15);
  useEffect(() => {
    light.set(withDelay(wait, withRepeat(withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.sin) }), -1, true)));
  }, [light, wait]);
  const style = useAnimatedStyle(() => ({ opacity: light.get(), transform: [{ scale: 0.7 + light.get() * 0.3 }] }));
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', left, top, width: size, height: size }, style]}>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path d={SPARK} fill="#FFE08A" />
      </Svg>
    </Animated.View>
  );
}
