import { Link, router, useFocusEffect, useScrollToTop } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { PersonName } from '@/components/person-name';
import { AppText, Avatar, Button, Column, EmptyState, ErrorBanner, Loading } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { get, post } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { useMe } from '@/lib/session';
import type { Author, ConversationSummary } from '@/lib/types';

/** For an empty inbox: the people they follow, one tap away from a first hello. */
function StartChat() {
  const me = useMe();
  const t = useTheme();
  const [people, setPeople] = useState<Author[]>([]);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    get<{ users: Author[] }>(`/users/${me.snapname}/following`).then((r) => setPeople(r.users.slice(0, 20))).catch(() => {});
  }, [me.snapname]);
  const open = async (snapname: string) => {
    setOpening(true);
    setError(null);
    try {
      const { conversation } = await post<{ conversation: { id: number } }>(`/messages/with/${snapname}`);
      router.push({ pathname: '/messages/[id]', params: { id: conversation.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open the chat.');
    } finally {
      setOpening(false);
    }
  };
  return (
    <Column>
      <EmptyState
        icon="paper-plane-tilt"
        title="Say hello to someone"
        message={people.length ? 'Choose a friend to start your first chat.' : 'Find people you know, then tap Message on their profile.'}
        action={people.length ? undefined : <Button title="Find friends" icon="magnifying-glass" onPress={() => router.push('/search')} />}
      />
      {error && <View style={{ padding: Spacing.three }}><ErrorBanner message={error} /></View>}
      {people.map((u) => (
        <Pressable key={u.snapname} onPress={() => open(u.snapname)} disabled={opening} style={styles.row} accessibilityRole="button" accessibilityLabel={`Message ${u.snapname}`}>
          <Avatar user={u} size={44} showStatus />
          <View style={{ flex: 1 }}>
            <PersonName user={u} gap={t.background} />
            <AppText variant="caption" numberOfLines={1}>@{u.snapname}</AppText>
          </View>
          <Icon name="paper-plane-tilt" size={20} color={t.primary} />
        </Pressable>
      ))}
    </Column>
  );
}

/** Telepathy inbox. */
export default function InboxScreen() {
  const t = useTheme();
  const [items, setItems] = useState<ConversationSummary[] | null>(null);
  const list = useRef<FlatList<ConversationSummary>>(null);
  useScrollToTop(list);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      get<{ conversations: ConversationSummary[] }>('/messages')
        .then((r) => {
          setItems(r.conversations);
          setError(null);
        })
        .catch((e) => setError(e instanceof Error ? e.message : 'Could not load your chats.')),
    [],
  );

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (!items && error) {
    return (
      <EmptyState icon="paper-plane-tilt" title="Your chats didn’t load" message={error} action={<Button title="Try again" variant="secondary" onPress={load} />} />
    );
  }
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
      ListHeaderComponent={error ? <View style={{ padding: Spacing.three }}><ErrorBanner message={error} /></View> : null}
      ListEmptyComponent={
        <StartChat />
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
