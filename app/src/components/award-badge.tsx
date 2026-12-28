import { StyleSheet, Text, View } from 'react-native';

import { Radius } from '@/constants/theme';
import type { AwardKind } from '@/lib/types';

export const AWARD_LABELS: Record<AwardKind, string> = {
  day: '🏅 Post of the Day',
  week: '🏅 Post of the Week',
  month: '🏅 Post of the Month',
  year: '🏆 Post of the Year',
  viral: '🔥 ViralFire',
};

export function AwardBadge({ kind }: { kind: AwardKind }) {
  return (
    <View style={[styles.badge, { backgroundColor: kind === 'viral' ? '#C2185B' : '#FFC93C' }]}>
      <Text style={[styles.text, { color: kind === 'viral' ? '#fff' : '#3A2600' }]}>{AWARD_LABELS[kind]}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { alignSelf: 'flex-end', paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.pill },
  text: { fontSize: 12, fontWeight: '800' },
});
