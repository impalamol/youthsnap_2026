import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';

import { PersonName } from '@/components/person-name';
import { ComposerInput } from '@/components/text';
import { Icon } from '@/components/icon';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { Sheet } from '@/components/sheet';
import { AppText, Avatar, Button, Column, EmptyState, ErrorBanner, Loading, UploadProgress } from '@/components/ui';
import { VoiceBubble, VoiceRecorder, type VoiceClip } from '@/components/voice-message';
import { MaxContentWidth, Radius, Spacing, useTheme } from '@/constants/theme';
import { api, get, mediaUri, post, uploadMedia } from '@/lib/api';
import { takePhoto } from '@/lib/camera';
import { activity, displayName, parseServerDate } from '@/lib/format';
import { copy, tick } from '@/lib/touch';
import type { Author, ChatMessage, MessageReaction } from '@/lib/types';

/** How often an open chat checks for new messages. Swap for WebSockets when traffic grows. */
const POLL_MS = 3000;

interface ChatState {
  with: Author;
  canSend: boolean;
  canSendMedia: boolean;
  seenUpTo: number;
  messages: ChatMessage[];
  reactions: Record<number, MessageReaction[]>;
}

/** The newest messages: brings reactions, and shows which ones were unsent. */
type Recent = { id: number; unsent: boolean; reactions: MessageReaction[] }[];

function withRecent(messages: ChatMessage[], recent: Recent) {
  const gone = new Set(recent.filter((x) => x.unsent).map((x) => x.id));
  return {
    messages: messages.map((m) => (gone.has(m.id) ? { ...m, kind: 'unsent' as const, body: '', mediaUrl: null, post: null, replyTo: null } : m)),
    reactions: Object.fromEntries(recent.map((x) => [x.id, x.reactions])),
  };
}

const REACTIONS = ['❤️', '😂', '😮', '😢', '😡', '👍'];

interface ChatResponse {
  recent: Recent;
  conversation: { with: Author; canSend: boolean; canSendMedia: boolean; seenUpTo: number };
  messages: ChatMessage[];
}

