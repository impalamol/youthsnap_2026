import { useEffect, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AuthorLine } from '@/components/post-card';
import { Button, Column, EmptyState, ErrorBanner, Loading } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { api, get } from '@/lib/api';
import type { Author } from '@/lib/types';

/** People waiting to follow a private account. */
export default function FollowRequestsScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [users, setUsers] = useState<Author[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    get<{ users: Author[] }>('/users/me/follow-requests')
      .then((r) => setUsers(r.users))
      .catch((e: Error) => {
        setUsers([]);
        setError(e.message);
      });
  }, []);

  const answer = async (user: Author, accept: boolean) => {
    setError(null);
    try {
      await api(accept ? 'POST' : 'DELETE', `/users/${user.snapname}/follow-request`);
      setUsers((list) => list && list.filter((u) => u.snapname !== user.snapname));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    }
  };

  if (!users) return <Loading />;

  return (
    <FlatList
      style={{ backgroundColor: t.background }}
      contentContainerStyle={{ paddingBottom: insets.bottom + Spacing.three }}
      data={users}
      keyExtractor={(u) => u.snapname}
      ListHeaderComponent={
        error ? (
          <Column style={{ padding: Spacing.three }}>
            <ErrorBanner message={error} />
          </Column>
        ) : null
      }
      ListEmptyComponent={
        error ? null : <EmptyState icon="person-add-outline" title="No follow requests" message="When your account is private, people who want to follow you show up here." />
      }
      renderItem={({ item }) => (
        <Column>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <AuthorLine author={item} />
            </View>
            <Button small title="Accept" onPress={() => answer(item, true)} />
            <Button small title="Delete" variant="secondary" onPress={() => answer(item, false)} />
          </View>
        </Column>
      )}
    />
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
});
