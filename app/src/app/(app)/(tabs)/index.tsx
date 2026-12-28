import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icon';
import { Logo } from '@/components/logo';
import { AutoScrollBar, AutoScroller } from '@/components/auto-scroller';
import { DayWish } from '@/components/day-wish';
import { NicknamePrompt } from '@/components/nickname-prompt';
import { PostList, Suggestions } from '@/components/post-list';
import { StoriesTray } from '@/components/stories-tray';
import { AppText, Button, Chip, Column, EmptyState } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { get } from '@/lib/api';
import { usePosts } from '@/lib/use-posts';

export default function SnapLineScreen() {
  const t = useTheme();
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
    <SafeAreaView style={{ flex: 1, backgroundColor: t.surface }} edges={['top', 'left', 'right']}>
      <View style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
        <Column style={styles.top}>
        <Logo height={30} />
        <View style={{ flexDirection: 'row', marginRight: -Spacing.two }}>
          <HeaderButton icon="magnifying-glass" onPress={() => router.push('/search')} label="Search and explore" />
          <HeaderButton icon="bell" count={unread} onPress={() => router.push('/notifications')} label={`Notifications, ${unread} unread`} />
          <HeaderButton icon="paper-plane-tilt" count={unreadMessages} onPress={() => router.push('/messages')} label={`Messages, ${unreadMessages} unread`} />
        </View>
      </Column>
      </View>
      <PostList
        feed={feed}
        autoScroll={autoScroll}
        remember
        suggestEarly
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
      <DayWish />
      <NicknamePrompt />
    </SafeAreaView>
  );
}

/** Plain icon with a small count when something is new. */
function HeaderButton({ icon, count = 0, onPress, label }: { icon: IconName; count?: number; onPress: () => void; label: string }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.icon, pressed && { opacity: 0.6 }]}>
      <Icon name={icon} size={22} color={t.text} />
      {count > 0 && (
        <View style={[styles.count, { backgroundColor: t.primary, borderColor: t.surface }]}>
          <AppText style={styles.countText}>{count > 99 ? '99+' : count}</AppText>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  tabs: { flexDirection: 'row', gap: Spacing.two, padding: Spacing.three, paddingBottom: Spacing.two },
  icon: { width: 42, height: 44, alignItems: 'center', justifyContent: 'center' },
  count: { position: 'absolute', top: 4, right: 2, minWidth: 19, height: 19, borderRadius: 8, borderWidth: 2, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center' },
  countText: { color: '#fff', fontSize: 10, lineHeight: 13, fontWeight: '800' },
});
