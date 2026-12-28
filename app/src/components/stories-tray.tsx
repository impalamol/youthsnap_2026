import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { AppText, Avatar } from '@/components/ui';
import { Gradient, Spacing, useTheme } from '@/constants/theme';
import { get, mediaUri } from '@/lib/api';
import { displayName } from '@/lib/format';
import { useMe } from '@/lib/session';
import type { Author, StoryTrayItem } from '@/lib/types';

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
      <View>
        <Pressable
          onPress={() =>
            mine ? router.push({ pathname: '/stories/[snapname]', params: { snapname: me.snapname } }) : router.push('/story-new')
          }
          accessibilityRole="button"
          accessibilityLabel={mine ? 'View your story' : 'Add to your story'}
          style={[styles.card, styles.mine, { backgroundColor: t.surface, borderColor: mine ? t.primary : t.surface }]}>
          <Avatar user={me} size={52} />
          <AppText variant="caption" color="text" numberOfLines={1} style={styles.mineName}>
            Your story
          </AppText>
        </Pressable>
        <Pressable
          onPress={() => router.push('/story-new')}
          hitSlop={8}
          style={[styles.add, { backgroundColor: t.primary, borderColor: t.surface }]}
          accessibilityRole="button"
          accessibilityLabel="Add to your story">
          <Icon name="plus" weight="bold" size={14} color="#fff" />
        </Pressable>
      </View>

      {others.map((item, index) => (
        <StoryCard key={item.user.snapname} user={item.user} cover={item.coverUrl} unseen={item.hasUnseen} onPress={() => open(index)} />
      ))}
    </ScrollView>
  );
}

function StoryCard({ user, cover, unseen, onPress }: { user: Author; cover: string | null; unseen: boolean; onPress: () => void }) {
  const t = useTheme();
  const name = displayName(user).split(' ')[0];
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${name}’s story${unseen ? ', new' : ''}`}
      style={[styles.card, { borderColor: unseen ? t.primary : t.border, opacity: unseen ? 1 : 0.75 }]}>
      <View style={styles.cover}>
        <LinearGradient colors={Gradient} style={styles.fill} />
        {cover && <Image source={{ uri: mediaUri(cover) }} style={styles.fill} contentFit="cover" transition={150} />}
        {/* Keeps the name readable on bright photos. */}
        <LinearGradient colors={['transparent', 'rgba(0,0,0,0.65)']} style={styles.shade} />
        <View style={styles.face}>
          <Avatar user={user} size={28} />
        </View>
        <AppText numberOfLines={1} style={styles.name}>
          {name}
        </AppText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { gap: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  card: { width: 86, height: 120, borderRadius: 24, borderWidth: 2, padding: 2 },
  mine: { alignItems: 'center', justifyContent: 'center' },
  mineName: { marginTop: 20, maxWidth: 76, textAlign: 'center' },
  add: { position: 'absolute', top: 62, alignSelf: 'center', width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  cover: { flex: 1, borderRadius: 20, overflow: 'hidden' },
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  shade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 52 },
  face: { position: 'absolute', top: 6, left: 6, borderRadius: 16, borderWidth: 2, borderColor: '#fff' },
  name: { position: 'absolute', left: 8, right: 8, bottom: 7, color: '#fff', fontSize: 12, lineHeight: 16, fontWeight: '700' },
});
