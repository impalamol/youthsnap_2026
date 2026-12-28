import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { get, mediaUri } from '@/lib/api';

interface Highlight {
  id: number;
  title: string;
  count: number;
  coverUrl: string | null;
}

/** Story highlights on a profile. The owner can add one, or hold one to change it. */
export function HighlightsRow({ snapname, isMe }: { snapname: string; isMe: boolean }) {
  const t = useTheme();
  const [items, setItems] = useState<Highlight[]>([]);

  useFocusEffect(
    useCallback(() => {
      get<{ highlights: Highlight[] }>(`/stories/highlights/user/${snapname}`)
        .then((r) => setItems(r.highlights))
        .catch(() => {});
    }, [snapname]),
  );

  if (!isMe && items.length === 0) return null;
  const edit = (id: number) => router.push({ pathname: '/highlight-edit', params: { id } });

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {isMe && (
        <Circle label="New" accessibilityLabel="New highlight" onPress={() => router.push('/highlight-edit')}>
          <Ionicons name="add" size={28} color={t.text} />
        </Circle>
      )}
      {items.map((h) => (
        <Circle
          key={h.id}
          label={h.title}
          accessibilityLabel={`Highlight ${h.title}`}
          onPress={() => router.push({ pathname: '/stories/[snapname]', params: { snapname, highlight: h.id } })}
          onLongPress={isMe ? () => edit(h.id) : undefined}>
          {h.coverUrl ? (
            <Image source={{ uri: mediaUri(h.coverUrl) }} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : (
            <Ionicons name="film-outline" size={24} color={t.textSecondary} />
          )}
        </Circle>
      ))}
    </ScrollView>
  );
}

function Circle({
  label,
  accessibilityLabel,
  onPress,
  onLongPress,
  children,
}: {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  onLongPress?: () => void;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} style={styles.item} accessibilityRole="button" accessibilityLabel={accessibilityLabel}>
      <View style={[styles.ring, { borderColor: t.border }]}>
        <View style={[styles.circle, { backgroundColor: t.surface }]}>{children}</View>
      </View>
      <AppText variant="caption" color="text" numberOfLines={1} style={styles.label}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { gap: Spacing.three, paddingHorizontal: Spacing.three, paddingBottom: Spacing.three },
  item: { width: 70, alignItems: 'center', gap: 4 },
  ring: { borderWidth: 1.5, borderRadius: 999, padding: 3 },
  circle: { width: 58, height: 58, borderRadius: 29, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  label: { maxWidth: 70, textAlign: 'center' },
});
