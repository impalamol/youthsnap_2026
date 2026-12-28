import { View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

/** The dark look of the Miss / Mr. contests. */
export const STAGE_DARK = '#0B0712';
export const STAGE_YELLOW = '#F5DC2A';

/** A soft light from the top of the screen. */
export function Glow({ color }: { color: string }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 460 }}>
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          <RadialGradient id="glow" cx={50} cy={0} rx={75} ry={100} gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={color} stopOpacity={0.5} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width={100} height={100} fill="url(#glow)" />
      </Svg>
    </View>
  );
}
