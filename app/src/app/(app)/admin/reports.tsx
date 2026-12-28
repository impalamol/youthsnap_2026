import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { AuthorLine, FeedVideo } from '@/components/post-card';
import { Sheet } from '@/components/sheet';
import { AppText, Button, Chip, Column, EmptyState, ErrorBanner, Loading } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { api, get, mediaUri, post } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import type { Author } from '@/lib/types';

interface Report {
  type: 'user' | 'post' | 'comment' | 'discussion' | 'discussion_reply' | 'story' | 'challenge' | 'contest_entry' | 'story_reply' | 'message';
  id: number;
  people: number;
  latest: string;
  reasons: string[];
  /** Not 0 when it was deleted since. */
  gone: number;
  urgent: boolean;
  upTo: number;
  author: Author | null;
  evidence: { text: string; files: string[]; name: string }[];
}
interface Data {
  total: number;
  reports: Report[];
  feedback: { id: number; message: string; device: string; createdAt: string; author: Author }[];
  users: { user: Author; until: string }[];
}

const TYPE: Record<Report['type'], string> = {
  user: 'Account',
  post: 'Post',
  comment: 'Comment',
  discussion: 'Discussion',
  discussion_reply: 'Discussion reply',
  story: 'Story',
  challenge: 'Challenge',
  contest_entry: 'Miss / Mr. contest entry',
  story_reply: 'Reply to a story',
  message: 'Private message',
};
const isPhoto = (url: string) => /\.(jpe?g|png|gif|webp)(\?|$)/i.test(url) || url.startsWith('http');

