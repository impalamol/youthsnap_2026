import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { TextInput } from '@/components/text';
import { Icon } from '@/components/icon';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { AuthorLine } from '@/components/post-card';
import { ReportLink } from '@/components/report-link';
import { TagPicker } from '@/components/tag-picker';
import { AppText, Button, Chip, Column, EmptyState, ErrorBanner, Loading } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { get, post } from '@/lib/api';
import { useMe } from '@/lib/session';
import type { Author, Discussion, DiscussionReply } from '@/lib/types';

export default function DiscussionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const me = useMe();
  const [data, setData] = useState<{ discussion: Discussion; replies: DiscussionReply[] } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [stance, setStance] = useState<'with' | 'against' | null>(null);
  const [sending, setSending] = useState(false);
  const [inviting, setInviting] = useState(false);

  const load = useCallback(
    () =>
      get<{ discussion: Discussion; replies: DiscussionReply[] }>(`/discussions/${id}`)
        .then(setData)
        .catch((e) => setLoadError(e.message)),
    [id],
  );

  useEffect(() => {
    load();
  }, [load]);

  if (loadError) return <EmptyState icon="warning-circle" title="Discussion unavailable" message={loadError} />;
  if (!data) return <Loading />;
  const { discussion: d, replies } = data;
  const isDebate = d.kind === 'debate';

  const send = async () => {
    setError(null);
    setSending(true);
    try {
      await post(`/discussions/${id}/replies`, { body: text.trim(), stance: isDebate ? stance : undefined });
      setText('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reply.');
    } finally {
      setSending(false);
    }
  };

  const invite = async (people: Author[]) => {
    setInviting(false);
    if (people.length === 0) return;
    setError(null);
    try {
      const res = await post<{ discussion: Discussion }>(`/discussions/${id}/invites`, { invite: people.map((u) => u.snapname) });
      setData((cur) => cur && { ...cur, discussion: res.discussion });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not invite.');
    }
  };

  const vote = async (r: DiscussionReply) => {
    const res = await post<{ voted: boolean }>(`/discussions/${id}/replies/${r.id}/vote`);
    setData((cur) =>
      cur && {
        ...cur,
        replies: cur.replies.map((x) => (x.id === r.id ? { ...x, voted: res.voted, votes: x.votes + (res.voted ? 1 : -1) } : x)),
      },
    );
  };

  return (
    <KeyboardScreen>
        <ScrollView keyboardShouldPersistTaps="handled">
          <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
            <AppText variant="caption" color="primary" style={{ fontWeight: '800' }}>
              {isDebate ? '⚖️ DEBATE' : '💬 DISCUSSION'} · {d.category}
              {d.ageGroup !== 'all' ? `: ${d.ageGroup}` : d.categoryDetail ? `: ${d.categoryDetail}` : ''}
            </AppText>
            <AppText variant="title" style={{ fontSize: 18, lineHeight: 26 }}>
              {d.topic}
            </AppText>
            {d.description ? <AppText color="textSecondary">{d.description}</AppText> : null}
            <AuthorLine author={d.author} createdAt={d.createdAt} />
            {isDebate && (
              <View style={styles.score}>
                <View style={[styles.side, { backgroundColor: t.debateWith }]}>
                  <AppText variant="heading">{d.withCount}</AppText>
                  <AppText variant="caption">With the topic</AppText>
                </View>
                <View style={[styles.side, { backgroundColor: t.debateAgainst }]}>
                  <AppText variant="heading">{d.againstCount}</AppText>
                  <AppText variant="caption">Against the topic</AppText>
                </View>
              </View>
            )}
            {!d.isAuthor && <ReportLink type="discussion" id={d.id} />}
            {d.isAuthor && !d.ended && (
              <View style={{ flexDirection: 'row', gap: Spacing.two }}>
              <Button small icon="user-plus" title={d.invited ? `Invite (${d.invited})` : 'Invite'} onPress={() => setInviting(true)} />
              <Button
                small
                variant="secondary"
                title="End discussion"
                onPress={async () => {
                  await post(`/discussions/${id}/end`);
                  load();
                }}
              />
              </View>
            )}

            <AppText variant="heading" style={{ marginTop: Spacing.two }}>
              {replies.length} {replies.length === 1 ? 'reply' : 'replies'}
            </AppText>
            {replies.map((r) => (
              <View
                key={r.id}
                style={[
                  styles.reply,
                  { backgroundColor: r.stance === 'with' ? t.debateWith : r.stance === 'against' ? t.debateAgainst : t.surface },
                ]}>
                <AuthorLine author={r.author} createdAt={r.createdAt} />
                {r.stance && (
                  <AppText variant="caption" style={{ fontWeight: '700' }}>
                    {r.stance === 'with' ? '👍 With the topic' : '👎 Against the topic'}
                  </AppText>
                )}
                <AppText>{r.body}</AppText>
                <View style={styles.replyMeta}>
                <Pressable onPress={() => vote(r)} style={styles.vote} hitSlop={8} accessibilityRole="button" accessibilityLabel={r.voted ? 'Remove vote' : 'Vote'}>
                  <Icon name={r.voted ? 'arrow-circle-up-fill' : 'arrow-circle-up'} size={22} color={r.voted ? t.primary : t.textSecondary} />
                  <AppText variant="small" color={r.voted ? 'primary' : 'textSecondary'}>
                    {r.votes}
                  </AppText>
                </Pressable>
                {r.author.snapname !== me.snapname && <ReportLink type="discussion_reply" id={r.id} />}
                </View>
              </View>
            ))}
          </Column>
        </ScrollView>

        {d.ended ? (
          <Column style={[styles.composer, { borderTopColor: t.border }]}>
            <AppText color="textSecondary" style={{ textAlign: 'center' }}>
              This discussion has ended. Replies are closed.
            </AppText>
          </Column>
        ) : (
          <Column style={[styles.composer, { borderTopColor: t.border }]}>
            <ErrorBanner message={error} />
            {isDebate && (
              <View style={{ flexDirection: 'row', gap: Spacing.two }}>
                <Chip label="👍 With" selected={stance === 'with'} onPress={() => setStance('with')} />
                <Chip label="👎 Against" selected={stance === 'against'} onPress={() => setStance('against')} />
              </View>
            )}
            <View style={[styles.inputRow, { backgroundColor: t.surface }]}>
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder={isDebate && !stance ? 'Pick a side, then make your point…' : 'Add your reply…'}
                placeholderTextColor={t.textSecondary}
                style={[styles.input, { color: t.text }]}
                multiline
                maxLength={2000}
                accessibilityLabel="Reply"
              />
              <Pressable
                onPress={send}
                disabled={sending || !text.trim() || (isDebate && !stance)}
                hitSlop={8}
                accessibilityLabel="Send reply">
                <Icon name="paper-plane-right-fill" size={22} color={text.trim() && (!isDebate || stance) ? t.primary : t.textSecondary} />
              </Pressable>
            </View>
          </Column>
        )}
      {inviting && (
        <TagPicker plain contacts title="Invite people" initial={[]} max={50} onCancel={() => setInviting(false)} onDone={(people) => invite(people.map((x) => x.user))} />
      )}
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  score: { flexDirection: 'row', gap: Spacing.two },
  side: { flex: 1, padding: Spacing.three, borderRadius: Radius.md, alignItems: 'center' },
  reply: { padding: Spacing.three, borderRadius: Radius.md, gap: Spacing.two },
  replyMeta: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  vote: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
  composer: { borderTopWidth: StyleSheet.hairlineWidth, padding: Spacing.three, gap: Spacing.two },
  inputRow: { flexDirection: 'row', alignItems: 'center', borderRadius: Radius.lg, paddingHorizontal: Spacing.three, gap: Spacing.two },
  input: { flex: 1, minHeight: 44, maxHeight: 120, paddingVertical: 10, fontSize: 15 },
});
