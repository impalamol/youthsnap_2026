import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { AppText, Chip, Column, ErrorBanner } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { api, post } from '@/lib/api';
import { useMe, useSession } from '@/lib/session';
import type { Me } from '@/lib/types';

export default function SafetyScreen() {
  const t = useTheme();
  const me = useMe();
  const { setUser } = useSession();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const signOutOthers = async () => {
    setError(null);
    try {
      const { signedOut } = await post<{ signedOut: number }>('/auth/logout-others');
      setMessage(signedOut ? `Logged out of ${signedOut} other ${signedOut === 1 ? 'device' : 'devices'}.` : 'You weren’t logged in anywhere else.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    }
  };

  const setTagPermission = async (tagPermission: Me['tagPermission']) => {
    setError(null);
    try {
      setUser((await api<{ user: Me }>('PATCH', '/users/me', { tagPermission })).user);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    }
  };

  return (
    <ScrollView style={{ backgroundColor: t.background }}>
      <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
        <ErrorBanner message={error} />
        <View style={[styles.group, { backgroundColor: t.surface }]}>
          <Row icon="prohibit" title="Blocked people" detail="See who you blocked, and unblock them" onPress={() => router.push('/blocked')} />
          <Row icon="eye-slash" title="Hidden words" detail="Hide comments with words you don’t want to see" onPress={() => router.push('/hidden-words')} />
        </View>
        <View style={[styles.group, styles.tags, { backgroundColor: t.surface }]}>
          <AppText variant="label">Who can tag you in posts</AppText>
          <View style={styles.chips}>
            {/* Teens can only be tagged by people they follow, so "Everyone" isn't offered. */}
            {!me.isMinor && <Chip label="Everyone" selected={me.tagPermission === 'everyone'} onPress={() => setTagPermission('everyone')} />}
            <Chip label="People I follow" selected={me.tagPermission === 'following'} onPress={() => setTagPermission('following')} />
            <Chip label="Nobody" selected={me.tagPermission === 'nobody'} onPress={() => setTagPermission('nobody')} />
          </View>
          <AppText variant="caption">You can always remove your tag from a post’s menu.</AppText>
        </View>
        <View style={[styles.group, { backgroundColor: t.surface }]}>
          <Row icon="users" title="Tag groups" detail="Tag the same friends together" onPress={() => router.push('/tag-groups')} />
        </View>
        <View style={[styles.group, { backgroundColor: t.surface }]}>
          <Row icon="lock" title="Change password" detail="Also logs out your other devices" onPress={() => router.push('/change-password')} />
          <Row icon="device-mobile" title="Log out other devices" detail={message ?? 'Stay logged in only on this phone'} onPress={signOutOthers} />
          <Row icon="trash" title="Delete account" detail="Remove your account and everything in it" onPress={() => router.push('/delete-account')} danger />
        </View>
      </Column>
    </ScrollView>
  );
}

function Row({ icon, title, detail, onPress, danger }: { icon: IconName; title: string; detail: string; onPress: () => void; danger?: boolean }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} style={styles.row} accessibilityRole="button">
      <Icon name={icon} size={20} color={danger ? t.danger : t.text} />
      <View style={{ flex: 1 }}>
        <AppText variant="label" color={danger ? 'danger' : 'text'}>
          {title}
        </AppText>
        <AppText variant="caption">{detail}</AppText>
      </View>
      <Icon name="caret-right" size={16} color={t.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  group: { borderRadius: Radius.md, paddingHorizontal: Spacing.three },
  tags: { paddingVertical: Spacing.three, gap: Spacing.two },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 64, paddingVertical: Spacing.two },
});
