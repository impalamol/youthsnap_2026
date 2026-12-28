import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ComposerInput } from '@/components/text';
import { Icon } from '@/components/icon';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { Rise } from '@/components/motion';
import { AuthorLine, PostCard, RichText } from '@/components/post-card';
import { ReportLink } from '@/components/report-link';
import { AppText, Chip, Column, EmptyState, ErrorBanner, Loading } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { api, get, post as apiPost } from '@/lib/api';
import { displayName, timeAgo } from '@/lib/format';
import { copy, tick } from '@/lib/touch';
import type { Comment, Post } from '@/lib/types';
import { goBack } from '@/lib/nav';
import { announcePost } from '@/lib/use-posts';

export default function PostScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const [post, setPost] = useState<Post | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [isPrivate, setPrivate] = useState(false);
  const [mayPrivate, setMayPrivate] = useState(true);
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [sending, setSending] = useState(false);

  /** Also in the list this page was opened from. */
  const show = useCallback((next: Post) => {
    setPost(next);
    announcePost({ type: 'changed', post: next });
  }, []);

  const loadComments = useCallback(
    () => get<{ comments: Comment[]; canCommentPrivately: boolean }>(`/posts/${id}/comments`).then((r) => {
      setComments(r.comments);
      setMayPrivate(r.canCommentPrivately);
    }),
    [id],
  );

  // On focus, so the text is up to date after coming back from the edit screen.
  useFocusEffect(
    useCallback(() => {
      get<{ post: Post }>(`/posts/${id}`)
        .then((r) => {
          show(r.post);
          // Spec: only private comments allowed → default the composer to private.
          if (!r.post.controls.publicComments) setPrivate(true);
        })
        .catch((e) => setError(e.message));
    }, [id, show]),
  );

  useEffect(() => {
    loadComments().catch(() => {});
    apiPost(`/posts/${id}/view`).catch(() => {});
  }, [id, loadComments]);

  if (error && !post) return <EmptyState icon="warning-circle" title="Post unavailable" message={error} />;
  if (!post) return <Loading />;

  const send = async () => {
    if (!text.trim()) return;
    setSending(true);
    setError(null);
    try {
      await apiPost(`/posts/${id}/comments`, { body: text.trim(), isPrivate, parentId: replyTo?.id });
      setText('');
      setReplyTo(null);
      await loadComments();
      show({ ...post, commentCount: post.commentCount + 1 });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not comment.');
    } finally {
      setSending(false);
    }
  };

  const remove = async (c: Comment) => {
    await api('DELETE', `/posts/${id}/comments/${c.id}`);
    await loadComments();
  };

  const like = async (c: Comment) => {
    tick();
    const show = (liked: boolean) =>
      setComments((all) => all.map((x) => (x.id === c.id && x.liked !== liked ? { ...x, liked, likes: x.likes + (liked ? 1 : -1) } : x)));
    show(!c.liked);
    try {
      await api(c.liked ? 'DELETE' : 'PUT', `/posts/${id}/comments/${c.id}/like`);
    } catch {
      show(c.liked);
    }
  };

  const topLevel = comments.filter((c) => !c.parentId);
  const repliesOf = (cid: number) => comments.filter((c) => c.parentId === cid);
  const answerInVerse = post.format === 'poem' && !replyTo;
  const ready = answerInVerse ? text.split('\n').filter((line) => line.trim()).length >= 2 : !!text.trim();
  const canComment = post.controls.comments && (post.controls.publicComments || (post.controls.privateComments && mayPrivate));

  return (
    <KeyboardScreen>
        <ScrollView keyboardShouldPersistTaps="handled">
          <Column>
            <Rise>
              <PostCard post={post} onChange={show} onDelete={() => goBack()} detail />
            </Rise>
            <Rise i={1} style={{ padding: Spacing.three, gap: Spacing.three }}>
              <AppText variant="heading">Comments</AppText>
              {!post.controls.comments && <AppText color="textSecondary">The author turned off comments.</AppText>}
              {post.controls.comments && topLevel.length === 0 && <AppText color="textSecondary">{post.format === 'poem' ? 'No answers yet. Write yours in poetry 🪶' : 'No comments yet. Say something nice 💬'}</AppText>}
              {topLevel.map((c, i) => (
                <Rise key={c.id} i={Math.min(i, 5) + 1} style={{ gap: Spacing.two }}>
                  <CommentItem comment={c} postAuthor={post.isAuthor} onReply={() => setReplyTo(c)} onDelete={() => remove(c)} onLike={() => like(c)} />
                  {repliesOf(c.id).map((r) => (
                    <View key={r.id} style={{ marginLeft: Spacing.five }}>
                      <CommentItem comment={r} postAuthor={post.isAuthor} onDelete={() => remove(r)} onLike={() => like(r)} />
                    </View>
                  ))}
                </Rise>
              ))}
            </Rise>
          </Column>
        </ScrollView>

        {canComment && (
          <Column style={[styles.composer, { borderTopColor: t.border, backgroundColor: t.background }]}>
            <ErrorBanner message={error} />
            {replyTo && (
              <View style={styles.replying}>
                <AppText variant="caption" style={{ flex: 1 }}>
                  Replying to {displayName(replyTo.author)}
                </AppText>
                <Pressable onPress={() => setReplyTo(null)} accessibilityLabel="Cancel reply">
                  <Icon name="x" size={16} color={t.textSecondary} />
                </Pressable>
              </View>
            )}
            <View style={{ flexDirection: 'row', gap: Spacing.two }}>
              {post.controls.publicComments && <Chip label="🌍 Public" selected={!isPrivate} onPress={() => setPrivate(false)} />}
              {post.controls.privateComments && mayPrivate && <Chip label="🔒 Private" selected={isPrivate} onPress={() => setPrivate(true)} />}
            </View>
            <View style={[styles.inputRow, { backgroundColor: t.surface }]}>
              <ComposerInput
                value={text}
                onChangeText={setText}
                placeholder={answerInVerse ? 'Answer in poetry, two lines or more…' : isPrivate ? 'Private comment, only for the author…' : 'Add a comment…'}
                placeholderTextColor={t.textSecondary}
                style={{ color: t.text }}
                maxLength={1000}
                accessibilityLabel="Comment"
              />
              <Pressable onPress={send} disabled={sending || !ready} hitSlop={8} accessibilityLabel="Send comment">
                <Icon name="paper-plane-right-fill" size={20} color={ready ? t.primary : t.textSecondary} />
              </Pressable>
            </View>
          </Column>
        )}
    </KeyboardScreen>
  );
}

