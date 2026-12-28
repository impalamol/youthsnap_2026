import { Image } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';

import { Icon } from '@/components/icon';
import { AppText } from '@/components/ui';
import { LogoColors, Radius, Spacing, useTheme } from '@/constants/theme';
import { get, mediaUri, post } from '@/lib/api';
import type { SpecialDay } from '@/lib/types';

function localDate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** A small card in the corner with the wish of the day. */
export function DayWishCard({ day, onClose }: { day: Pick<SpecialDay, 'emoji' | 'title' | 'message' | 'bannerUrl'>; onClose?: () => void }) {
  const t = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
      {day.bannerUrl ? (
        <Image source={{ uri: mediaUri(day.bannerUrl) }} style={styles.banner} contentFit="cover" />
      ) : (
        <View style={[styles.banner, styles.plain]}>
          <AppText style={{ fontSize: 40, lineHeight: 54 }}>{day.emoji}</AppText>
        </View>
      )}
      <View style={{ padding: 14, gap: 4 }}>
        <AppText variant="heading">
          {day.title} {day.bannerUrl ? day.emoji : ''}
        </AppText>
        <AppText variant="small" color="textSecondary">{day.message}</AppText>
      </View>
      {onClose && (
        <Pressable onPress={onClose} hitSlop={8} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
          <Icon name="x" size={16} color="#fff" />
        </Pressable>
      )}
    </View>
  );
}

export function DayWish() {
  const [wish, setWish] = useState<{ day: SpecialDay; date: string } | null>(null);

  useFocusEffect(
    useCallback(() => {
      const date = localDate();
      get<{ day: SpecialDay | null }>(`/days/today?date=${date}`)
        .then((r) => setWish(r.day && { day: r.day, date }))
        .catch(() => {});
    }, []),
  );

  if (!wish) return null;
  const close = () => {
    post('/days/seen', { date: wish.date }).catch(() => {});
    setWish(null);
  };
  return (
    <Animated.View entering={FadeInDown.delay(600)} exiting={FadeOutDown} style={styles.corner}>
      <DayWishCard day={wish.day} onClose={close} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  corner: { position: 'absolute', right: Spacing.three, bottom: Spacing.three },
  card: { width: 240, borderRadius: Radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', elevation: 6, boxShadow: '0 6px 20px rgba(0,0,0,0.16)' },
  banner: { width: '100%', height: 110 },
  plain: { alignItems: 'center', justifyContent: 'center', backgroundColor: LogoColors[4] },
  close: { position: 'absolute', top: 8, right: 8, width: 30, height: 30, borderRadius: 10, backgroundColor: 'rgba(16,18,20,0.6)', alignItems: 'center', justifyContent: 'center' },
});
