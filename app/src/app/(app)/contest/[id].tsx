import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CrownBadge, GOLD, TimeLeft } from '@/components/crown';
import { Icon } from '@/components/icon';
import { Rise } from '@/components/motion';
import { PersonName } from '@/components/person-name';
import { PhotoCarousel } from '@/components/photo-carousel';
import { ReportLink } from '@/components/report-link';
import { Glow, STAGE_DARK } from '@/components/stage';
import { AppText, Avatar, Button, Column, ErrorBanner, Field, Loading } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { api, get, mediaUri, post, uploadMedia } from '@/lib/api';
import { compact } from '@/lib/format';
import { TITLES } from '@/lib/names';
import { useMe } from '@/lib/session';
import type { Author, Contest, ContestCategory } from '@/lib/types';
import { goBack } from '@/lib/nav';

interface MyEntry {
  id: number;
  category: ContestCategory;
  photos: { id: number; url: string }[];
}
interface Entry {
  id: number;
  user: Author;
  won: boolean;
  votes: number | null;
  photos: string[];
}
interface Data {
  contest: Contest;
  myEntry: MyEntry | null;
  myVotes: Partial<Record<ContestCategory, number>>;
}

const say = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.');

/** One contest: the prize, the task, and the 10 people everyone votes for. */
export default function ContestScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useMe();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<ContestCategory>('miss');
  const [list, setList] = useState<{ category: ContestCategory; items: Entry[] } | null>(null);

  const load = useCallback(() => {
    get<Data>(`/contests/${id}`).then(setData).catch((e) => setError(say(e)));
  }, [id]);
  useFocusEffect(load);

  useEffect(() => {
    let current = true;
    get<{ entries: Entry[] }>(`/contests/${id}/entries?category=${category}`)
      .then((r) => current && setList({ category, items: r.entries }))
      .catch((e) => current && setError(say(e)));
    return () => {
      current = false;
    };
  }, [id, category, data?.myEntry?.photos.length]);

  const vote = async (entry: Entry) => {
    setError(null);
    try {
      await post(`/contests/${id}/vote`, { entryId: entry.id });
      setData((d) => d && { ...d, myVotes: { ...d.myVotes, [category]: entry.id } });
    } catch (e) {
      setError(say(e));
    }
  };

  const shown = list?.category === category ? list : null;
  const contest = data?.contest;

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="light" />
      <Glow color={GOLD} />
      {!contest ? (
        error ? <AppText style={[styles.dim, styles.empty]}>{error}</AppText> : <Loading />
      ) : (
        <FlatList
          data={shown?.items ?? []}
          keyExtractor={(e) => String(e.id)}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: Spacing.six }}
          initialNumToRender={2}
          windowSize={5}
          ListHeaderComponent={
            <Column style={{ paddingHorizontal: 20 }}>
              <Rise style={styles.head}>
                <Icon name="crown-fill" size={56} color={GOLD} />
                <AppText style={styles.title} accessibilityRole="header">{TITLES[contest.kind].both}</AppText>
                {contest.live ? <TimeLeft to={contest.endsAt} /> : <AppText style={styles.dim}>This contest is over.</AppText>}
              </Rise>
              {contest.prize && (
                <Rise i={1} style={styles.prize}>
                  <Icon name="trophy" size={30} color={STAGE_DARK} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <AppText style={styles.prizeLabel}>{contest.sponsor ? `Sponsored by ${contest.sponsor}` : 'Sponsored prize'}</AppText>
                    <AppText style={styles.prizeText}>{contest.prize}</AppText>
                  </View>
                </Rise>
              )}
              {me.isAdmin && !contest.prizesOff && <PrizeForm key={`${contest.prize}${contest.sponsor}`} contest={contest} onChange={load} />}
              <Rise i={2} style={styles.task}>
                <AppText style={styles.taskLabel}>Their task</AppText>
                <AppText style={styles.taskText}>{contest.task}</AppText>
              </Rise>
              <ErrorBanner message={error} />
              {contest.live && data.myEntry && <Mine contest={contest} entry={data.myEntry} onChange={load} />}
              <Rise i={3} style={styles.tabs}>
                {(['miss', 'mr'] as const).map((c) => (
                  <Pressable key={c} onPress={() => setCategory(c)} style={[styles.tab, c === category && { backgroundColor: GOLD }]} accessibilityRole="tab" accessibilityState={{ selected: c === category }}>
                    <AppText style={[styles.tabText, c === category && { color: STAGE_DARK }]}>{TITLES[contest.kind][c]}</AppText>
                  </Pressable>
                ))}
              </Rise>
              {contest.live && (
                <AppText variant="small" style={[styles.dim, { textAlign: 'center' }]}>The 10 most followed people. You have one vote for each title and can move it until the end. The numbers stay secret until then.</AppText>
              )}
            </Column>
          }
          ListEmptyComponent={
            shown ? <AppText style={[styles.dim, styles.empty]}>{contest.live ? 'Nobody has been chosen yet.' : 'Nobody took part.'}</AppText> : <Loading />
          }
          renderItem={({ item }) => {
            const mine = data.myVotes[category] === item.id;
            const isMe = item.id === data.myEntry?.id;
            return (
              <Column>
                <View style={[styles.entry, (mine || item.won) && { borderColor: GOLD }]}>
                  <Pressable
                    onPress={() => router.push({ pathname: '/user/[snapname]', params: { snapname: item.user.snapname } })}
                    style={styles.person}
                    accessibilityRole="link">
                    <Avatar user={item.user} size={42} />
                    <View style={{ flex: 1 }}>
                      <PersonName user={item.user} style={{ color: '#fff' }} gap={STAGE_DARK} />
                      <AppText variant="caption" style={styles.dim}>@{item.user.snapname}</AppText>
                    </View>
                    {item.won && <CrownBadge label={TITLES[contest.kind][category]} />}
                  </Pressable>
                  {item.photos.length > 0 ? (
                    <PhotoCarousel
                      photos={item.photos.map((url) => ({ url, aspect: 0.8 }))}
                      label={`Photo of ${item.user.snapname}`}
                      onDoubleTap={() => contest.live && !isMe && vote(item)}
                    />
                  ) : (
                    <View style={{ alignItems: 'center', paddingVertical: 12 }}>
                      <Avatar user={item.user} size={180} />
                    </View>
                  )}
                  <View style={styles.bottom}>
                    {!contest.live ? (
                      <AppText style={styles.votes}>{compact(item.votes ?? 0)} {item.votes === 1 ? 'vote' : 'votes'}</AppText>
                    ) : isMe ? (
                      <AppText style={styles.votes}>This is you</AppText>
                    ) : (
                      <Pressable onPress={() => vote(item)} disabled={mine} style={[styles.vote, mine && { backgroundColor: GOLD }]} accessibilityRole="button" accessibilityState={{ selected: mine }}>
                        <Icon name="crown-fill" size={20} color={mine ? STAGE_DARK : '#fff'} />
                        <AppText style={[styles.voteText, mine && { color: STAGE_DARK }]}>{mine ? 'Your vote' : 'Vote'}</AppText>
                      </Pressable>
                    )}
                    {!isMe && <ReportLink type="contest_entry" id={item.id} />}
                  </View>
                </View>
              </Column>
            );
          }}
        />
      )}
      <Pressable onPress={() => (router.canGoBack() ? goBack() : router.replace('/contests'))} hitSlop={12} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
        <Icon name="x" size={20} color="#fff" />
      </Pressable>
    </SafeAreaView>
  );
}

