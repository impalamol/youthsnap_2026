import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AwardBadge } from '@/components/award-badge';
import { AppText, Column, ErrorBanner, Loading } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { get } from '@/lib/api';
import type { AwardKind } from '@/lib/types';

interface Achievements {
  credits: number;
  startCredits: number;
  paidPostsPerDay: number;
  earned: { label: string; count: number; each: number }[];
  gems: { name: string; credits: number; reached: boolean }[];
  awards: { kind: AwardKind; period: string; postId: number }[];
}

const GEM_COLORS: Record<string, string> = {
  Bronze: '#CD7F32',
  Silver: '#A9B4C0',
  Gold: '#F5B800',
  Diamond: '#4FC3F7',
  Kohinoor: '#B388FF',
  'YS Celebrity': '#0B76E0',
};

const number = (n: number) => n.toLocaleString('en-IN');

export default function AchievementsScreen() {
  const t = useTheme();
  const [data, setData] = useState<Achievements | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    get<Achievements>('/insights/achievements').then(setData).catch((e) => setError(e instanceof Error ? e.message : 'Could not load.'));
  }, []);

  if (!data) return error ? <Column style={{ padding: Spacing.three }}><ErrorBanner message={error} /></Column> : <Loading />;

  const gem = data.gems.filter((g) => g.reached).at(-1);
  const next = data.gems.find((g) => !g.reached);
  const from = gem?.credits ?? 0;

  return (
    <ScrollView style={{ backgroundColor: t.background }}>
      <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
        <View style={[styles.card, { backgroundColor: t.surface }]}>
          <AppText variant="caption">YS Credits</AppText>
          <AppText variant="title">{number(data.credits)}</AppText>
          {gem && <AppText variant="label">💎 {gem.name}</AppText>}
          {next && (
            <>
              <View style={[styles.track, { backgroundColor: t.surfaceStrong }]}>
                <View style={[styles.fill, { backgroundColor: t.primary, width: `${((data.credits - from) / (next.credits - from)) * 100}%` }]} />
              </View>
              <AppText variant="caption">{number(next.credits - data.credits)} more for {next.name}</AppText>
            </>
          )}
        </View>

        <AppText variant="heading">Gems</AppText>
        <View style={styles.gems}>
          {data.gems.map((g) => (
            <View key={g.name} style={[styles.gem, { backgroundColor: t.surface, opacity: g.reached ? 1 : 0.5 }]}>
              <View style={[styles.stone, { backgroundColor: GEM_COLORS[g.name] }]} />
              <AppText variant="label">{g.name}</AppText>
              <AppText variant="caption">{number(g.credits)}</AppText>
            </View>
          ))}
        </View>

        <AppText variant="heading">How you earned credits</AppText>
        <View style={[styles.card, { backgroundColor: t.surface }]}>
          <Line label="Welcome gift" value={data.startCredits} />
          {data.earned.map((x) => (
            <Line key={x.label} label={`${x.label}: ${x.count} × ${x.each}`} value={x.count * x.each} />
          ))}
          <AppText variant="caption">Your first {data.paidPostsPerDay} photos and videos each day earn credits. Deleting a post takes its credits back.</AppText>
        </View>

        <AppText variant="heading">Badges</AppText>
        {data.awards.length === 0 ? (
          <AppText variant="small" color="textSecondary">
            Win Post of the Day with the most likes from your followers, or ViralFire by reaching the most people. Only posts from public accounts take part.
          </AppText>
        ) : (
          data.awards.map((a) => (
            <Pressable
              key={`${a.kind}${a.period}`}
              onPress={() => router.push({ pathname: '/post/[id]', params: { id: a.postId } })}
              accessibilityRole="link"
              style={[styles.award, { backgroundColor: t.surface }]}>
              <AppText variant="small" style={{ flex: 1 }}>
                {new Date(`${a.period}T00:00:00`).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}
              </AppText>
              <AwardBadge kind={a.kind} />
            </Pressable>
          ))
        )}
      </Column>
    </ScrollView>
  );
}

function Line({ label, value }: { label: string; value: number }) {
  return (
    <View style={{ flexDirection: 'row' }}>
      <AppText variant="small" style={{ flex: 1 }}>{label}</AppText>
      <AppText variant="small" style={{ fontWeight: '700' }}>{number(value)}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: Spacing.three, borderRadius: Radius.md, gap: Spacing.two },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  gems: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  gem: { flexBasis: '30%', flexGrow: 1, alignItems: 'center', padding: Spacing.two, borderRadius: Radius.md, gap: 4 },
  stone: { width: 22, height: 22, borderRadius: 4, transform: [{ rotate: '45deg' }], margin: Spacing.two },
  award: { flexDirection: 'row', alignItems: 'center', padding: Spacing.three, borderRadius: Radius.md },
});
