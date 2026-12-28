import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { AppText, Avatar, Column, EmptyState, Loading } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { get, post } from '@/lib/api';
import { displayName, timeAgo } from '@/lib/format';
import { TITLES } from '@/lib/names';
import type { Notification } from '@/lib/types';

const MESSAGES: Record<string, string> = {
  follow: 'started following you',
  follow_request: 'asked to follow you',
  follow_accepted: 'accepted your follow request',
  buddy_request: 'wants to be your Best Buddy 💛',
  buddy_accepted: 'is now your Best Buddy 💛',
  photo_update: 'has a new photo',
  like: 'liked your post',
  mention: 'mentioned you',
  reshare: 'reshared your post',
  comment_like: 'liked your comment',
  comment: 'commented on your post',
  reply: 'replied to your comment',
  discussion_invite: 'invited you to a discussion',
  discussion_reply: 'replied in your discussion',
  meeting: 'added you to a meeting',
  tag: 'tagged you in a post',
  challenge: 'challenged you! 🏆 Will you accept?',
  challenge_entry: 'entered your challenge',
};

/** Messages from YouthSnap itself, not from another person. */
const OWN: Record<string, string> = {
  login: '🔐 New login to your account. Not you? Tap to log out other devices, then change your password.',
  content_removed: '🛡️ We removed something you shared, because it breaks our community rules. Tap to read them.',
  award_day: '🏅 Your post is Post of the Day!',
  award_week: '🏅 Your post is Post of the Week!',
  award_month: '🏅 Your post is Post of the Month!',
  award_year: '🏆 Your post is Post of the Year!',
  snapstar: '⭐ You are a SnapStar now!',
  contest_nation: `👑 ${TITLES.nation.both} is on! Choose your winner.`,
  contest_world: `👑 ${TITLES.world.both} is on! Choose your winner.`,
  contest_nominated: '👑 You are one of the 10 most followed people in the contest!',
  contest_won: '👑 You won the title! Congratulations!',
  reward: '💙 You got a reward! See it in your earnings.',
  withdrawal_started: '🔐 A withdrawal from your balance was started. Not you? Change your password and write to us in Help.',
  withdrawal_paid: '✅ Your withdrawal has been paid.',
  withdrawal_returned: '↩️ Your withdrawal couldn’t be paid. The money is back in your balance.',
  famebox: '🌟 You are in the FameBox frame today!',
  award_viral: '🔥 Your post won the ViralFire badge!',
};

export default function NotificationsScreen() {
  const t = useTheme();
  const [items, setItems] = useState<Notification[] | null>(null);

  useEffect(() => {
    get<{ notifications: Notification[] }>('/notifications').then((r) => {
      setItems(r.notifications);
      post('/notifications/read').catch(() => {});
    });
  }, []);

  if (!items) return <Loading />;

  const open = (n: Notification) => {
    if (n.type === 'snapstar') router.push('/snapstars');
    else if (n.type === 'reward' || n.type.startsWith('withdrawal')) router.push('/earnings');
    else if (n.type === 'follow_request') router.push('/follow-requests');
    else if (n.type === 'login') router.push('/safety');
    else if (n.type === 'content_removed') router.push({ pathname: '/info/[page]', params: { page: 'rules' } });
    else if (n.type === 'buddy_request') router.push('/buddies');
    else if (n.type === 'follow' || !n.entityId) router.push({ pathname: '/user/[snapname]', params: { snapname: n.actor.snapname } });
    else if (n.type === 'meeting' || n.type === 'reminder') router.push('/reminders');
    else if (n.type.startsWith('discussion')) router.push({ pathname: '/discussion/[id]', params: { id: n.entityId } });
    else if (n.type.startsWith('contest')) router.push({ pathname: '/contest/[id]', params: { id: n.entityId } });
    else if (n.type.startsWith('challenge')) router.push({ pathname: '/challenge/[id]', params: { id: n.entityId } });
    else router.push({ pathname: '/post/[id]', params: { id: n.entityId } });
  };

  return (
    <FlatList
      style={{ backgroundColor: t.background }}
      data={items}
      keyExtractor={(n) => String(n.id)}
      ListEmptyComponent={<EmptyState icon="bell" title="No notifications yet" message="Likes, comments and new followers show up here." />}
      renderItem={({ item: n }) => (
        <Column>
          <Pressable
            onPress={() => open(n)}
            style={({ pressed }) => [styles.row, { backgroundColor: n.read ? t.background : t.surface }, pressed && { opacity: 0.7 }]}>
            <Avatar user={n.actor} size={44} />
            <View style={{ flex: 1 }}>
              <AppText>
                {OWN[n.type] ? (
                  OWN[n.type]
                ) : n.type === 'reminder' ? (
                  <>⏰ Reminder: <AppText style={{ fontWeight: '700' }}>{n.detail}</AppText></>
                ) : (
                  <>
                    <AppText style={{ fontWeight: '700' }}>{displayName(n.actor)}</AppText> {MESSAGES[n.type] ?? n.type}
                    {n.detail ? `: ${n.detail}` : ''}
                  </>
                )}
              </AppText>
              <AppText variant="caption">{timeAgo(n.createdAt)}</AppText>
            </View>
          </Pressable>
        </Column>
      )}
    />
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, padding: Spacing.three },
});