/** For somebody who was chosen: photos for the task, and a way out. */
function Mine({ contest, entry, onChange }: { contest: Contest; entry: MyEntry; onChange: () => void }) {
  const [busy, setBusy] = useState<'add' | 'other' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const room = contest.maxPhotos - entry.photos.length;

  const run = async (name: 'add' | 'other', job: () => Promise<unknown>) => {
    setBusy(name);
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(say(e));
    } finally {
      setBusy(null);
      onChange(); // some of the photos may have arrived before an error
    }
  };

  const add = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85, allowsMultipleSelection: room > 1, orderedSelection: true, selectionLimit: room });
    if (res.canceled) return;
    await run('add', async () => {
      // Some Android pickers ignore the selection limit.
      for (const asset of res.assets.slice(0, room)) {
        const { url } = await uploadMedia(asset);
        await post(`/contests/${contest.id}/photos`, { url });
      }
    });
  };

  return (
    <View style={styles.mine}>
      <AppText style={styles.mineTitle}>You are in the top 10 for {TITLES[contest.kind][entry.category]}!</AppText>
      <AppText variant="small" style={styles.dim}>
        People see your profile picture and your best photos. Add up to {contest.maxPhotos} photos for the task to win more votes.
      </AppText>
      <View style={styles.slots}>
        {entry.photos.map((p) => (
          <View key={p.id} style={styles.slot}>
            <Image source={{ uri: mediaUri(p.url) }} style={styles.fill} contentFit="cover" />
            <Pressable
              onPress={() => run('other', () => api('DELETE', `/contests/${contest.id}/photos/${p.id}`))}
              disabled={!!busy}
              hitSlop={8}
              style={styles.remove}
              accessibilityRole="button"
              accessibilityLabel="Remove this photo">
              <Icon name="x" size={12} color="#fff" />
            </Pressable>
          </View>
        ))}
        {room > 0 && (
          <Pressable onPress={add} disabled={!!busy} style={[styles.slot, styles.addSlot]} accessibilityRole="button" accessibilityLabel="Add photos for the task">
            {busy === 'add' ? <ActivityIndicator color={GOLD} /> : <Icon name="plus" size={24} color={GOLD} />}
          </Pressable>
        )}
      </View>
      <ErrorBanner message={error} />
      <Pressable onPress={() => (leaving ? run('other', () => post(`/contests/${contest.id}/decline`)) : setLeaving(true))} disabled={!!busy} hitSlop={8} accessibilityRole="button">
        <AppText variant="small" style={styles.dim}>{leaving ? 'Tap again to step out. Your votes will be gone and you can’t come back.' : 'I don’t want to take part'}</AppText>
      </Pressable>
    </View>
  );
}

