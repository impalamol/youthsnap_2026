import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState, type ComponentProps } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText, Column, ErrorBanner } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { post } from '@/lib/api';

export default function SafetyScreen() {
  const t = useTheme();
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

  return (
    <ScrollView style={{ backgroundColor: t.background }}>
      <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
        <ErrorBanner message={error} />
        <View style={[styles.group, { backgroundColor: t.surface }]}>
          <Row icon="ban-outline" title="Blocked people" detail="See who you blocked, and unblock them" onPress={() => router.push('/blocked')} />
          <Row icon="eye-off-outline" title="Hidden words" detail="Hide comments with words you don’t want to see" onPress={() => router.push('/hidden-words')} />
        </View>
        <View style={[styles.group, { backgroundColor: t.surface }]}>
          <Row icon="phone-portrait-outline" title="Log out other devices" detail={message ?? 'Stay logged in only on this phone'} onPress={signOutOthers} />
          <Row icon="trash-outline" title="Delete account" detail="Remove your account and everything in it" onPress={() => router.push('/delete-account')} danger />
        </View>
      </Column>
    </ScrollView>
  );
}

function Row({ icon, title, detail, onPress, danger }: { icon: ComponentProps<typeof Ionicons>['name']; title: string; detail: string; onPress: () => void; danger?: boolean }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} style={styles.row} accessibilityRole="button">
      <Ionicons name={icon} size={22} color={danger ? t.danger : t.text} />
      <View style={{ flex: 1 }}>
        <AppText variant="label" color={danger ? 'danger' : 'text'}>
          {title}
        </AppText>
        <AppText variant="caption">{detail}</AppText>
      </View>
      <Ionicons name="chevron-forward" size={18} color={t.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  group: { borderRadius: Radius.md, paddingHorizontal: Spacing.three },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 64, paddingVertical: Spacing.two },
});
