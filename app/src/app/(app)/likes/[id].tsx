import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FollowButton } from '@/components/person-name';
import { AuthorLine } from '@/components/post-card';
import { Column, EmptyState, Loading } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { get } from '@/lib/api';
import type { Author } from '@/lib/types';

/** Who liked a post. */
export default function LikesScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [users, setUsers] = useState<Author[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    get<{ users: Author[] }>(`/posts/${id}/likes`)
      .then((r) => setUsers(r.users))
      .catch((e: Error) => setError(e.message));
  }, [id]);

  return (
    <FlatList
      style={{ backgroundColor: t.surface }}
      contentContainerStyle={{ paddingVertical: Spacing.two, paddingBottom: insets.bottom + Spacing.three }}
      data={users ?? []}
      keyExtractor={(u) => u.snapname}
      ListEmptyComponent={
        error ? <EmptyState icon="cloud-slash" title="Couldn’t load the likes" message={error} /> : users ? <EmptyState icon="heart" title="No likes yet" /> : <Loading />
      }
      renderItem={({ item }) => (
        <Column>
          <View style={{ paddingHorizontal: Spacing.three, paddingVertical: Spacing.two }}>
            <AuthorLine author={item} right={<FollowButton snapname={item.snapname} />} />
          </View>
        </Column>
      )}
    />
  );
}
