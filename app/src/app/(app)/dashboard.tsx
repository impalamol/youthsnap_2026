import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { AppText, Column, EmptyState, Loading } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { get } from '@/lib/api';
import { compact } from '@/lib/format';

interface Compared {
  now: number;
  before: number;
}

interface Dashboard {
  days: number;
  reached: Compared;
  followers: Compared;
  likes: Compared;
  comments: Compared;
  fromFollowers: number;
  fromOthers: number;
  bestHour: number | null;
  kinds: { kind: string; posts: number; views: number; likes: number }[];
}

const KINDS: Record<string, string> = {
  text: 'Text', photo: 'Photos', video: 'Videos', link: 'Links', dare: 'Dares', poem: 'Poems', blog: 'Blogs', survey: 'Surveys', audio: 'Audio',
};

const TOOLS: { label: string; icon: IconName; href: Href }[] = [
  { label: 'Earnings', icon: 'wallet', href: '/earnings' },
  { label: 'Most liked posts and totals', icon: 'chart-bar', href: '/statistics' },
  { label: 'Category and contact buttons', icon: 'pencil-simple', href: '/account-type' },
];

const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;

function change({ now, before }: Compared) {
  if (!before) return now ? 'None in the month before' : 'Same as before';
  const percent = Math.round(((now - before) / before) * 100);
  return percent === 0 ? 'Same as before' : `${percent > 0 ? '▲' : '▼'} ${Math.abs(percent)}% from the month before`;
}

/** Professional dashboard. */
export default function DashboardScreen() {
  const t = useTheme();
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    get<Dashboard>('/insights/dashboard').then(setData).catch((e: Error) => setError(e.message));
  }, []);

  if (!data) return error ? <EmptyState icon="chart-bar" title="Dashboard" message={error} /> : <Loading />;

  const tiles: [string, Compared][] = [
    ['People reached', data.reached],
    ['New followers', data.followers],
    ['Likes', data.likes],
    ['Comments', data.comments],
  ];
  return (
    <ScrollView style={{ backgroundColor: t.background }} contentContainerStyle={{ paddingBottom: Spacing.six }}>
      <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
        <AppText variant="heading">Last {data.days} days</AppText>
        <View style={styles.tiles}>
          {tiles.map(([label, value]) => (
            <View key={label} style={[styles.tile, { backgroundColor: t.surface }]}>
              <AppText variant="small" color="textSecondary">{label}</AppText>
              <AppText variant="title">{compact(value.now)}</AppText>
              <AppText variant="caption">{change(value)}</AppText>
            </View>
          ))}
        </View>
        <View style={[styles.card, { backgroundColor: t.surface }]}>
          <AppText variant="label">Who you reached</AppText>
          <Line label="Followers" value={compact(data.fromFollowers)} />
          <Line label="Other people" value={compact(data.fromOthers)} />
        </View>
        <View style={[styles.card, { backgroundColor: t.surface }]}>
          <AppText variant="label">Best time to post</AppText>
          <AppText color={data.bestHour === null ? 'textSecondary' : 'text'}>
            {data.bestHour === null
              ? 'We need a few more views before we can tell.'
              : `Most people see your posts between ${hourLabel(data.bestHour)} and ${hourLabel((data.bestHour + 1) % 24)}.`}
          </AppText>
        </View>
        <View style={[styles.card, { backgroundColor: t.surface }]}>
          <AppText variant="label">What you posted</AppText>
          {data.kinds.length === 0 && <AppText color="textSecondary">Nothing in the last {data.days} days.</AppText>}
          {data.kinds.map((k) => (
            <Line key={k.kind} label={`${KINDS[k.kind] ?? k.kind} · ${k.posts}`} value={`${compact(k.views)} views · ${compact(k.likes)} likes`} />
          ))}
        </View>
        <View style={[styles.card, { backgroundColor: t.surface }]}>
          <AppText variant="label">Tools</AppText>
          {TOOLS.map((x) => (
            <Pressable key={x.label} onPress={() => router.push(x.href)} style={styles.tool} accessibilityRole="button">
              <Icon name={x.icon} color={t.text} />
              <AppText style={{ flex: 1 }}>{x.label}</AppText>
            </Pressable>
          ))}
        </View>
      </Column>
    </ScrollView>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.line}>
      <AppText style={{ flex: 1 }}>{label}</AppText>
      <AppText color="textSecondary">{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  tile: { flexBasis: '45%', flexGrow: 1, padding: Spacing.three, borderRadius: Radius.md, gap: 2 },
  card: { padding: Spacing.three, borderRadius: Radius.md, gap: Spacing.two },
  line: { flexDirection: 'row', gap: Spacing.two },
  tool: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 44 },
});
