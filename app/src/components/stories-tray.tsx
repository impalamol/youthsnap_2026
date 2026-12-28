import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText, Avatar } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { get } from '@/lib/api';
import { displayName } from '@/lib/format';
import { useMe } from '@/lib/session';
import type { StoryTrayItem } from '@/lib/types';

const SIZE = 64;

/** SnapStory tray: "Your story" first, then people you follow with active stories. */
export function StoriesTray() {
  const t = useTheme();
  const me = useMe();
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
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      <View style={styles.item}>
        <Pressable
          onPress={() =>
            mine ? router.push({ pathname: '/stories/[snapname]', params: { snapname: me.snapname } }) : router.push('/story-new')
          }
          accessibilityRole="button"
          accessibilityLabel={mine ? 'View your story' : 'Add to your story'}>
          <Ring active={!!mine} color={t.border}>
            <Avatar user={me} size={SIZE} />
          </Ring>
        </Pressable>
        <Pressable
          onPress={() => router.push('/story-new')}
          style={[styles.add, { backgroundColor: t.primary, borderColor: t.background }]}
          accessibilityRole="button"
          accessibilityLabel="Add to your story">
          <Ionicons name="add" size={16} color="#fff" />
        </Pressable>
        <AppText variant="caption" numberOfLines={1} style={styles.name}>
          Your story
        </AppText>
      </View>

      {others.map((item, index) => (
        <Pressable key={item.user.snapname} style={styles.item} onPress={() => open(index)} accessibilityRole="button">
          <Ring active color={item.hasUnseen ? t.primary : t.border}>
            <Avatar user={item.user} size={SIZE} />
          </Ring>
          <AppText variant="caption" color={item.hasUnseen ? 'text' : 'textSecondary'} numberOfLines={1} style={styles.name}>
            {displayName(item.user).split(' ')[0]}
          </AppText>
        </Pressable>
      ))}
    </ScrollView>
  );
}

function Ring({ active, color, children }: { active: boolean; color: string; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={[styles.ring, { borderColor: active ? color : 'transparent' }]}>
      <View style={[styles.ringInner, { borderColor: t.background }]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { gap: Spacing.three, paddingHorizontal: Spacing.three, paddingTop: Spacing.three, paddingBottom: Spacing.one },
  item: { width: SIZE + 8, alignItems: 'center', gap: 4 },
  ring: { borderWidth: 2.5, borderRadius: 999, padding: 0 },
  ringInner: { borderWidth: 2, borderRadius: 999 },
  add: {
    position: 'absolute',
    top: SIZE - 14,
    right: 0,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { maxWidth: SIZE + 8, textAlign: 'center' },
});
