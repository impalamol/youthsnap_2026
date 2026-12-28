import { useEffect, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, Avatar, Button, Column, EmptyState, ErrorBanner, Loading } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { api, get } from '@/lib/api';
import { displayName } from '@/lib/format';
import type { Author } from '@/lib/types';

export default function BlockedScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [users, setUsers] = useState<Author[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    get<{ users: Author[] }>('/users/me/blocked')
      .then((r) => setUsers(r.users))
      .catch((e: Error) => {
        setUsers([]);
        setError(e.message);
      });
  }, []);

  const unblock = async (user: Author) => {
    setError(null);
    try {
      await api('DELETE', `/users/${user.snapname}/block`);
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
      ListEmptyComponent={error ? null : <EmptyState icon="ban-outline" title="Nobody is blocked" message="People you block can’t see your profile or message you." />}
      renderItem={({ item }) => (
        <Column>
          {/* No link to the profile: it can't be opened while they are blocked. */}
          <View style={styles.row}>
            <Avatar user={item} size={40} />
            <View style={{ flex: 1 }}>
              <AppText variant="label">{displayName(item)}</AppText>
              <AppText variant="caption">@{item.snapname}</AppText>
            </View>
            <Button small title="Unblock" variant="secondary" onPress={() => unblock(item)} />
          </View>
        </Column>
      )}
    />
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
});
