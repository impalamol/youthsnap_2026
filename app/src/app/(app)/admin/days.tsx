import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { AppText, Button, Column, ErrorBanner, Loading } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { get } from '@/lib/api';
import type { SpecialDay } from '@/lib/types';

const dayLabel = (day: string) => new Date(`2024-${day}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** For admins: the wishes people get on special days. */
export default function DaysScreen() {
  const t = useTheme();
  const [days, setDays] = useState<SpecialDay[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      get<{ days: SpecialDay[] }>('/days')
        .then((r) => setDays(r.days))
        .catch((e) => setError(e instanceof Error ? e.message : 'Could not load.'));
    }, []),
  );

  if (!days && !error) return <Loading />;
  return (
    <ScrollView>
      <Column style={{ padding: Spacing.three, gap: 10 }}>
        <AppText color="textSecondary">On these days everyone gets a small card with your wish, once, on their SnapLine. They come back every year.</AppText>
        <ErrorBanner message={error} />
        {days?.map((d) => (
          <Pressable
            key={d.id}
            onPress={() => router.push({ pathname: '/admin/day-edit', params: { id: d.id } })}
            accessibilityRole="button"
            style={[styles.row, { backgroundColor: t.surface, opacity: d.active ? 1 : 0.5 }]}>
            <AppText style={{ fontSize: 24, lineHeight: 34 }}>{d.emoji}</AppText>
            <View style={{ flex: 1 }}>
              <AppText variant="label" numberOfLines={1}>{d.title}</AppText>
              <AppText variant="caption" numberOfLines={1}>
                {dayLabel(d.day)}
                {d.adultsOnly ? ' · 18+' : ''}
                {d.active ? '' : ' · Off'}
              </AppText>
            </View>
            <Icon name="caret-right" size={18} color={t.textSecondary} />
          </Pressable>
        ))}
        <Button title="Add a day" icon="plus" onPress={() => router.push('/admin/day-edit')} />
      </Column>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: Spacing.three, paddingVertical: 12, borderRadius: Radius.md },
});
