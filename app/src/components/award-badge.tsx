import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { Radius, useTheme } from '@/constants/theme';
import type { AwardKind } from '@/lib/types';

export const AWARD_LABELS: Record<AwardKind, string> = {
  day: '🏅 Post of the Day',
  week: '🏅 Post of the Week',
  month: '🏅 Post of the Month',
  year: '🏆 Post of the Year',
  viral: '🔥 ViralFire',
};

export function AwardBadge({ kind }: { kind: AwardKind }) {
  const t = useTheme();
  const viral = kind === 'viral';
  return (
    <View style={[styles.badge, { backgroundColor: viral ? t.text : t.primary }]}>
      <Text style={[styles.text, { color: viral ? t.background : t.primaryText }]}>{AWARD_LABELS[kind]}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { alignSelf: 'flex-end', paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.pill },
  text: { fontSize: 12, fontWeight: '800' },
});
