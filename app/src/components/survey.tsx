import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { AppText, ErrorBanner } from '@/components/ui';
import { LogoColors, Radius, Spacing, useTheme } from '@/constants/theme';
import { post as send } from '@/lib/api';
import { compact, timeLeft } from '@/lib/format';
import type { Post, Survey } from '@/lib/types';
import { useColorScheme } from '@/hooks/use-color-scheme';

/** Answers to tap, or bars with the result once you may see it. */
export function SurveyBox({ postId, survey, onChange }: { postId: number; survey: Survey; onChange: (post: Post) => void }) {
  const t = useTheme();
  const dark = useColorScheme() === 'dark';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canVote = !survey.ended && survey.myVote === null;

  const vote = async (optionId: number) => {
    setBusy(true);
    setError(null);
    try {
      onChange((await send<{ post: Post }>(`/posts/${postId}/vote`, { optionId })).post);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not vote.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: Spacing.two }}>
      {survey.options.map((o, i) => {
        const share = o.votes === null || survey.total === 0 ? 0 : Math.round((o.votes / survey.total) * 100);
        const mine = survey.myVote === o.id;
        return (
          <Pressable
            key={o.id}
            onPress={() => vote(o.id)}
            disabled={!canVote || busy}
            accessibilityRole={canVote ? 'button' : 'text'}
            accessibilityLabel={o.votes === null ? `Vote for ${o.label}` : `${o.label}, ${share} percent${mine ? ', your vote' : ''}`}
            style={({ pressed }) => [styles.option, { borderColor: mine ? t.primary : t.border, opacity: pressed || busy ? 0.6 : 1 }]}>
            {o.votes !== null && <View style={[styles.fill, { width: `${share}%`, backgroundColor: LogoColors[[0, 3, 2, 4][i]], opacity: dark ? 0.3 : 1 }]} />}
            <AppText style={{ flex: 1, fontWeight: mine ? '600' : '400' }}>{o.label}</AppText>
            {mine && <Icon name="check-circle-fill" size={16} color={t.primary} />}
            {o.votes !== null && <AppText variant="label">{share}%</AppText>}
          </Pressable>
        );
      })}
      <AppText variant="caption">
        {compact(survey.total)} {survey.total === 1 ? 'vote' : 'votes'} · {survey.ended ? 'Ended' : timeLeft(survey.endsAt)}
      </AppText>
      <ErrorBanner message={error} />
    </View>
  );
}

const styles = StyleSheet.create({
  option: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderRadius: Radius.md, overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0 },
});