function CommentItem({
  comment,
  postAuthor,
  onReply,
  onDelete,
  onLike,
}: {
  comment: Comment;
  postAuthor: boolean;
  onReply?: () => void;
  onDelete: () => void;
  onLike: () => void;
}) {
  const t = useTheme();
  const [shown, setShown] = useState(!comment.hidden);
  if (!shown) {
    return (
      <Pressable onPress={() => setShown(true)} style={[styles.comment, { backgroundColor: t.surface }]} accessibilityRole="button">
        <AppText variant="small" color="textSecondary">
          🙈 A comment is hidden by your hidden words. Tap to see it.
        </AppText>
      </Pressable>
    );
  }
  return (
    <Pressable
      onLongPress={() => copy(comment.body)}
      accessible={false}
      style={[styles.comment, { backgroundColor: comment.isPrivate ? t.surfaceStrong : t.surface }]}>
      <AuthorLine
        author={comment.author}
        right={
          <Pressable
            onPress={onLike}
            hitSlop={10}
            style={styles.like}
            accessibilityRole="button"
            accessibilityState={{ selected: comment.liked }}
            accessibilityLabel={`${comment.liked ? 'Unlike' : 'Like'} comment, ${comment.likes} ${comment.likes === 1 ? 'like' : 'likes'}`}>
            <Icon name={comment.liked ? 'heart-fill' : 'heart'} size={16} color={comment.liked ? t.primary : t.textSecondary} />
            {comment.likes > 0 && <AppText variant="caption">{comment.likes}</AppText>}
          </Pressable>
        }
      />
      <RichText text={comment.body} />
      <View style={styles.commentMeta}>
        <AppText variant="caption">{timeAgo(comment.createdAt)}</AppText>
        {comment.isPrivate && <AppText variant="caption">🔒 Private</AppText>}
        {onReply && (
          <Pressable onPress={onReply} hitSlop={6}>
            <AppText variant="caption" color="primary" style={{ fontWeight: '700' }}>
              Reply
            </AppText>
          </Pressable>
        )}
        {!comment.isMine && <ReportLink type="comment" id={comment.id} />}
        {(comment.isMine || postAuthor) && (
          <Pressable onPress={onDelete} hitSlop={6}>
            <AppText variant="caption" color="danger">
              Delete
            </AppText>
          </Pressable>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  comment: { borderRadius: Radius.md, padding: Spacing.three, gap: Spacing.two },
  like: { flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 24, justifyContent: 'flex-end' },
  commentMeta: { flexDirection: 'row', gap: Spacing.three, alignItems: 'center' },
  composer: { borderTopWidth: StyleSheet.hairlineWidth, padding: Spacing.three, gap: Spacing.two },
  replying: { flexDirection: 'row', alignItems: 'center' },
  inputRow: { flexDirection: 'row', alignItems: 'center', borderRadius: Radius.lg, paddingHorizontal: Spacing.three, gap: Spacing.two },
});
