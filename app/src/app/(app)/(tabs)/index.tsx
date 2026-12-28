import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AutoScrollBar, AutoScroller } from '@/components/auto-scroller';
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
    <SafeAreaView style={{ flex: 1, backgroundColor: t.background }} edges={['top', 'left', 'right']}>
      <Column style={[styles.top, { borderBottomColor: t.border }]}>
        <AppText style={[styles.logo, { color: t.primary }]}>
          Youth<AppText style={[styles.logo, { color: t.accent }]}>Snap</AppText>
        </AppText>
        <View style={{ flexDirection: 'row', gap: Spacing.three }}>
          <Pressable onPress={() => router.push('/search')} hitSlop={10} accessibilityLabel="Search and explore">
            <Ionicons name="search-outline" size={24} color={t.text} />
          </Pressable>
          <Pressable onPress={() => router.push('/notifications')} hitSlop={10} accessibilityLabel={`Notifications, ${unread} unread`}>
            <Ionicons name="notifications-outline" size={24} color={t.text} />
            <Badge count={unread} />
          </Pressable>
          <Pressable onPress={() => router.push('/messages')} hitSlop={10} accessibilityLabel={`Messages, ${unreadMessages} unread`}>
            <Ionicons name="paper-plane-outline" size={24} color={t.text} />
            <Badge count={unreadMessages} />
          </Pressable>
        </View>
      </Column>
      <PostList
        feed={feed}
        autoScroll={autoScroll}
        remember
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
              icon="sparkles-outline"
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

function Badge({ count }: { count: number }) {
  const t = useTheme();
  if (count <= 0) return null;
  return (
    <View style={[styles.badge, { backgroundColor: t.accent }]}>
      <AppText style={styles.badgeText}>{count > 9 ? '9+' : count}</AppText>
    </View>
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
  badge: { position: 'absolute', top: -4, right: -6, minWidth: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '800', lineHeight: 12 },
});
