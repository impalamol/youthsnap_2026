import { router, Stack } from 'expo-router';
import { useEffect } from 'react';

import { GrowProvider, grownPage } from '@/components/motion';
import { SnapTimerBanner, SnapTimerSetup } from '@/components/snap-timer';
import { listenForReminderTaps, syncReminders } from '@/lib/reminders';

export default function AppLayout() {
  // Reminders others added you to, or made on another phone, ring on this one too.
  useEffect(() => {
    syncReminders();
    return listenForReminderTaps(() => router.push('/reminders'));
  }, []);

  return (
    <GrowProvider>
      <Stack screenOptions={{ headerBackButtonDisplayMode: 'minimal', headerTitleStyle: { fontSize: 17 } }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="compose" options={{ presentation: 'modal', title: 'Create post' }} />
        <Stack.Screen name="post/[id]" options={grownPage({ title: 'Post' })} />
        <Stack.Screen name="user/[snapname]" options={grownPage({ title: '' })} />
        <Stack.Screen name="edit-post/[id]" options={{ title: 'Edit post' }} />
        <Stack.Screen name="reminders" options={{ title: 'Reminders' }} />
        <Stack.Screen name="reminder-edit" options={{ presentation: 'modal', title: 'Reminder' }} />
        <Stack.Screen name="trending" options={{ title: 'Trending' }} />
        <Stack.Screen name="foryou" options={{ title: 'SnapForU' }} />
        <Stack.Screen name="statistics" options={{ title: 'SnapStatistics' }} />
        <Stack.Screen name="achievements" options={{ title: 'Achievements' }} />
        <Stack.Screen name="notification-settings" options={{ title: 'Notification settings' }} />
        <Stack.Screen name="buddies" options={{ title: 'Best Buddies' }} />
        <Stack.Screen name="history" options={{ title: 'Last viewed' }} />
        <Stack.Screen name="archive" options={{ title: 'Archive' }} />
        <Stack.Screen name="share/[id]" options={{ title: 'Share' }} />
        <Stack.Screen name="highlight-edit" options={{ title: 'Highlight' }} />
        <Stack.Screen name="appearance" options={{ title: 'Light or dark mode' }} />
        <Stack.Screen name="safety" options={{ title: 'Safety and account' }} />
        <Stack.Screen name="help" options={{ title: 'Help and about' }} />
        <Stack.Screen name="earnings" options={{ title: 'Earnings' }} />
        <Stack.Screen name="withdraw" options={{ presentation: 'modal', title: 'Withdraw' }} />
        <Stack.Screen name="data-saver" options={{ title: 'Data Saver' }} />
        <Stack.Screen name="admin/payouts" options={{ title: 'Payouts and rewards' }} />
        <Stack.Screen name="admin/invitations" options={{ title: 'Invitations' }} />
        <Stack.Screen name="admin/reports" options={{ title: 'Admin' }} />
        <Stack.Screen name="admin/days" options={{ title: 'Special days' }} />
        <Stack.Screen name="admin/day-edit" options={{ title: 'Wish of the day' }} />
        <Stack.Screen name="tag-groups" options={{ title: 'Tag groups' }} />
        <Stack.Screen name="blocked" options={{ title: 'Blocked people' }} />
        <Stack.Screen name="hidden-words" options={{ title: 'Hidden words' }} />
        <Stack.Screen name="delete-account" options={{ title: 'Delete account' }} />
        <Stack.Screen name="follow-requests" options={{ title: 'Follow requests' }} />
        <Stack.Screen name="change-password" options={{ title: 'Change password' }} />
        <Stack.Screen name="account-type" options={{ title: 'Account type' }} />
        <Stack.Screen name="dashboard" options={{ title: 'Professional dashboard' }} />
        <Stack.Screen name="likes/[id]" options={{ title: 'Likes' }} />
        <Stack.Screen name="people/[snapname]" options={{ title: '' }} />
        <Stack.Screen name="hashtag/[tag]" options={grownPage({ title: '' })} />
        <Stack.Screen name="discussion/[id]" options={{ title: 'Discussion' }} />
        <Stack.Screen name="new-discussion" options={{ presentation: 'modal', title: 'Start a discussion' }} />
        <Stack.Screen name="challenges" options={{ title: 'Challenges' }} />
        <Stack.Screen name="challenge/[id]" options={{ title: 'Challenge' }} />
        <Stack.Screen name="new-challenge" options={{ presentation: 'modal', title: 'New challenge' }} />
        <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
        <Stack.Screen name="edit-profile" options={{ title: 'Edit profile' }} />
        <Stack.Screen name="saved" options={{ title: 'Saved' }} />
        <Stack.Screen name="snapstars" options={{ title: 'SnapStars' }} />
        <Stack.Screen name="contests" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen name="contest/[id]" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen name="famebox" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen name="discussions" options={{ title: 'Discussions' }} />
        <Stack.Screen name="stories/[snapname]" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'fade' }} />
        <Stack.Screen name="story-new" options={{ presentation: 'modal', title: 'New story' }} />
        <Stack.Screen name="messages/[id]" options={{ title: '' }} />
      </Stack>
      <SnapTimerSetup />
      <SnapTimerBanner />
    </GrowProvider>
  );
}
