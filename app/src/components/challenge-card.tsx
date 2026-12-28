import { Link } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText, Avatar } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { displayName, timeLeft } from '@/lib/format';
import type { Challenge } from '@/lib/types';

const TYPE_LABEL = { video: '🎬 Video', photo: '📷 Photo', any: '🎬 Video or 📷 photo' } as const;
const AUDIENCE_LABEL = { public: '🌍 Everyone', followers: '👥 Followers', selected: '🎯 Chosen people' } as const;

export function ChallengeCard({ challenge: c }: { challenge: Challenge }) {
  const t = useTheme();
  return (
    <Link href={{ pathname: '/challenge/[id]', params: { id: c.id } }} asChild>
      <Pressable style={StyleSheet.flatten([styles.card, { borderColor: c.isOfficial ? t.primary : t.border }])}>
        <ChallengeSummary challenge={c} />
      </Pressable>
    </Link>
  );
}

export function ChallengeSummary({ challenge: c }: { challenge: Challenge }) {
  return (
    <>
      <View style={styles.row}>
        <AppText variant="caption" color="primary" style={{ fontWeight: '800' }}>
          {c.isOfficial ? '⭐ YOUTHSNAP CHALLENGE' : '🏆 CHALLENGE'}
        </AppText>
        {c.invited && !c.ended && (
          <AppText variant="caption" color="primary" style={{ fontWeight: '700' }}>
            · You’re challenged!
          </AppText>
        )}
      </View>
      <AppText variant="heading">{c.title}</AppText>
      <AppText variant="small" color="primary">
        {c.hashtags.map((h) => `#${h}`).join(' ')}
      </AppText>
      <AppText variant="caption">
        {TYPE_LABEL[c.type]} · {c.ageGroup === 'all' ? 'All ages' : `Ages ${c.ageGroup}`} · {AUDIENCE_LABEL[c.audience]}
      </AppText>
      <View style={styles.row}>
        <Avatar user={c.author} size={22} />
        <AppText variant="caption">
          {displayName(c.author)} · {c.entryCount} {c.entryCount === 1 ? 'entry' : 'entries'} · {c.ended ? 'Ended' : timeLeft(c.endsAt)}
        </AppText>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: Spacing.three, marginBottom: Spacing.three, padding: Spacing.three, borderRadius: Radius.lg, borderWidth: 1, gap: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one, flexWrap: 'wrap' },
});
