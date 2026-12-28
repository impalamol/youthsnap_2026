import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform, SectionList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, Button, Column, EmptyState, ErrorBanner, Loading } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { api, get } from '@/lib/api';
import { displayName } from '@/lib/format';
import { syncReminders } from '@/lib/reminders';
import type { Reminder } from '@/lib/types';

interface Reminders {
  upcoming: Reminder[];
  past: Reminder[];
}

const ICONS: Record<string, string> = { Birthday: '🎂', Anniversary: '💍', Other: '📌' };
const dateTime = (ms: number) =>
  new Date(ms).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** SnapMeetings and SnapLifeEvents. */
export default function RemindersScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<Reminders | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      get<Reminders>('/reminders')
        .then(setData)
        .catch((e: Error) => {
          setData((cur) => cur ?? { upcoming: [], past: [] });
          setError(e.message);
        }),
    [],
  );
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (!data) return <Loading />;

  const remove = async (r: Reminder) => {
    setError(null);
    try {
      await api('DELETE', `/reminders/${r.id}`);
      syncReminders();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    }
  };
  const create = (kind: Reminder['kind']) => router.push({ pathname: '/reminder-edit', params: { kind } });

  return (
    <SectionList
      style={{ backgroundColor: t.background }}
      contentContainerStyle={{ paddingBottom: insets.bottom + Spacing.three }}
      sections={[
        { title: 'Coming up', data: data.upcoming },
        { title: 'Past', data: data.past },
      ].filter((s) => s.data.length > 0)}
      keyExtractor={(r) => String(r.id)}
      stickySectionHeadersEnabled={false}
      ListHeaderComponent={
        <Column style={{ padding: Spacing.three, gap: Spacing.two }}>
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <Button small icon="people-outline" title="SnapMeeting" onPress={() => create('meeting')} style={{ flex: 1 }} />
            <Button small icon="gift-outline" title="SnapLifeEvent" onPress={() => create('life_event')} style={{ flex: 1 }} />
          </View>
          {Platform.OS === 'web' && <AppText variant="caption">On your phone, reminders also ring when the app is closed.</AppText>}
          <ErrorBanner message={error} />
        </Column>
      }
      ListEmptyComponent={error ? null : <EmptyState icon="alarm-outline" title="No reminders yet" message="Plan a meeting, or never forget a birthday again." />}
      renderSectionHeader={({ section }) => (
        <Column style={{ paddingHorizontal: Spacing.three, paddingVertical: Spacing.two }}>
          <AppText variant="heading">{section.title}</AppText>
        </Column>
      )}
      renderItem={({ item: r }) => (
        <Column style={{ paddingHorizontal: Spacing.three, paddingBottom: Spacing.two }}>
          <View style={[styles.card, { backgroundColor: t.surface }]}>
            <AppText variant="label">
              {r.kind === 'meeting' ? '👥' : (ICONS[r.category] ?? '📌')} {r.title}
            </AppText>
            <AppText variant="small">
              {dateTime(r.eventAt)}
              {r.yearly ? ' · every year' : ''}
            </AppText>
            {r.withWhom ? <AppText variant="small" color="textSecondary">With {r.withWhom}</AppText> : null}
            {r.location ? <AppText variant="small" color="textSecondary">📍 {r.location}</AppText> : null}
            {r.message ? <AppText variant="small">{r.message}</AppText> : null}
            {!r.isOwner && <AppText variant="caption">Added by {displayName(r.owner)}</AppText>}
            {r.people.length > 0 && <AppText variant="caption">{r.people.map((u) => `@${u.snapname}`).join(', ')}</AppText>}
            <AppText variant="caption">⏰ {dateTime(r.remindAt)}</AppText>
            <View style={{ flexDirection: 'row', gap: Spacing.two }}>
              {r.isOwner && (
                <Button small variant="secondary" title="Edit" onPress={() => router.push({ pathname: '/reminder-edit', params: { kind: r.kind, id: r.id } })} />
              )}
              <Button small variant="ghost" title={r.isOwner ? 'Delete' : 'Leave'} onPress={() => remove(r)} />
            </View>
          </View>
        </Column>
      )}
    />
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Radius.lg, padding: Spacing.three, gap: Spacing.one },
});
