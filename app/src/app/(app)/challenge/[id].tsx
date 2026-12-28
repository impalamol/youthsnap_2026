import { Image } from 'expo-image';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { ChallengeSummary } from '@/components/challenge-card';
import { StickyFooter } from '@/components/keyboard-screen';
import { FeedVideo, PostCard } from '@/components/post-card';
import { ReportSheet } from '@/components/report-sheet';
import { Sheet } from '@/components/sheet';
import { AppText, Button, Column, EmptyState, ErrorBanner, Loading } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { api, get, mediaUri, post } from '@/lib/api';
import type { Challenge, Post } from '@/lib/types';
import { goBack } from '@/lib/nav';

interface Detail {
  challenge: Challenge;
  entries: Post[];
  winnerPostId: number | null;
}

export default function ChallengeScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState<'end' | 'delete' | null>(null);
  const [reporting, setReporting] = useState(false);

  const load = useCallback(
    () =>
      get<Detail>(`/challenges/${id}`)
        .then(setData)
        .catch((e: Error) => setError(e.message)),
    [id],
  );

  // Also reloads after returning from Create with a new entry.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (!data) return error ? <EmptyState icon="trophy" title="Challenge unavailable" message={error} /> : <Loading />;
  const c = data.challenge;

  const run = (action: () => Promise<unknown>) => async () => {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    }
  };
  const end = run(async () => {
    await post(`/challenges/${c.id}/end`);
    await load();
  });
  const remove = run(async () => {
    await api('DELETE', `/challenges/${c.id}`);
    goBack();
  });

  const enter = () =>
    router.push({
      pathname: '/compose',
      params: { challengeId: c.id, challengeTitle: c.title, challengeType: c.type, kind: c.type === 'photo' ? 'photo' : 'video' },
    });

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={() => setMenu(true)} hitSlop={12} accessibilityLabel="Challenge options">
              <Icon name="dots-three" weight="bold" size={20} color={t.text} />
            </Pressable>
          ),
        }}
      />
      <FlatList
        style={{ backgroundColor: t.background }}
        contentContainerStyle={{ paddingBottom: insets.bottom + Spacing.four }}
        data={data.entries}
        keyExtractor={(p) => String(p.id)}
        ListHeaderComponent={
          <Column style={styles.header}>
            <ChallengeSummary challenge={c} />
            {c.mediaUrl && c.mediaType === 'image' && <Image source={{ uri: mediaUri(c.mediaUrl) }} style={styles.photo} contentFit="cover" />}
            {c.mediaUrl && c.mediaType === 'video' && <FeedVideo uri={mediaUri(c.mediaUrl)!} />}
            {c.description ? <AppText>{c.description}</AppText> : null}
            <ErrorBanner message={error} />
            {c.myEntryId ? (
              <Button
                title="See your entry"
                variant="secondary"
                icon="check-circle-fill"
                onPress={() => router.push({ pathname: '/post/[id]', params: { id: c.myEntryId! } })}
              />
            ) : null}
            <AppText variant="label">{c.ended ? 'Final results' : 'Entries · most liked wins'}</AppText>
          </Column>
        }
        ListEmptyComponent={
          <EmptyState
            icon="trophy"
            title="No entries yet"
            message={c.ended ? 'This challenge ended without entries.' : c.isAuthor ? 'Entries will show up here.' : 'Be the first to accept it!'}
          />
        }
        renderItem={({ item }) => (
          <Column>
            {item.id === data.winnerPostId && (
              <View style={[styles.winner, { backgroundColor: t.primary }]}>
                <AppText variant="label" style={{ color: t.primaryText }}>
                  🏆 Winner
                </AppText>
              </View>
            )}
            <PostCard
              post={item}
              onChange={(next) => setData((d) => d && { ...d, entries: d.entries.map((e) => (e.id === next.id ? next : e)) })}
              onDelete={load}
            />
          </Column>
        )}
      />
      {!c.myEntryId && !c.isAuthor && !c.ended && (
        <StickyFooter safe>
          <Button title="Accept the challenge" icon="trophy-fill" onPress={enter} />
        </StickyFooter>
      )}
      <Sheet
        visible={menu}
        onClose={() => setMenu(false)}
        actions={
          c.isAuthor
            ? [
                ...(c.ended ? [] : [{ label: 'End challenge now', icon: 'flag' as const, onPress: () => setConfirm('end') }]),
                { label: 'Delete challenge', icon: 'trash', destructive: true, onPress: () => setConfirm('delete') },
              ]
            : [{ label: 'Report challenge', icon: 'flag', destructive: true, onPress: () => setReporting(true) }]
        }
      />
      <ReportSheet visible={reporting} onClose={() => setReporting(false)} type="challenge" id={c.id} />
      <Sheet
        visible={confirm !== null}
        onClose={() => setConfirm(null)}
        title={confirm === 'end' ? 'End this challenge?' : 'Delete this challenge?'}
        actions={[
          confirm === 'end'
            ? { label: 'End it and show the winner', icon: 'trophy', onPress: end }
            : { label: 'Delete', icon: 'trash', destructive: true, onPress: remove },
          { label: 'Cancel', icon: 'x', onPress: () => {} },
        ]}>
        <AppText color="textSecondary">
          {confirm === 'end' ? 'Nobody can enter after this. The most liked entry wins.' : 'This can’t be undone. Entries stay on their authors’ profiles.'}
        </AppText>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  header: { padding: Spacing.three, gap: Spacing.three },
  photo: { width: '100%', aspectRatio: 4 / 3, borderRadius: Radius.md },
  winner: { alignSelf: 'flex-start', marginLeft: Spacing.three, marginTop: Spacing.three, paddingHorizontal: 12, paddingVertical: 4, borderRadius: Radius.pill },
});