/** For YouthSnap's own team: reports, feedback and suspended accounts. */
export default function AdminScreen() {
  const t = useTheme();
  const [tab, setTab] = useState<'reports' | 'feedback' | 'suspended'>('reports');
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acting, setActing] = useState<Report | null>(null);

  const load = useCallback(
    () =>
      Promise.all([get<Pick<Data, 'reports' | 'total'>>('/admin/reports'), get<Pick<Data, 'feedback'>>('/admin/feedback'), get<Pick<Data, 'users'>>('/admin/suspended')])
        .then(([a, b, c]) => setData({ ...a, ...b, ...c }))
        .catch((e) => setError(e instanceof Error ? e.message : 'Could not load.')),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
      await load();
    } catch (e) {
      await load();
      setError(e instanceof Error ? e.message : 'That didn’t work.');
    }
  };
  const resolve = (x: Report, action: 'dismiss' | 'remove' | 'suspend', days?: number) => {
    setActing(null);
    return run(() => post('/admin/reports/resolve', { type: x.type, id: x.id, gone: x.gone, upTo: x.upTo, action, days }));
  };

  if (!data && !error) return <Loading />;
  const card = [styles.card, { backgroundColor: t.surface }];
  const also = acting && acting.type !== 'user' && !acting.gone ? 'Remove and suspend' : 'Suspend';

  return (
    <ScrollView>
      <Column style={{ padding: Spacing.three, gap: 12 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: Spacing.two }}>
          <Chip label={`Reports ${data?.total ?? ''}`} selected={tab === 'reports'} onPress={() => setTab('reports')} />
          <Chip label={`Feedback ${data?.feedback.length ?? ''}`} selected={tab === 'feedback'} onPress={() => setTab('feedback')} />
          <Chip label={`Suspended ${data?.users.length ?? ''}`} selected={tab === 'suspended'} onPress={() => setTab('suspended')} />
          <Chip label="Invitations" onPress={() => router.push('/admin/invitations')} />
          <Chip label="Payouts" onPress={() => router.push('/admin/payouts')} />
          <Chip label="Special days" onPress={() => router.push('/admin/days')} />
        </ScrollView>
        <ErrorBanner message={error} />

        {tab === 'reports' && data?.reports.length === 0 && <EmptyState icon="shield-check" title="No open reports" message="New reports show up here." />}
        {tab === 'reports' &&
          data?.reports.map((x) => (
            <View key={`${x.type}${x.id}.${x.gone}`} style={card}>
              <AppText variant="caption">
                {x.urgent ? '🚨 Child safety · ' : ''}
                {TYPE[x.type]} · reported by {x.people} {x.people === 1 ? 'person' : 'people'} · {timeAgo(x.latest)}
              </AppText>
              {x.author ? <AuthorLine author={x.author} /> : <AppText color="textSecondary">{x.evidence[0] ? `${x.evidence[0].name} was deleted.` : 'An older report, from before YouthSnap kept what was reported.'}</AppText>}
              {x.gone > 0 && <AppText variant="caption">Deleted by its author. This is how it was:</AppText>}
              {x.evidence.map((e, i) => (
                <View key={i} style={{ gap: Spacing.two }}>
                  {e.text ? <AppText selectable>{e.text}</AppText> : null}
                  {e.files.map((file) =>
                    isPhoto(file) ? (
                      <Image key={file} source={{ uri: mediaUri(file) }} style={styles.media} contentFit="contain" />
                    ) : (
                      <FeedVideo key={file} uri={mediaUri(file)!} aspect={1.4} />
                    ),
                  )}
                </View>
              ))}
              <View style={[styles.reasons, { backgroundColor: t.background }]}>
                {x.reasons.map((reason) => (
                  <AppText key={reason} variant="small">“{reason}”</AppText>
                ))}
              </View>
              <View style={styles.buttons}>
                <Button title="It’s fine" variant="secondary" small onPress={() => resolve(x, 'dismiss')} style={{ flex: 1 }} />
                {!x.gone && x.type === 'post' && (
                  <Button title="Open" variant="secondary" small onPress={() => router.push({ pathname: '/post/[id]', params: { id: x.id } })} style={{ flex: 1 }} />
                )}
                {x.author && <Button title="Action" variant="danger" small onPress={() => setActing(x)} style={{ flex: 1 }} />}
              </View>
            </View>
          ))}

        {tab === 'feedback' && data?.feedback.length === 0 && <EmptyState icon="question" title="No new feedback" message="Problems and ideas people send from the Help page show up here." />}
        {tab === 'feedback' &&
          data?.feedback.map((f) => (
            <View key={f.id} style={card}>
              <AuthorLine author={f.author} createdAt={f.createdAt} />
              <AppText selectable>{f.message}</AppText>
              {f.device ? <AppText variant="caption">{f.device}</AppText> : null}
              <Button title="Done" variant="secondary" small onPress={() => run(() => post(`/admin/feedback/${f.id}/done`))} />
            </View>
          ))}

        {tab === 'suspended' && data?.users.length === 0 && <EmptyState icon="user" title="Nobody is suspended" message="Suspended accounts can’t log in until their time is over." />}
        {tab === 'suspended' &&
          data?.users.map((x) => (
            <View key={x.user.snapname} style={card}>
              <AuthorLine author={x.user} />
              <AppText variant="caption">{x.until.startsWith('9999') ? 'For good' : `Until ${x.until.slice(0, 10).split('-').reverse().join('-')}`}</AppText>
              <Button title="Let them back in" variant="secondary" small onPress={() => run(() => api('DELETE', `/admin/suspended/${x.user.snapname}`))} />
            </View>
          ))}
      </Column>

      <Sheet
        visible={!!acting}
        onClose={() => setActing(null)}
        title="What should happen?"
        actions={
          acting
            ? [
                ...(acting.type === 'user' || acting.gone ? [] : [{ label: 'Remove it', icon: 'trash' as const, destructive: true, onPress: () => resolve(acting, 'remove') }]),
                { label: `${also} for 7 days`, icon: 'timer' as const, destructive: true, onPress: () => resolve(acting, 'suspend', 7) },
                { label: `${also} for 30 days`, icon: 'timer' as const, destructive: true, onPress: () => resolve(acting, 'suspend', 30) },
                { label: `${also} for good`, icon: 'prohibit' as const, destructive: true, onPress: () => resolve(acting, 'suspend', 0) },
              ]
            : []
        }
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: { padding: Spacing.three, gap: 12, borderRadius: Radius.lg },
  media: { width: '100%', aspectRatio: 1.4, borderRadius: Radius.md },
  reasons: { padding: 12, gap: 4, borderRadius: Radius.md },
  buttons: { flexDirection: 'row', gap: Spacing.two },
});
