import { Link, useFocusEffect, useScrollToTop } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { PersonName } from '@/components/person-name';
import { AppText, Avatar, Column, EmptyState, Loading } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { get } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import type { ConversationSummary } from '@/lib/types';

/** Telepathy inbox. */
export default function InboxScreen() {
  const t = useTheme();
  const [items, setItems] = useState<ConversationSummary[] | null>(null);
  const list = useRef<FlatList<ConversationSummary>>(null);
  useScrollToTop(list);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    () =>
      get<{ conversations: ConversationSummary[] }>('/messages')
        .then((r) => setItems(r.conversations))
        .catch(() => setItems([])),
    [],
  );

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (!items) return <Loading />;

  return (
    <FlatList
      ref={list}
      style={{ backgroundColor: t.background }}
      data={items}
      keyExtractor={(c) => String(c.id)}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={t.primary}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }
      ListEmptyComponent={
        <EmptyState
          icon="paper-plane-tilt"
          title="No messages yet"
          message="Open someone's profile and tap Message to start a Telepathy chat."
        />
      }
      renderItem={({ item: c }) => (
        <Column>
          <Link href={{ pathname: '/messages/[id]', params: { id: c.id } }} asChild>
            <Pressable style={styles.row}>
              <Avatar user={c.with} size={52} showStatus />
              <View style={{ flex: 1, gap: 2 }}>
                <View style={styles.topLine}>
                  <View style={{ flex: 1 }}>
                    <PersonName user={c.with} gap={t.background} />
                  </View>
                  <AppText variant="caption">{timeAgo(c.lastMessage.createdAt)}</AppText>
                </View>
                <View style={styles.topLine}>
                  <AppText
                    variant="small"
                    numberOfLines={1}
                    color={c.unread ? 'text' : 'textSecondary'}
                    style={[{ flex: 1 }, c.unread > 0 && { fontWeight: '700' }]}>
                    {c.lastMessage.isMine ? 'You: ' : ''}
                    {c.lastMessage.body}
                  </AppText>
                  {c.unread > 0 && (
                    <View style={[styles.badge, { backgroundColor: t.primary }]}>
                      <AppText style={styles.badgeText}>{c.unread > 99 ? '99+' : c.unread}</AppText>
                    </View>
                  )}
                </View>
              </View>
            </Pressable>
          </Link>
        </Column>
      )}
    />
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two + 2 },
  topLine: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  badge: { minWidth: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '800', lineHeight: 14 },
});
