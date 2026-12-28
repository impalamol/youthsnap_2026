import { StyleSheet, View, type ColorValue, type StyleProp, type TextStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { AppText } from '@/components/ui';
import { useTheme } from '@/constants/theme';
import { displayName } from '@/lib/format';
import { useHearts } from '@/lib/hearts';
import { useSession } from '@/lib/session';
import type { Author, Gender } from '@/lib/types';

const HEART = 'M12 21C5 15.5 1.5 12 1.5 7.8 1.5 4.6 4 2.2 7 2.2c2 0 3.9 1 5 2.8 1.1-1.8 3-2.8 5-2.8 3 0 5.500 2.400 5.500 5.600C22.500 12 19 15.500 12 21z';

/** Pink for a girl, blue for a boy, gray when someone hasn't said. */
const heartColor = (gender: Gender | null | undefined) => (gender === 'female' ? '#FF6B8F' : gender === 'male' ? '#3366FF' : '#A3ACB5');

/** The big heart is the person followed, the small one is the follower. `gap` is the background they stand on. */
export function FollowHearts({ followed, follower, gap, size = 17 }: { followed: Gender | null; follower: Gender | null; gap: ColorValue; size?: number }) {
  return (
    <View accessible accessibilityLabel="You follow this person">
      <Svg width={size} height={size * 0.86} viewBox="0 0 35 30">
        <Path d={HEART} fill={heartColor(followed)} transform="scale(1.08)" />
        <Path d={HEART} fill={heartColor(follower)} stroke={gap as string} strokeWidth={3.4} transform="translate(13.500 9.500) scale(0.88)" />
        <Path d={HEART} fill={heartColor(follower)} transform="translate(13.500 9.500) scale(0.88)" />
      </Svg>
    </View>
  );
}

/** A person's name, with the follow hearts when you follow them. */
export function PersonName({
  user,
  variant = 'label',
  style,
  gap,
}: {
  user: Author;
  variant?: 'label' | 'heading';
  style?: StyleProp<TextStyle>;
  /** Background behind the name, when it isn't a white card. */
  gap?: ColorValue;
}) {
  const t = useTheme();
  const { user: me } = useSession();
  const { hearts } = useHearts();
  const followed = Object.hasOwn(hearts, user.snapname);
  return (
    <View style={styles.row}>
      <AppText variant={variant} numberOfLines={1} style={[{ flexShrink: 1 }, style]}>
        {displayName(user)}
      </AppText>
      {followed && <FollowHearts followed={hearts[user.snapname]} follower={me?.gender ?? null} gap={gap ?? t.surface} size={variant === 'heading' ? 20 : 17} />}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 3, flexShrink: 1 },
});
