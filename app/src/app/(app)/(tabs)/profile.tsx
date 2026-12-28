import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { ProfileView } from '@/components/profile-view';
import { Sheet } from '@/components/sheet';
import { MyStatus } from '@/components/status-picker';
import { SnapTimerPill, SnapTimerSetup } from '@/components/snap-timer';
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
  const key = `${me.nickname}|${me.nativeName}|${me.bio}|${me.avatarUrl}|${me.isPrivate}|${me.coverUrls}`;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.surface }} edges={['top', 'left', 'right']}>
      <View style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
        <Column style={styles.top}>
          <AppText variant="heading" numberOfLines={1} style={{ flex: 1 }}>@{me.snapname}</AppText>
          <SnapTimerPill />
          <Pressable onPress={() => setMenu(true)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Settings">
            <Icon name="gear-six" size={22} color={t.text} />
          </Pressable>
        </Column>
      </View>
      <ProfileView
        key={key}
        snapname={me.snapname}
        actions={
          <>
            <Button small title="Edit profile" variant="secondary" onPress={() => router.push('/edit-profile')} />
            <MyStatus />
          </>
        }
      />
      <Sheet
        visible={menu}
        onClose={() => setMenu(false)}
        title="Settings"
        actions={[
          ...(me.isPrivate
            ? [{ label: 'Follow requests', icon: 'user-plus' as const, onPress: () => router.push('/follow-requests') }]
            : []),
          ...(me.professional ? [{ label: 'Professional dashboard', icon: 'chart-bar' as const, onPress: () => router.push('/dashboard') }] : []),
          { label: 'Earnings', icon: 'wallet', onPress: () => router.push('/earnings') },
          { label: 'Account type', icon: 'user', onPress: () => router.push('/account-type') },
          { label: 'Achievements', icon: 'trophy', onPress: () => router.push('/achievements') },
          { label: 'SnapStatistics', icon: 'chart-bar', onPress: () => router.push('/statistics') },
          { label: 'Reminders', icon: 'alarm', onPress: () => router.push('/reminders') },
          { label: 'Best Buddies', icon: 'hand-heart', onPress: () => router.push('/buddies') },
          { label: 'Archive', icon: 'archive', onPress: () => router.push('/archive') },
          { label: 'Last viewed posts', icon: 'clock', onPress: () => router.push('/history') },
          { label: 'Saved posts', icon: 'bookmark', onPress: () => router.push('/saved') },
          snapTimer
            ? { label: 'Stop SnapTimer', icon: 'timer', onPress: stopSnapTimer }
            : { label: 'Start a SnapTimer', icon: 'timer', onPress: () => setTimerSetup(true) },
          { label: 'Light or dark mode', icon: 'moon', onPress: () => router.push('/appearance') },
          { label: 'Data Saver', icon: 'device-mobile', onPress: () => router.push('/data-saver') },
          { label: 'Notification settings', icon: 'bell', onPress: () => router.push('/notification-settings') },
          { label: 'Safety and account', icon: 'shield-check', onPress: () => router.push('/safety') },
          { label: 'Help and about', icon: 'question', onPress: () => router.push('/help') },
          ...(me.isAdmin ? [{ label: 'Admin', icon: 'shield-check' as const, onPress: () => router.push('/admin/reports') }] : []),
          { label: 'Log out', icon: 'sign-out', destructive: true, onPress: signOut },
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
  top: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: Spacing.three, paddingHorizontal: Spacing.three },
  teen: { padding: Spacing.three, borderRadius: 12, marginBottom: Spacing.two },
});
