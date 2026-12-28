import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { AppText } from '@/components/ui';

export const GOLD = '#F0B429';

/** A title someone won, on their profile. */
export function CrownBadge({ label }: { label: string }) {
  return (
    <View style={styles.badge}>
      <Icon name="crown-fill" size={14} color="#12081C" />
      <AppText variant="caption" style={styles.badgeText}>{label}</AppText>
    </View>
  );
}

const until = (time: string) => Math.max(0, Date.parse(time) - Date.now());

/** "2 days 04:15:09", ticking. */
export function TimeLeft({ to, small, color }: { to: string; small?: boolean; color?: string }) {
  const [left, setLeft] = useState(() => until(to));
  useEffect(() => {
    const timer = setInterval(() => setLeft(until(to)), 1000);
    return () => clearInterval(timer);
  }, [to]);
  const seconds = Math.floor(left / 1000);
  const days = Math.floor(seconds / 86_400);
  const clock = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60].map((n) => String(n).padStart(2, '0')).join(':');
  return (
    <AppText style={[styles.time, small && styles.small, !!color && { color }]}>
      {days > 0 && `${days} ${days === 1 ? 'day' : 'days'} `}
      {clock}
      {small && ' left'}
    </AppText>
  );
}

const styles = StyleSheet.create({
  badge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 26, borderRadius: 13, backgroundColor: GOLD },
  badgeText: { color: '#12081C', fontWeight: '700' },
  small: { color: GOLD, fontSize: 14, lineHeight: 20 },
  time: { color: '#fff', fontSize: 22, lineHeight: 30, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
