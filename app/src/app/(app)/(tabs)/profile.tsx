import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ProfileView } from '@/components/profile-view';
import { Sheet } from '@/components/sheet';
import { SnapTimerSetup } from '@/components/snap-timer';
import { AppText, Button, Column } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { useMe, useSession } from '@/lib/session';

export default function MyProfileScreen() {
  const t = useTheme();
  const me = useMe();
  const { signOut, snapTimer, stopSnapTimer } = useSession();
  const [menu, setMenu] = useState(false);
  const [timerSetup, setTimerSetup] = useState(false);
  // Remount the profile when edits change what it shows.
  const key = `${me.nickname}|${me.nativeName}|${me.bio}|${me.activityStatus}|${me.avatarUrl}|${me.isPrivate}|${me.coverUrls}`;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.background }} edges={['top', 'left', 'right']}>
      <Column style={[styles.top, { borderBottomColor: t.border }]}>
        <AppText variant="heading">@{me.snapname}</AppText>
      </Column>
      <ProfileView
        key={key}
        snapname={me.snapname}
        actions={
          <>
            <Button title="Edit profile" variant="secondary" onPress={() => router.push('/edit-profile')} style={{ flex: 1 }} />
            <Button title="⚙️" variant="secondary" onPress={() => setMenu(true)} />
          </>
        }
      />
      <Sheet
        visible={menu}
        onClose={() => setMenu(false)}
        title="Settings"
        actions={[
          ...(me.isPrivate
            ? [{ label: 'Follow requests', icon: 'person-add-outline' as const, onPress: () => router.push('/follow-requests') }]
            : []),
          { label: 'Achievements', icon: 'trophy-outline', onPress: () => router.push('/achievements') },
          { label: 'SnapStatistics', icon: 'stats-chart-outline', onPress: () => router.push('/statistics') },
          { label: 'Reminders', icon: 'alarm-outline', onPress: () => router.push('/reminders') },
          { label: 'B-Buddies', icon: 'heart-circle-outline', onPress: () => router.push('/buddies') },
          { label: 'Archive', icon: 'archive-outline', onPress: () => router.push('/archive') },
          { label: 'Last viewed posts', icon: 'time-outline', onPress: () => router.push('/history') },
          { label: 'Saved posts', icon: 'bookmark-outline', onPress: () => router.push('/saved') },
          snapTimer
            ? { label: 'Stop SnapTimer', icon: 'timer-outline', onPress: stopSnapTimer }
            : { label: 'Start a SnapTimer', icon: 'timer-outline', onPress: () => setTimerSetup(true) },
          { label: 'Notification settings', icon: 'notifications-outline', onPress: () => router.push('/notification-settings') },
          { label: 'Safety and account', icon: 'shield-checkmark-outline', onPress: () => router.push('/safety') },
          { label: 'Log out', icon: 'log-out-outline', destructive: true, onPress: signOut },
        ]}>
        {me.isMinor && (
          <View style={[styles.teen, { backgroundColor: t.surface }]}>
            <AppText variant="small">🛡️ Teen account — some features are limited to keep you safe.</AppText>
          </View>
        )}
      </Sheet>
      <SnapTimerSetup visible={timerSetup} onClose={() => setTimerSetup(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.three, borderBottomWidth: StyleSheet.hairlineWidth },
  teen: { padding: Spacing.three, borderRadius: 12, marginBottom: Spacing.two },
});
