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
import { SnapTimerPill } from '@/components/snap-timer';
import { ContestBanner } from '@/components/contest-banner';
import { StoriesTray } from '@/components/stories-tray';
import { AppText, Button, Chip, Column, EmptyState } from '@/components/ui';
import { FeedCard, Spacing, useTheme } from '@/constants/theme';
import { get } from '@/lib/api';
import { usePosts } from '@/lib/use-posts';

export default function SnapLineScreen() {
  const t = useTheme();
  /** What was tapped. Until then: posts of people they follow, or Discover when there are none, so home is never empty. */
  const [chosen, setChosen] = useState<'following' | 'discover' | null>(null);
  const [newHere, setNewHere] = useState(false);
  const scope = chosen ?? (newHere ? 'discover' : 'following');
  const [unread, setUnread] = useState(0);
  const [autoScroll, setAutoScroll] = useState<number | null>(null);
  const feed = usePosts(`/posts/feed?scope=${scope}`);
  if (!chosen && !newHere && !feed.loading && !feed.error && !feed.posts.length) setNewHere(true);

  useFocusEffect(
    useCallback(() => {
      get<{ unread: number }>('/notifications').then((r) => setUnread(r.unread)).catch(() => {});
    }, []),
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.surface }} edges={['top', 'left', 'right']}>
      <View style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
        <Column style={styles.top}>
        <Logo height={30} />
        <View style={{ flexDirection: 'row', alignItems: 'center', marginRight: -Spacing.two }}>
          <SnapTimerPill />
          <HeaderButton icon="magnifying-glass" onPress={() => router.push('/search')} label="Search and explore" />
          <HeaderButton icon="bell" count={unread} onPress={() => router.push('/notifications')} label={`Notifications, ${unread} unread`} />
          <HeaderButton icon="chats-circle" onPress={() => router.push('/discussions')} label="Discussions" />
        </View>
      </Column>
      </View>
      <PostList
        feed={feed}
        autoScroll={autoScroll}
        remember
        suggestEarly={!(newHere && scope === 'discover')}
        header={
          <View>
            <StoriesTray />
            <ContestBanner />
            <View style={styles.tabs}>
              <Chip label="Following" selected={scope === 'following'} onPress={() => setChosen('following')} />
              <Chip label="Discover" selected={scope === 'discover'} onPress={() => setChosen('discover')} />
              <View style={{ flex: 1 }} />
              <AutoScroller seconds={autoScroll} onChange={setAutoScroll} />
            </View>
            {newHere && scope === 'discover' && (
              <View>
                <View style={[styles.welcome, { backgroundColor: t.surface }]}>
                  <AppText variant="heading">Let’s build your SnapLine</AppText>
                  <AppText variant="small" color="textSecondary">Follow people and topics you like. Their posts will come here. Until then, see what others share.</AppText>
                  <View style={styles.welcomeButtons}>
                    <Button small title="Find friends" icon="magnifying-glass" onPress={() => router.push('/search')} />
                    <Button small title="Choose topics" variant="secondary" onPress={() => router.push('/foryou')} />
                  </View>
                </View>
                <Suggestions title="Start by following" />
              </View>
            )}
          </View>
        }
        empty={
          <View>
            <EmptyState
              icon="sparkle"
              title="Your SnapLine is empty"
              message="Follow people to see their posts here, or explore what everyone is sharing."
              action={<Button title="Discover posts" onPress={() => setChosen('discover')} />}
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
  welcome: { marginHorizontal: FeedCard.margin, marginBottom: 10, padding: Spacing.three, borderRadius: FeedCard.corner + FeedCard.edge, gap: Spacing.two },
  welcomeButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, marginTop: Spacing.one },
  tabs: { flexDirection: 'row', gap: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: 12 },
  icon: { width: 42, height: 44, alignItems: 'center', justifyContent: 'center' },
  count: { position: 'absolute', top: 4, right: 2, minWidth: 19, height: 19, borderRadius: 8, borderWidth: 2, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center' },
  countText: { color: '#fff', fontSize: 10, lineHeight: 13, fontWeight: '800' },
});
