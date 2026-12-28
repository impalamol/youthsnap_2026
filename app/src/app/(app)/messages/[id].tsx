import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { KeyboardScreen } from '@/components/keyboard-screen';
import { AppText, Avatar, Column, EmptyState, ErrorBanner, Loading } from '@/components/ui';
import { MaxContentWidth, Radius, Spacing, useTheme } from '@/constants/theme';
import { get, post } from '@/lib/api';
import { activity, displayName, parseServerDate } from '@/lib/format';
import type { Author, ChatMessage } from '@/lib/types';

/** How often an open chat checks for new messages. Swap for WebSockets when traffic grows. */
const POLL_MS = 3000;

interface ChatState {
  with: Author;
  canSend: boolean;
  seenUpTo: number;
  messages: ChatMessage[];
}

interface ChatResponse {
  conversation: { with: Author; canSend: boolean; seenUpTo: number };
  messages: ChatMessage[];
}

const time = (value: string) => parseServerDate(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const [chat, setChat] = useState<ChatState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const lastId = useRef(0);

  // Initial load, then poll for newer messages.
  useEffect(() => {
    let cancelled = false;
    const merge = (res: ChatResponse) => {
      if (cancelled) return;
      setChat((cur) => {
        const known = new Set(cur?.messages.map((m) => m.id));
        const messages = [...(cur?.messages ?? []), ...res.messages.filter((m) => !known.has(m.id))];
        lastId.current = messages[messages.length - 1]?.id ?? 0;
        return { ...res.conversation, messages };
      });
    };
    get<ChatResponse>(`/messages/${id}`)
      .then(merge)
      .catch((e) => !cancelled && setLoadError(e.message));
    const timer = setInterval(() => {
      get<ChatResponse>(`/messages/${id}?after=${lastId.current}`).then(merge).catch(() => {});
    }, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [id]);

  if (loadError) return <EmptyState icon="chatbubble-ellipses-outline" title="Chat unavailable" message={loadError} />;
  if (!chat) return <Loading />;

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setSending(true);
    setError(null);
    try {
      const res = await post<{ message: ChatMessage }>(`/messages/${id}`, { body });
      setText('');
      setChat((cur) => {
        if (!cur || cur.messages.some((m) => m.id === res.message.id)) return cur;
        lastId.current = Math.max(lastId.current, res.message.id);
        return { ...cur, messages: [...cur.messages, res.message] };
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Message not sent.');
    } finally {
      setSending(false);
    }
  };

  const lastMine = [...chat.messages].reverse().find((m) => m.isMine);
  const status = activity(chat.with.activityStatus);
  const reversed = [...chat.messages].reverse();

  return (
    <KeyboardScreen>
      <Stack.Screen
        options={{
          headerTitle: () => (
            <Pressable
              onPress={() => router.push({ pathname: '/user/[snapname]', params: { snapname: chat.with.snapname } })}
              style={styles.headerTitle}
              accessibilityRole="link">
              <Avatar user={chat.with} size={32} />
              <View>
                <AppText variant="label" numberOfLines={1}>
                  {displayName(chat.with)}
                </AppText>
                <AppText variant="caption" numberOfLines={1}>
                  {status.emoji} {status.label}
                </AppText>
              </View>
            </Pressable>
          ),
        }}
      />
        <FlatList
          inverted
          data={reversed}
          keyExtractor={(m) => String(m.id)}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <View style={[styles.empty, { transform: [{ scaleY: -1 }] }]}>
              <Avatar user={chat.with} size={72} />
              <AppText variant="heading">{displayName(chat.with)}</AppText>
              <AppText color="textSecondary">Say namaste 👋</AppText>
            </View>
          }
          renderItem={({ item: m }) => (
            <View style={[styles.bubbleRow, { justifyContent: m.isMine ? 'flex-end' : 'flex-start' }]}>
              <View style={{ maxWidth: '80%', alignItems: m.isMine ? 'flex-end' : 'flex-start', gap: 2 }}>
                <View
                  style={[
                    styles.bubble,
                    m.isMine
                      ? { backgroundColor: t.primary, borderBottomRightRadius: 4 }
                      : { backgroundColor: t.surfaceStrong, borderBottomLeftRadius: 4 },
                  ]}>
                  <AppText style={{ color: m.isMine ? t.primaryText : t.text }}>{m.body}</AppText>
                </View>
                <AppText variant="caption">
                  {time(m.createdAt)}
                  {m.id === lastMine?.id ? (chat.seenUpTo >= m.id ? ' · Seen' : ' · Sent') : ''}
                </AppText>
              </View>
            </View>
          )}
        />

        <Column style={[styles.composer, { borderTopColor: t.border }]}>
          <ErrorBanner message={error} />
          {chat.canSend ? (
            <View style={[styles.inputRow, { backgroundColor: t.surface }]}>
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder="Message…"
                placeholderTextColor={t.textSecondary}
                style={[styles.input, { color: t.text }]}
                multiline
                maxLength={2000}
                accessibilityLabel="Message"
                onSubmitEditing={send}
                submitBehavior="submit"
              />
              <Pressable onPress={send} disabled={sending || !text.trim()} hitSlop={8} accessibilityLabel="Send message">
                <Ionicons name="send" size={22} color={text.trim() ? t.primary : t.textSecondary} />
              </Pressable>
            </View>
          ) : (
            <AppText color="textSecondary" style={{ textAlign: 'center' }}>
              You can’t send messages in this chat.
            </AppText>
          )}
        </Column>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  headerTitle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, maxWidth: 260 },
  list: { padding: Spacing.three, gap: Spacing.two, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', flexGrow: 1 },
  empty: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.six },
  bubbleRow: { flexDirection: 'row' },
  bubble: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: Radius.lg },
  composer: { borderTopWidth: StyleSheet.hairlineWidth, padding: Spacing.three, gap: Spacing.two },
  inputRow: { flexDirection: 'row', alignItems: 'center', borderRadius: Radius.lg, paddingHorizontal: Spacing.three, gap: Spacing.two },
  input: { flex: 1, minHeight: 44, maxHeight: 120, paddingVertical: 10, fontSize: 15 },
});
