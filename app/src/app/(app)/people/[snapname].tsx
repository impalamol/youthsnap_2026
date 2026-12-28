import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AuthorLine } from '@/components/post-card';
import { Button, Column, EmptyState, Loading } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { api, get } from '@/lib/api';
import { useMe } from '@/lib/session';
import type { Author } from '@/lib/types';

/** Who follows someone, or who they follow (?list=followers | following). */
export default function PeopleScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { snapname, list } = useLocalSearchParams<{ snapname: string; list: 'followers' | 'following' }>();
  const [users, setUsers] = useState<Author[] | null>(null);
  const me = useMe();
  const canRemove = list === 'followers' && snapname === me.snapname;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    get<{ users: Author[] }>(`/users/${snapname}/${list}`)
      .then((r) => setUsers(r.users))
      .catch((e: Error) => setError(e.message));
  }, [snapname, list]);

  const remove = async (user: Author) => {
    try {
      await api('DELETE', `/users/${user.snapname}/follower`);
      setUsers((all) => all && all.filter((u) => u.snapname !== user.snapname));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: list === 'followers' ? 'Followers' : 'Following' }} />
      <FlatList
        style={{ backgroundColor: t.background }}
        contentContainerStyle={{ paddingBottom: insets.bottom + Spacing.three }}
        data={users ?? []}
        keyExtractor={(u) => u.snapname}
        ListEmptyComponent={
          error ? (
            <EmptyState icon="cloud-offline-outline" title="Couldn’t load this list" message={error} />
          ) : users ? (
            <EmptyState icon="people-outline" title={list === 'followers' ? 'No followers yet' : 'Not following anyone yet'} />
          ) : (
            <Loading />
          )
        }
        renderItem={({ item }) => (
          <Column>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <AuthorLine author={item} />
              </View>
              {canRemove && <Button small title="Remove" variant="secondary" onPress={() => remove(item)} />}
            </View>
          </Column>
        )}
      />
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
});
