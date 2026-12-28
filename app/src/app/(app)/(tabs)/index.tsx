import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icon';
import { AutoScrollBar, AutoScroller } from '@/components/auto-scroller';
import { NicknamePrompt } from '@/components/nickname-prompt';
import { PostList, Suggestions } from '@/components/post-list';
import { StoriesTray } from '@/components/stories-tray';
import { AppText, Button, Chip, Column, EmptyState } from '@/components/ui';
import { Spacing, Sky, useTheme } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { get } from '@/lib/api';
import { usePosts } from '@/lib/use-posts';

export default function SnapLineScreen() {
  const t = useTheme();
  const dark = useColorScheme() === 'dark';
  const [scope, setScope] = useState<'following' | 'discover'>('following');
  const [unread, setUnread] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [autoScroll, setAutoScroll] = useState<number | null>(null);
  const feed = usePosts(`/posts/feed?scope=${scope}`);

  useFocusEffect(
    useCallback(() => {
      get<{ unread: number }>('/notifications').then((r) => setUnread(r.unread)).catch(() => {});
      get<{ unread: number }>('/messages/unread').then((r) => setUnreadMessages(r.unread)).catch(() => {});
    }, []),
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.background }} edges={['top', 'left', 'right']}>
      <LinearGradient colors={Sky[dark ? 'dark' : 'light']} style={styles.sky} pointerEvents="none" />
      <Column style={styles.top}>
        <AppText style={styles.logo}>
          Youth<AppText style={[styles.logo, { color: t.primary }]}>Snap</AppText>
        </AppText>
        <View style={{ flexDirection: 'row', gap: Spacing.two }}>
          <RoundButton icon="magnifying-glass" onPress={() => router.push('/search')} label="Search and explore" />
          <RoundButton icon="bell" count={unread} onPress={() => router.push('/notifications')} label={`Notifications, ${unread} unread`} />
          <RoundButton icon="paper-plane-tilt" count={unreadMessages} onPress={() => router.push('/messages')} label={`Messages, ${unreadMessages} unread`} />
        </View>
      </Column>
      <PostList
        feed={feed}
        autoScroll={autoScroll}
        remember
        seeThrough
        header={
          <View>
            <StoriesTray />
            <View style={styles.tabs}>
              <Chip label="Following" selected={scope === 'following'} onPress={() => setScope('following')} />
              <Chip label="Discover" selected={scope === 'discover'} onPress={() => setScope('discover')} />
              <View style={{ flex: 1 }} />
              <AutoScroller seconds={autoScroll} onChange={setAutoScroll} />
            </View>
          </View>
        }
        empty={
          <View>
            <EmptyState
              icon="sparkle"
              title="Your SnapLine is empty"
              message="Follow people to see their posts here, or explore what everyone is sharing."
              action={<Button title="Discover posts" onPress={() => setScope('discover')} />}
            />
            <Suggestions title="Start by following" />
          </View>
        }
      />
      {autoScroll !== null && <AutoScrollBar seconds={autoScroll} onStop={() => setAutoScroll(null)} />}
      <NicknamePrompt />
    </SafeAreaView>
  );
}

/** White circle with an icon; it grows into a pill to show how many are new. */
function RoundButton({ icon, count = 0, onPress, label }: { icon: IconName; count?: number; onPress: () => void; label: string }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.round, { backgroundColor: t.surface }, pressed && { opacity: 0.7 }]}>
      <Icon name={icon} size={22} color={t.text} />
      {count > 0 && <AppText style={[styles.count, { color: t.primary }]}>{count > 99 ? '99+' : count}</AppText>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  logo: { fontSize: 26, fontWeight: '900', letterSpacing: -0.8 },
  tabs: { flexDirection: 'row', gap: Spacing.two, padding: Spacing.three, paddingBottom: Spacing.two },
  sky: { position: 'absolute', top: 0, left: 0, right: 0, height: 320 },
  round: { minWidth: 44, height: 44, borderRadius: 22, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  count: { fontSize: 14, lineHeight: 18, fontWeight: '800' },
});
