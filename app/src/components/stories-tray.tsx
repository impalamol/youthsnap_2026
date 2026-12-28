import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { NIGHT } from '@/components/fame-stage';
import { Icon } from '@/components/icon';
import { useGrow } from '@/components/motion';
import { AppText, Avatar, avatarRadius } from '@/components/ui';
import { FeedCard, Spacing, useTheme } from '@/constants/theme';
import { get } from '@/lib/api';
import { displayName } from '@/lib/format';
import { useMe } from '@/lib/session';
import type { StoryTrayItem } from '@/lib/types';

const SIZE = 62;

/** SnapStory tray: "Your story" first, then people you follow with active stories. */
export function StoriesTray() {
  const t = useTheme();
  const me = useMe();
  const grow = useGrow();
  const fame = useRef<View>(null);
  const [tray, setTray] = useState<StoryTrayItem[]>([]);

  useFocusEffect(
    useCallback(() => {
      get<{ tray: StoryTrayItem[] }>('/stories').then((r) => setTray(r.tray)).catch(() => {});
    }, []),
  );

  const mine = tray.find((i) => i.isMe);
  const others = tray.filter((i) => !i.isMe);

  /** Opening a story continues through everyone after it in the tray. */
  const open = (index: number) => {
    const [first, ...rest] = others.slice(index).map((i) => i.user.snapname);
    router.push({ pathname: '/stories/[snapname]', params: { snapname: first, queue: rest.join(',') } });
  };

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[styles.tray, { backgroundColor: t.surface }]}
      contentContainerStyle={styles.row}>
      <View>
        <Pressable
          onPress={() =>
            mine ? router.push({ pathname: '/stories/[snapname]', params: { snapname: me.snapname } }) : router.push('/story-new')
          }
          accessibilityRole="button"
          accessibilityLabel={mine ? 'View your story' : 'Add to your story'}
          style={styles.item}>
          <View style={[styles.ring, { borderColor: mine ? t.primary : 'transparent' }]}>
            <Avatar user={me} size={SIZE} />
          </View>
          <AppText variant="caption" color="text" numberOfLines={1} style={styles.name}>
            Your story
          </AppText>
        </Pressable>
        <Pressable
          onPress={() => router.push('/story-new')}
          hitSlop={8}
          style={[styles.add, { backgroundColor: t.text, borderColor: t.surface }]}
          accessibilityRole="button"
          accessibilityLabel="Add to your story">
          <Icon name="plus" weight="bold" size={14} color={t.surface} />
        </Pressable>
      </View>

      <Pressable onPress={() => grow(fame.current, { from: '#FFCF4A', to: NIGHT, corner: 16 }, () => router.push('/famebox'))} accessibilityRole="button" accessibilityLabel="FameBox: who is in the frame today" style={styles.item}>
        <View style={[styles.ring, { borderColor: 'transparent' }]}>
          <View style={styles.fame}>
            <View style={[styles.fameSheet, { backgroundColor: '#5B1FA6', transform: [{ rotate: '-20deg' }] }]} />
            <View style={[styles.fameSheet, { backgroundColor: '#C04DFF', transform: [{ rotate: '-10deg' }] }]} />
            <View ref={fame} collapsable={false} style={[styles.fameSheet, { backgroundColor: '#FFCF4A' }]}>
              <Icon name="sparkle-fill" size={20} color="#1B0630" />
            </View>
          </View>
        </View>
        <AppText variant="caption" color="text" numberOfLines={1} style={styles.name}>
          FameBox
        </AppText>
      </Pressable>

      {others.map((item, index) => {
        const name = displayName(item.user).split(' ')[0];
        return (
          <Pressable
            key={item.user.snapname}
            onPress={() => open(index)}
            accessibilityRole="button"
            accessibilityLabel={`${name}’s story${item.hasUnseen ? ', new' : ''}`}
            style={styles.item}>
            <View style={[styles.ring, { borderColor: item.hasUnseen ? t.primary : t.border }]}>
              <Avatar user={item.user} size={SIZE} />
            </View>
            <AppText variant="caption" color={item.hasUnseen ? 'text' : 'textSecondary'} numberOfLines={1} style={styles.name}>
              {name}
            </AppText>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // A card like the posts, clear of the header.
  tray: { marginHorizontal: FeedCard.margin, marginTop: FeedCard.margin, borderRadius: FeedCard.corner + FeedCard.edge },
  row: { gap: Spacing.two, paddingHorizontal: 12, paddingVertical: 12 },
  item: { alignItems: 'center', gap: 4, width: SIZE + 12 },
  ring: { borderWidth: 2, borderRadius: avatarRadius(SIZE) + 4, padding: 3 },
  add: { position: 'absolute', right: 0, top: SIZE - 12, width: 24, height: 24, borderRadius: 9, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  fame: { width: SIZE, height: SIZE, borderRadius: avatarRadius(SIZE), backgroundColor: '#1B0630', alignItems: 'center', justifyContent: 'center' },
  fameSheet: { position: 'absolute', width: 28, height: 36, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  name: { maxWidth: SIZE + 12, textAlign: 'center' },
});
