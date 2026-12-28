import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View, type ColorValue, type StyleProp, type TextStyle } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { AppText } from '@/components/ui';
import { useTheme } from '@/constants/theme';
import { displayName } from '@/lib/format';
import { post } from '@/lib/api';
import { useHearts } from '@/lib/hearts';
import { useSession } from '@/lib/session';
import type { Author, Gender, Profile } from '@/lib/types';

const HEART = 'M12 21C5 15.5 1.5 12 1.5 7.8 1.5 4.6 4 2.2 7 2.2c2 0 3.9 1 5 2.8 1.1-1.8 3-2.8 5-2.8 3 0 5.500 2.400 5.500 5.600C22.500 12 19 15.500 12 21z';

/** Pink for a girl, blue for a boy, gray when someone hasn't said. */
const heartColor = (gender: Gender | null | undefined) => (gender === 'female' ? '#FF6B8F' : gender === 'male' ? '#3366FF' : '#A3ACB5');

/** The big heart is the person followed, the small one is the follower. `gap` is the background they stand on. */
export function FollowHearts({
  following,
  followed,
  follower,
  gap,
  size = 17,
}: {
  following: boolean;
  followed: Gender | null;
  follower: Gender | null;
  gap: ColorValue;
  size?: number;
}) {
  return (
    <View accessible accessibilityLabel={following ? 'You follow this person' : 'You don’t follow this person'}>
      <Svg width={size} height={size * 0.86} viewBox="0 0 35 30">
        <Path d={HEART} fill={heartColor(followed)} transform="scale(1.08)" />
        <Path d={HEART} fill={heartColor(follower)} stroke={gap as string} strokeWidth={3.4} transform="translate(13.500 9.500) scale(0.88)" />
        <Path d={HEART} fill={heartColor(follower)} transform="translate(13.500 9.500) scale(0.88)" />
      </Svg>
    </View>
  );
}

/** The SnapStar badge beside a name. */
export function SnapStarMark({ size = 15 }: { size?: number }) {
  return (
    <View accessible accessibilityLabel="SnapStar">
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Circle cx={12} cy={12} r={12} fill="#12081C" />
        <Path d="M12 4.200l2.300 4.900 5.300.7-3.900 3.700 1 5.300-4.700-2.600-4.700 2.600 1-5.300-3.900-3.700 5.300-.7z" fill="#F5DC2A" />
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
  gender,
}: {
  user: Author;
  variant?: 'label' | 'heading';
  style?: StyleProp<TextStyle>;
  /** Background behind the name, when it isn't a white card. */
  gap?: ColorValue;
  /** Give it on someone's post: then people you don't follow get hearts too, with the small one gray. */
  gender?: Gender | null;
}) {
  const t = useTheme();
  const { user: me } = useSession();
  const { hearts, ready } = useHearts();
  const followed = Object.hasOwn(hearts, user.snapname);
  const show = followed || (ready && gender !== undefined && user.snapname !== me?.snapname);
  return (
    <View style={styles.row}>
      <AppText variant={variant} numberOfLines={1} style={[{ flexShrink: 1 }, style]}>
        {displayName(user)}
      </AppText>
      {user.isStar && <SnapStarMark size={variant === 'heading' ? 19 : 15} />}
      {show && (
        <FollowHearts
          following={followed}
          followed={followed ? hearts[user.snapname] : (gender ?? null)}
          follower={followed ? (me?.gender ?? null) : null}
          gap={gap ?? t.surface}
          size={variant === 'heading' ? 20 : 17}
        />
      )}
    </View>
  );
}

/** Small Follow button for someone's post. Gone once you follow them. */
export function FollowButton({ snapname, onMedia, big }: { snapname: string; onMedia?: boolean; /** The one large button of FameBox. */ big?: boolean }) {
  const t = useTheme();
  const { user: me } = useSession();
  const { hearts, ready, reload } = useHearts();
  const [state, setState] = useState<'idle' | 'busy' | 'requested'>('idle');
  if (!ready || snapname === me?.snapname || Object.hasOwn(hearts, snapname)) return null;

  const follow = async () => {
    setState('busy');
    try {
      const { user } = await post<{ user: Profile }>(`/users/${snapname}/follow`);
      setState(user.isFollowing ? 'idle' : 'requested');
      reload();
    } catch (e) {
      setState('idle');
      Alert.alert('Couldn’t follow', e instanceof Error ? e.message : 'Please try again.');
    }
  };

  return (
    <Pressable
      onPress={follow}
      disabled={state !== 'idle'}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={state === 'requested' ? 'Requested' : `Follow ${snapname}`}
      style={[styles.follow, onMedia ? styles.onMedia : { backgroundColor: state === 'requested' ? t.surfaceStrong : t.primary }, big && styles.big, state === 'busy' && { opacity: 0.6 }]}>
      <AppText variant="caption" style={{ fontWeight: '600', ...(big && styles.bigText), color: big ? '#12081C' : onMedia ? '#fff' : state === 'requested' ? t.text : t.primaryText }}>
        {state === 'requested' ? 'Requested' : 'Follow'}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  follow: { minHeight: 28, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 14 },
  big: { flex: 1, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F5DC2A' },
  bigText: { fontSize: 17, lineHeight: 22, fontWeight: '800' },
  onMedia: { borderWidth: 1, borderColor: '#fff', backgroundColor: 'rgba(0,0,0,0.25)' },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 3, flexShrink: 1 },
});
