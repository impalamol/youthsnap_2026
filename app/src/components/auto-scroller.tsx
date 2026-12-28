import { useKeepAwake } from 'expo-keep-awake';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Sheet } from '@/components/sheet';
import { useTabBarSpace } from '@/components/tab-bar';
import { AppText, Chip } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';

const SECONDS = [5, 10, 15, 20, 30];

/** Chip that turns the Auto Scroller on and picks its speed. */
export function AutoScroller({ seconds, onChange }: { seconds: number | null; onChange: (seconds: number | null) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Chip label="⏬ Auto" selected={seconds !== null} onPress={() => setOpen(true)} />
      <Sheet visible={open} onClose={() => setOpen(false)} title="Auto Scroller">
        <AppText color="textSecondary">Moves to the next post by itself after:</AppText>
        <View style={styles.options}>
          {SECONDS.map((s) => (
            <Chip
              key={s}
              label={`${s} seconds`}
              selected={seconds === s}
              onPress={() => {
                onChange(s);
                setOpen(false);
              }}
            />
          ))}
        </View>
      </Sheet>
    </>
  );
}

/** Shown over the feed while the Auto Scroller runs, so it can be stopped on any post. */
export function AutoScrollBar({ seconds, onStop }: { seconds: number; onStop: () => void }) {
  const t = useTheme();
  const bottom = useTabBarSpace();
  useKeepAwake();
  return (
    <Pressable onPress={onStop} style={[styles.bar, { bottom, backgroundColor: t.surfaceStrong, borderColor: t.border }]} accessibilityRole="button" accessibilityLabel="Stop Auto Scroller">
      <Icon name="pause-fill" size={18} color={t.text} />
      <AppText variant="label">Auto: {seconds} s</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, paddingVertical: Spacing.three },
  bar: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 44,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