const time = (value: string) => parseServerDate(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const [chat, setChat] = useState<ChatState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reported, setReported] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [unsent, setUnsent] = useState<VoiceClip | null>(null);
  const [held, setHeld] = useState<ChatMessage | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [playingId, setPlayingId] = useState<number | null>(null);
  /** Last message the server gave us. Your own sends don't move it, or it could skip one that arrived just before. */
  const lastId = useRef(0);

  // Initial load, then poll for newer messages.
  useEffect(() => {
    let cancelled = false;
    const merge = (res: ChatResponse) => {
      if (cancelled) return;
      lastId.current = Math.max(lastId.current, ...res.messages.map((m) => m.id));
      setChat((cur) => {
        const known = new Set(cur?.messages.map((m) => m.id));
        // Sorted, because a message that came in just before one of yours can load after it.
        const messages = [...(cur?.messages ?? []), ...res.messages.filter((m) => !known.has(m.id))].sort((a, b) => a.id - b.id);
        return { ...res.conversation, ...withRecent(messages, res.recent) };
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

  if (loadError) return <EmptyState icon="chat-circle-dots" title="Chat unavailable" message={loadError} />;
  if (!chat) return <Loading />;

  const deliver = async (message: { body?: string; mediaUrl?: string; voiceMs?: number }) => {
    const res = await post<{ message: ChatMessage }>(`/messages/${id}`, { ...message, replyTo: replyTo?.id });
    setReplyTo(null);
    setChat((cur) => {
      if (!cur || cur.messages.some((m) => m.id === res.message.id)) return cur;
      return { ...cur, messages: [...cur.messages, res.message] };
    });
  };

  const attempt = async (work: () => Promise<void>) => {
    setSending(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Message not sent.');
    } finally {
      setSending(false);
      setProgress(null);
    }
  };

  const change = async (work: () => Promise<{ recent: Recent }>) => {
    setError(null);
    try {
      const { recent } = await work();
      setChat((cur) => cur && { ...cur, ...withRecent(cur.messages, recent) });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    }
  };
  const react = (m: ChatMessage, emoji: string) => {
    setHeld(null);
    const mine = chat.reactions[m.id]?.some((x) => x.isMine && x.emoji === emoji);
    tick();
    change(() => api('PUT', `/messages/${id}/${m.id}/reaction`, { emoji: mine ? null : emoji }));
  };
  const unsend = (m: ChatMessage) =>
    change(() => api('DELETE', `/messages/${id}/${m.id}`));

  const report = (m: ChatMessage) =>
    post('/reports', { targetType: 'message', targetId: m.id, reason: 'Reported message' }).then(
      () => setReported(true),
      () => setError('The report was not sent. Try again.'),
    );

  const send = () => {
    const body = text.trim();
    if (!body || sending) return;
    attempt(async () => {
      await deliver({ body });
      setText('');
    });
  };

  const sendPhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (!res.canceled) deliverPhoto(res.assets[0]);
  };

  const shootPhoto = () =>
    attempt(async () => {
      const asset = await takePhoto();
      if (asset) await uploadPhoto(asset);
    });

  const deliverPhoto = (asset: ImagePicker.ImagePickerAsset) => attempt(() => uploadPhoto(asset));

  const uploadPhoto = async (asset: ImagePicker.ImagePickerAsset) => {
    setProgress(0);
    await deliver({ mediaUrl: (await uploadMedia(asset, setProgress)).url });
  };

  const sendVoice = (clip: VoiceClip) => {
    setRecording(false);
    // Kept until it has gone out, so a dropped connection doesn't cost the recording.
    setUnsent(clip);
    attempt(async () => {
      setProgress(0);
      const { url } = await uploadMedia(clip, setProgress);
      await deliver({ mediaUrl: url, voiceMs: clip.durationMs });
      setUnsent(null);
    });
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
                <PersonName user={chat.with} />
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
              <Pressable
                onLongPress={() => m.kind !== 'unsent' && setHeld(m)}
                accessibilityActions={[{ name: 'longpress', label: 'Message options' }]}
                onAccessibilityAction={() => m.kind !== 'unsent' && setHeld(m)}
                style={{ maxWidth: '80%', alignItems: m.isMine ? 'flex-end' : 'flex-start', gap: 2 }}>
                {m.replyTo && (
                  <View style={[styles.quote, { borderLeftColor: t.primary }]}>
                    <AppText variant="caption" numberOfLines={2}>
                      {m.replyTo.isMine ? 'You' : displayName(chat.with)}: {m.replyTo.body}
                    </AppText>
                  </View>
                )}
                {m.kind === 'unsent' && <AppText color="textSecondary" style={{ fontStyle: 'italic' }}>Message unsent</AppText>}
                {m.kind === 'voice' && m.mediaUrl && (
                  <VoiceBubble
                    url={m.mediaUrl}
                    durationMs={m.durationMs ?? 1}
                    isMine={m.isMine}
                    active={playingId === m.id}
                    onLongPress={() => setHeld(m)}
                    onStart={() => setPlayingId(m.id)}
                    onEnd={() => setPlayingId((cur) => (cur === m.id ? null : cur))}
                  />
                )}
                {m.kind === 'photo' && m.mediaUrl && (
                  <Pressable onPress={() => setViewing(m.mediaUrl)} onLongPress={() => setHeld(m)} accessibilityRole="imagebutton" accessibilityLabel="Open photo">
                    <Image source={{ uri: mediaUri(m.mediaUrl) }} style={[styles.photo, { backgroundColor: t.surface }]} contentFit="cover" transition={150} />
                  </Pressable>
                )}
                {m.kind === 'post' && <SharedPost post={m.post} onLongPress={() => setHeld(m)} />}
                {m.body ? (
                  <View
                    style={[
                      styles.bubble,
                      m.isMine
                        ? { backgroundColor: t.primary, borderBottomRightRadius: 4 }
                        : { backgroundColor: t.surfaceStrong, borderBottomLeftRadius: 4 },
                    ]}>
                    <AppText style={{ color: m.isMine ? t.primaryText : t.text }}>{m.body}</AppText>
                  </View>
                ) : null}
                <AppText variant="caption">
                  {time(m.createdAt)}
                  {m.id === lastMine?.id ? (chat.seenUpTo >= m.id ? ' · Seen' : ' · Sent') : ''}
                </AppText>
                {!!chat.reactions[m.id]?.length && (
                  <View style={[styles.reactions, { backgroundColor: t.surface, borderColor: t.border }]}>
                    <AppText variant="small">{chat.reactions[m.id].map((x) => x.emoji).join(' ')}</AppText>
                  </View>
                )}
              </Pressable>
            </View>
          )}
        />

        <Column style={[styles.composer, { borderTopColor: t.border }]}>
          <ErrorBanner message={error} />
          {replyTo && (
            <View style={styles.unsent}>
              <AppText variant="caption" numberOfLines={1} style={{ flex: 1 }}>
                Replying to {replyTo.isMine ? 'yourself' : displayName(chat.with)}: {replyTo.body || KIND_LABEL[replyTo.kind]}
              </AppText>
              <Pressable onPress={() => setReplyTo(null)} hitSlop={10} accessibilityLabel="Cancel reply">
                <Icon name="x" size={16} color={t.textSecondary} />
              </Pressable>
            </View>
          )}
          <UploadProgress value={progress} />
          {unsent && !sending && !recording && (
            <View style={styles.unsent}>
              <AppText variant="small" style={{ flex: 1 }}>
                Voice message not sent
              </AppText>
              <Button small title="Delete" variant="ghost" onPress={() => setUnsent(null)} />
              <Button small title="Try again" onPress={() => sendVoice(unsent)} />
            </View>
          )}
          {chat.canSend && recording ? (
            <VoiceRecorder
              onSend={sendVoice}
              onCancel={() => setRecording(false)}
              onError={(message) => {
                setRecording(false);
                setError(message);
              }}
            />
          ) : chat.canSend ? (
            <View style={[styles.inputRow, { backgroundColor: t.surface }]}>
              {chat.canSendMedia && (
                <Pressable onPress={shootPhoto} disabled={sending} hitSlop={8} accessibilityLabel="Take a photo">
                  <Icon name="camera" size={22} color={sending ? t.textSecondary : t.primary} />
                </Pressable>
              )}
              {chat.canSendMedia && (
                <Pressable onPress={sendPhoto} disabled={sending} hitSlop={8} accessibilityLabel="Send a photo">
                  <Icon name="image" size={20} color={sending ? t.textSecondary : t.primary} />
                </Pressable>
              )}
              <ComposerInput
                value={text}
                onChangeText={setText}
                placeholder="Message…"
                placeholderTextColor={t.textSecondary}
                style={{ color: t.text }}
                maxLength={2000}
                accessibilityLabel="Message"
                onSubmitEditing={send}
                submitBehavior="submit"
              />
              {chat.canSendMedia && !text.trim() ? (
                <Pressable
                  onPress={() => {
                    setError(null);
                    setPlayingId(null);
                    setRecording(true);
                  }}
                  disabled={sending}
                  hitSlop={8}
                  accessibilityLabel="Record a voice message">
                  <Icon name="microphone" size={22} color={sending ? t.textSecondary : t.primary} />
                </Pressable>
              ) : (
                <Pressable onPress={send} disabled={sending || !text.trim()} hitSlop={8} accessibilityLabel="Send message">
                  <Icon name="paper-plane-right-fill" size={20} color={text.trim() ? t.primary : t.textSecondary} />
                </Pressable>
              )}
            </View>
          ) : (
            <AppText color="textSecondary" style={{ textAlign: 'center' }}>
              You can’t send messages in this chat.
            </AppText>
          )}
        </Column>

      <Sheet
        visible={!!held}
        onClose={() => setHeld(null)}
        actions={
          held
            ? [
                ...(chat.canSend ? [{ label: 'Reply', icon: 'chat-circle' as const, onPress: () => setReplyTo(held) }] : []),
                ...(held.body ? [{ label: 'Copy', icon: 'copy' as const, onPress: () => copy(held.body) }] : []),
                ...(held.isMine
                  ? [{ label: 'Unsend for both of you', icon: 'trash' as const, destructive: true, onPress: () => unsend(held) }]
                  : [{ label: 'Report', icon: 'flag' as const, destructive: true, onPress: () => report(held) }]),
              ]
            : []
        }>
        {held && chat.canSend && (
          <View style={styles.emojis}>
            {REACTIONS.map((emoji) => (
              <Pressable
                key={emoji}
                onPress={() => react(held, emoji)}
                style={[styles.emoji, chat.reactions[held.id]?.some((x) => x.isMine && x.emoji === emoji) && { backgroundColor: t.surfaceStrong }]}
                accessibilityRole="button"
                accessibilityLabel={`React with ${emoji}`}>
                <AppText style={{ fontSize: 26, lineHeight: 34 }}>{emoji}</AppText>
              </Pressable>
            ))}
          </View>
        )}
      </Sheet>
      <Sheet visible={reported} onClose={() => setReported(false)} title="Reported. Thank you.">
        <AppText color="textSecondary">We’ll look at this message. {displayName(chat.with)} isn’t told. You can also block them on their profile.</AppText>
      </Sheet>
      <Modal visible={!!viewing} transparent animationType="fade" onRequestClose={() => setViewing(null)}>
        <Pressable style={styles.viewer} onPress={() => setViewing(null)} accessibilityLabel="Close photo">
          {viewing && <Image source={{ uri: mediaUri(viewing) }} style={StyleSheet.absoluteFill} contentFit="contain" />}
        </Pressable>
      </Modal>
    </KeyboardScreen>
  );
}

/** Preview of a post shared in the chat. */
function SharedPost({ post: shared, onLongPress }: { post: ChatMessage['post']; onLongPress: () => void }) {
  const t = useTheme();
  if (!shared) {
    return (
      <View style={[styles.shared, styles.unavailable, { borderColor: t.border }]}>
        <AppText variant="small" color="textSecondary">
          This post isn’t available to you.
        </AppText>
      </View>
    );
  }
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/post/[id]', params: { id: shared.id } })}
      onLongPress={onLongPress}
      style={[styles.shared, { borderColor: t.border, backgroundColor: t.surface }]}
      accessibilityRole="link">
      {shared.coverUrl && <Image source={{ uri: mediaUri(shared.coverUrl) }} style={styles.sharedCover} contentFit="cover" />}
      <View style={{ padding: Spacing.two + 2, gap: 2 }}>
        <AppText variant="caption">
          {shared.kind === 'video' ? '🎬 ' : ''}@{shared.author.snapname}
        </AppText>
        <AppText variant="small" numberOfLines={3}>
          {shared.title || shared.body || 'Open post'}
        </AppText>
      </View>
    </Pressable>
  );
}

const KIND_LABEL = { text: '', photo: 'Photo', post: 'Post', voice: 'Voice message', unsent: '' };

const styles = StyleSheet.create({
  quote: { borderLeftWidth: 3, paddingLeft: Spacing.two, marginBottom: 2 },
  reactions: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 8, paddingVertical: 2 },
  emojis: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: Spacing.two },
  emoji: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  unsent: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  headerTitle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, maxWidth: 260 },
  list: { padding: Spacing.three, gap: Spacing.two, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', flexGrow: 1 },
  empty: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.six },
  bubbleRow: { flexDirection: 'row' },
  bubble: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: Radius.lg },
  photo: { width: 220, height: 260, borderRadius: Radius.lg },
  shared: { width: 220, borderRadius: Radius.lg, borderWidth: 1, overflow: 'hidden' },
  sharedCover: { width: '100%', height: 200 },
  unavailable: { padding: Spacing.three, borderStyle: 'dashed' },
  viewer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.95)' },
  composer: { borderTopWidth: StyleSheet.hairlineWidth, padding: Spacing.three, gap: Spacing.two },
  inputRow: { flexDirection: 'row', alignItems: 'center', borderRadius: Radius.lg, paddingHorizontal: Spacing.three, gap: Spacing.two },
});
