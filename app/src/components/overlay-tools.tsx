import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Sheet } from '@/components/sheet';
import { MAX_OVERLAY_SIZE, MIN_OVERLAY_SIZE } from '@/components/story-canvas';
import { AppText, Button, Field } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import type { StoryOverlay } from '@/lib/types';

const MAX_OVERLAYS = 10;
const COLORS = [
  ['#FFFFFF', 'White'],
  ['#111111', 'Black'],
  ['#FF6B35', 'Orange'],
  ['#FFD23F', 'Yellow'],
  ['#3DDC97', 'Green'],
  ['#4CC9F0', 'Blue'],
  ['#FF4D6D', 'Pink'],
] as const;
const STICKERS = ['😂', '😍', '🥳', '😎', '🥹', '🔥', '💯', '❤️', '🙏', '👏', '🎉', '✨', '🪔', '🎆', '🌈', '🏏', '🎶', '💃', '🛺', '☕', '🍛', '🥭', '🪁', '🇮🇳'];

interface Props {
  overlays: StoryOverlay[];
  onChange: (overlays: StoryOverlay[]) => void;
  selected: number | null;
  onSelect: (index: number | null) => void;
}

/** Buttons for adding text and stickers to a story, and for changing the selected one. */
export function OverlayTools({ overlays, onChange, selected, onSelect }: Props) {
  const t = useTheme();
  const [stickersOpen, setStickersOpen] = useState(false);
  const item = selected === null ? undefined : overlays[selected];
  const full = overlays.length >= MAX_OVERLAYS;

  const add = (kind: StoryOverlay['kind'], text: string) => {
    // Start in the lower half, which stays in view above the tools, and step down so they don't overlap.
    onChange([...overlays, { kind, text, x: 0.5, y: 0.5 + (overlays.length % 5) * 0.09, size: 1, color: '#FFFFFF' }]);
    onSelect(overlays.length);
  };
  const patch = (changes: Partial<StoryOverlay>) => onChange(overlays.map((o, i) => (i === selected ? { ...o, ...changes } : o)));
  const resize = (by: number) => item && patch({ size: Math.min(MAX_OVERLAY_SIZE, Math.max(MIN_OVERLAY_SIZE, item.size + by)) });
  const remove = () => {
    onChange(overlays.filter((_, i) => i !== selected));
    onSelect(null);
  };

  return (
    <View style={{ gap: Spacing.three }}>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Button title="Text" icon="text" variant="secondary" small onPress={() => add('text', '')} disabled={full} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="Sticker" icon="happy-outline" variant="secondary" small onPress={() => setStickersOpen(true)} disabled={full} />
        </View>
      </View>

      {item && (
        <View style={[styles.panel, { backgroundColor: t.surface }]}>
          {item.kind === 'text' && (
            <>
              <Field label="Text on your story" value={item.text} onChangeText={(text) => patch({ text })} maxLength={100} placeholder="Type here…" autoFocus />
              <View style={styles.colors}>
                {COLORS.map(([color, name]) => (
                  <Pressable
                    key={color}
                    onPress={() => patch({ color })}
                    hitSlop={4}
                    style={[styles.color, { backgroundColor: color, borderColor: item.color === color ? t.primary : t.border }]}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: item.color === color }}
                    accessibilityLabel={name}
                  />
                ))}
              </View>
            </>
          )}
          <View style={styles.row}>
            <Tool icon="remove" label="Smaller" onPress={() => resize(-0.25)} />
            <Tool icon="add" label="Bigger" onPress={() => resize(0.25)} />
            <AppText variant="caption" style={{ flex: 1 }}>
              Drag it on the preview to move it.
            </AppText>
            <Tool icon="trash-outline" label="Remove" onPress={remove} />
          </View>
        </View>
      )}

      <Sheet visible={stickersOpen} onClose={() => setStickersOpen(false)} title="Stickers">
        <View style={styles.stickers}>
          {STICKERS.map((s) => (
            <Pressable
              key={s}
              style={styles.sticker}
              onPress={() => {
                add('sticker', s);
                setStickersOpen(false);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Add ${s}`}>
              <AppText style={{ fontSize: 34, lineHeight: 44 }}>{s}</AppText>
            </Pressable>
          ))}
        </View>
      </Sheet>
    </View>
  );
}

function Tool({ icon, label, onPress }: { icon: 'add' | 'remove' | 'trash-outline'; label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} style={[styles.tool, { backgroundColor: t.surfaceStrong }]} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={20} color={t.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  panel: { borderRadius: Radius.md, padding: Spacing.three, gap: Spacing.three },
  colors: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  color: { width: 36, height: 36, borderRadius: 18, borderWidth: 3 },
  tool: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  stickers: { flexDirection: 'row', flexWrap: 'wrap' },
  sticker: { width: '16.66%', minHeight: 52, alignItems: 'center', justifyContent: 'center' },
});
