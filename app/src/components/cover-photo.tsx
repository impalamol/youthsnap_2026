import { Image } from 'expo-image';
import { useIsFocused } from 'expo-router/react-navigation';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/constants/theme';
import { mediaUri } from '@/lib/api';

/** Spec: phones show the four cover photos two at a time, changing every 10 seconds. */
const SLIDE_MS = 10_000;

export function CoverPhoto({ urls }: { urls: string[] }) {
  const t = useTheme();
  const focused = useIsFocused();
  const [page, setPage] = useState(0);
  const pages = Math.ceil(urls.length / 2);

  useEffect(() => {
    if (pages < 2 || !focused) return;
    const id = setInterval(() => setPage((p) => p + 1), SLIDE_MS);
    return () => clearInterval(id);
  }, [pages, focused]);

  if (urls.length === 0) return null;
  const start = (page % pages) * 2;
  return (
    <View style={[styles.cover, { backgroundColor: t.surface }]} accessible accessibilityRole="image" accessibilityLabel="Cover photo">
      {urls.slice(start, start + 2).map((url, i) => (
        // Keyed by side, so a change cross-fades instead of flashing.
        <Image key={i} source={{ uri: mediaUri(url) }} style={{ flex: 1 }} contentFit="cover" transition={600} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { width: '100%', aspectRatio: 8 / 3, flexDirection: 'row', gap: 2, overflow: 'hidden' },
});
