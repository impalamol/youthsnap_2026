import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, Share, StyleSheet, TextInput, View } from 'react-native';

import { KeyboardScreen } from '@/components/keyboard-screen';
import { AppText, Avatar, Button, Column, EmptyState, ErrorBanner, Loading } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { get, post as apiPost } from '@/lib/api';
import { displayName } from '@/lib/format';
import type { Author, Post } from '@/lib/types';

/** Send a post to people in Telepathy, or outside the app. */
export default function ShareScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [post, setPost] = useState<Post | null>(null);
  const [people, setPeople] = useState<Author[] | null>(null);
  const [status, setStatus] = useState<Record<string, 'sending' | 'sent'>>({});
  const [filter, setFilter] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([get<{ post: Post }>(`/posts/${id}`), get<{ users: Author[] }>('/messages/contacts')])
      .then(([p, c]) => {
        setPost(p.post);
        setPeople(c.users);
      })
      .catch((e: Error) => setError(e.message));
  }, [id]);

  if (!post || !people) return error ? <EmptyState icon="alert-circle-outline" title="Can’t share this post" message={error} /> : <Loading />;

  const send = async (user: Author) => {
    setError(null);
    setStatus((s) => ({ ...s, [user.snapname]: 'sending' }));
    try {
      const { conversation } = await apiPost<{ conversation: { id: number } }>(`/messages/with/${user.snapname}`);
      await apiPost(`/messages/${conversation.id}`, { postId: post.id, body: note.trim() });
      setStatus((s) => ({ ...s, [user.snapname]: 'sent' }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Not sent. Please try again.');
      setStatus(({ [user.snapname]: _failed, ...rest }) => rest);
    }
  };

  const shareOutside = () =>
    Share.share({ message: `${displayName(post.author)} on YouthSnap: ${post.title ?? post.body}`.slice(0, 280) }).catch(() => {});

  const q = filter.trim().toLowerCase();
  const shown = people.filter((u) => [u.snapname, u.name, u.nickname, u.nativeName].some((x) => x?.toLowerCase().includes(q)));

  return (
    <KeyboardScreen>
      <FlatList
        data={shown}
        keyExtractor={(u) => u.snapname}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
            <ErrorBanner message={error} />
            <TextInput
              value={filter}
              onChangeText={setFilter}
              placeholder="Search people"
              placeholderTextColor={t.textSecondary}
              style={[styles.input, { backgroundColor: t.surface, color: t.text }]}
              accessibilityLabel="Search people"
              autoCapitalize="none"
            />
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Add a message (optional)"
              placeholderTextColor={t.textSecondary}
              style={[styles.input, { backgroundColor: t.surface, color: t.text }]}
              accessibilityLabel="Message"
              maxLength={2000}
            />
            <Pressable onPress={shareOutside} style={styles.outside} accessibilityRole="button">
              <Ionicons name="share-social-outline" size={22} color={t.primary} />
              <AppText color="primary" variant="label">
                Share outside YouthSnap
              </AppText>
            </Pressable>
          </Column>
        }
        ListEmptyComponent={
          <EmptyState icon="people-outline" title={q ? 'No one found' : 'No one to send to yet'} message={q ? undefined : 'People you follow and chat with show up here.'} />
        }
        renderItem={({ item: u }) => (
          <Column style={styles.row}>
            <Avatar user={u} size={44} />
            <View style={{ flex: 1 }}>
              <AppText variant="label" numberOfLines={1}>
                {displayName(u)}
              </AppText>
              <AppText variant="caption">@{u.snapname}</AppText>
            </View>
            <Button
              small
              title={status[u.snapname] === 'sent' ? 'Sent' : 'Send'}
              variant={status[u.snapname] === 'sent' ? 'secondary' : 'primary'}
              loading={status[u.snapname] === 'sending'}
              disabled={!!status[u.snapname]}
              onPress={() => send(u)}
            />
          </Column>
        )}
      />
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 44, borderRadius: Radius.lg, paddingHorizontal: Spacing.three, fontSize: 15 },
  outside: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 40 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
});
