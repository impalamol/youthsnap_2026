import { useEffect, useState } from 'react';
import { SectionList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AuthorLine } from '@/components/post-card';
import { AppText, Button, Column, EmptyState, ErrorBanner, Loading } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { api, get } from '@/lib/api';
import type { Author } from '@/lib/types';

interface Buddies {
  buddies: Author[];
  received: Author[];
  sent: Author[];
}

/** Close friends, and requests waiting for an answer. */
export default function BuddiesScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<Buddies | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    get<Buddies>('/buddies')
      .then(setData)
      .catch((e: Error) => {
        setData({ buddies: [], received: [], sent: [] });
        setError(e.message);
      });
  }, []);

  if (!data) return <Loading />;

  const change = async (user: Author, add: boolean) => {
    setError(null);
    try {
      await api(add ? 'POST' : 'DELETE', `/buddies/${user.snapname}`);
      setData(await get<Buddies>('/buddies'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    }
  };

  const sections = [
    { key: 'received' as const, title: 'Want to be your Best Buddy', data: data.received },
    { key: 'buddies' as const, title: 'Your Best Buddies', data: data.buddies },
    { key: 'sent' as const, title: 'Waiting for an answer', data: data.sent },
  ].filter((s) => s.data.length > 0);

  return (
    <SectionList
      style={{ backgroundColor: t.background }}
      contentContainerStyle={{ paddingBottom: insets.bottom + Spacing.three }}
      sections={sections}
      keyExtractor={(u) => u.snapname}
      stickySectionHeadersEnabled={false}
      ListHeaderComponent={
        <Column style={{ padding: Spacing.three, gap: Spacing.two }}>
          <AppText variant="caption">Best Buddies are your closest friends. You both have to say yes. To add someone, open their profile and tap •••.</AppText>
          <ErrorBanner message={error} />
        </Column>
      }
      ListEmptyComponent={error ? null : <EmptyState icon="hand-heart" title="No Best Buddies yet" message="Add your best friends from their profiles." />}
      renderSectionHeader={({ section }) => (
        <Column style={{ paddingHorizontal: Spacing.three, paddingTop: Spacing.three }}>
          <AppText variant="heading">{section.title}</AppText>
        </Column>
      )}
      renderItem={({ item, section }) => (
        <Column>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <AuthorLine author={item} />
            </View>
            {section.key === 'received' && <Button small title="Accept" onPress={() => change(item, true)} />}
            <Button
              small
              variant="secondary"
              title={section.key === 'buddies' ? 'Remove' : section.key === 'sent' ? 'Take back' : 'Delete'}
              onPress={() => change(item, false)}
            />
          </View>
        </Column>
      )}
    />
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
});