/** For the YouthSnap team: the prize and who gives it. */
function PrizeForm({ contest, onChange }: { contest: Contest; onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const [prize, setPrize] = useState(contest.prize ?? '');
  const [sponsor, setSponsor] = useState(contest.sponsor ?? '');
  const [error, setError] = useState<string | null>(null);
  if (!open) {
    return (
      <Pressable onPress={() => setOpen(true)} hitSlop={8} style={{ alignSelf: 'center', marginTop: 20 }} accessibilityRole="button">
        <AppText variant="small" style={{ color: GOLD, fontWeight: '700' }}>Admin: {contest.prize ? 'change the prize' : 'add a prize'}</AppText>
      </Pressable>
    );
  }
  const save = async () => {
    try {
      await api('PATCH', `/admin/contests/${contest.id}`, { prize, sponsor });
      onChange();
      setOpen(false);
    } catch (e) {
      setError(say(e));
    }
  };
  return (
    <View style={styles.form}>
      <Field label="Prize for each winner" value={prize} onChangeText={setPrize} maxLength={120} />
      <Field label="Sponsor" value={sponsor} onChangeText={setSponsor} maxLength={80} />
      <ErrorBanner message={error} />
      <Button title="Save" onPress={save} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: STAGE_DARK, overflow: 'hidden' },
  close: { position: 'absolute', top: 14, right: 16, width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
  head: { alignItems: 'center', gap: 12, paddingTop: 56 },
  title: { color: '#fff', fontSize: 32, lineHeight: 40, fontWeight: '800', textAlign: 'center' },
  dim: { color: 'rgba(255,255,255,0.7)' },
  empty: { textAlign: 'center', padding: Spacing.five },
  prize: { flexDirection: 'row', alignItems: 'center', gap: 16, backgroundColor: GOLD, borderRadius: 22, padding: 20, marginTop: 32 },
  prizeLabel: { color: STAGE_DARK, fontSize: 14, lineHeight: 20 },
  prizeText: { color: STAGE_DARK, fontSize: 21, lineHeight: 28, fontWeight: '800' },
  task: { backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 22, padding: 22, gap: 8, marginTop: 20 },
  taskLabel: { color: GOLD, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  taskText: { color: '#fff', fontSize: 20, lineHeight: 29, fontWeight: '600' },
  mine: { backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 22, padding: 22, gap: 20, marginTop: 20 },
  mineTitle: { color: '#fff', fontSize: 18, lineHeight: 24, fontWeight: '800' },
  form: { backgroundColor: '#fff', borderRadius: 22, padding: 20, gap: 14, marginTop: 20 },
  slots: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  slot: { width: 52, height: 66, borderRadius: 12, overflow: 'hidden' },
  addSlot: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: GOLD, alignItems: 'center', justifyContent: 'center' },
  fill: { width: '100%', height: '100%' },
  remove: { position: 'absolute', top: 3, right: 3, width: 20, height: 20, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.65)', alignItems: 'center', justifyContent: 'center' },
  tabs: { flexDirection: 'row', gap: 8, marginTop: 36, marginBottom: 16, padding: 4, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.1)' },
  tab: { flex: 1, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  tabText: { color: '#fff', fontSize: 15, lineHeight: 20, fontWeight: '700' },
  entry: { marginHorizontal: 10, marginTop: 20, paddingVertical: 18, borderRadius: 26, borderWidth: 2, borderColor: 'transparent', backgroundColor: '#1C1626', gap: 18, overflow: 'hidden' },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18 },
  bottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18 },
  vote: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 48, paddingHorizontal: 26, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.16)' },
  voteText: { color: '#fff', fontSize: 16, lineHeight: 22, fontWeight: '800' },
  votes: { color: GOLD, fontSize: 18, lineHeight: 24, fontWeight: '800' },
});
