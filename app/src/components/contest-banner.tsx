import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { GOLD, TimeLeft } from '@/components/crown';
import { Icon } from '@/components/icon';
import { useGrow } from '@/components/motion';
import { Glow, STAGE_DARK } from '@/components/stage';
import { AppText } from '@/components/ui';
import { FeedCard } from '@/constants/theme';
import { get } from '@/lib/api';
import { TITLES } from '@/lib/names';
import type { Contest } from '@/lib/types';

/** Below the stories, only while Miss / Mr. Nation or World is on. */
export function ContestBanner() {
  const [live, setLive] = useState<Contest[]>([]);
  useFocusEffect(
    useCallback(() => {
      get<{ live: Contest[] }>('/contests').then((r) => setLive(r.live)).catch(() => {});
    }, []),
  );

  return live.map((c) => <Banner key={c.id} contest={c} />);
}

function Banner({ contest: c }: { contest: Contest }) {
  const grow = useGrow();
  const card = useRef<View>(null);
  const open = () => router.push({ pathname: '/contest/[id]', params: { id: c.id } });
  return (
    <Pressable ref={card} onPress={() => grow(card.current, { from: STAGE_DARK, to: STAGE_DARK, corner: FeedCard.corner + FeedCard.edge }, open)} style={styles.card} accessibilityRole="link">
      <Glow color={GOLD} />
      <View style={styles.crown}>
        <Icon name="crown-fill" size={30} color={STAGE_DARK} />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <AppText style={styles.title}>{TITLES[c.kind].both}</AppText>
        <AppText variant="small" style={styles.task} numberOfLines={2}>{c.prize ? `Win ${c.prize}` : 'The 10 most followed. You choose.'}</AppText>
        <TimeLeft to={c.endsAt} small />
      </View>
      <View style={styles.go}>
        <AppText variant="small" style={styles.goText}>Vote now</AppText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginHorizontal: FeedCard.margin,
    marginTop: FeedCard.margin,
    padding: 18,
    borderRadius: FeedCard.corner + FeedCard.edge,
    backgroundColor: STAGE_DARK,
    overflow: 'hidden',
  },
  crown: { width: 54, height: 54, borderRadius: 18, backgroundColor: GOLD, alignItems: 'center', justifyContent: 'center' },
  title: { color: '#fff', fontSize: 18, lineHeight: 25, fontWeight: '700' },
  task: { color: 'rgba(255,255,255,0.8)' },
  go: { height: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: GOLD, justifyContent: 'center' },
  goText: { color: STAGE_DARK, fontWeight: '700' },
});
