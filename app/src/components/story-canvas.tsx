import { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { Text } from '@/components/text';
import type { StoryOverlay } from '@/lib/types';

const RATIO = 9 / 16;
export const MIN_OVERLAY_SIZE = 0.5;
export const MAX_OVERLAY_SIZE = 3;

const clamp = (n: number) => Math.min(1, Math.max(0, n));

interface Props {
  overlays: StoryOverlay[];
  /** The photo or video. It should fill the canvas with contentFit="contain". */
  children: ReactNode;
  /** Set these to let the person drag and select overlays. */
  selected?: number | null;
  onSelect?: (index: number) => void;
  onMove?: (index: number, x: number, y: number) => void;
}

/**
 * The largest 9:16 frame that fits the space, with the story's text and stickers on it. Overlay
 * positions and sizes are fractions of this frame, so a story looks the same on every phone.
 */
export function StoryCanvas({ overlays, children, selected, onSelect, onMove }: Props) {
  const [space, setSpace] = useState({ width: 0, height: 0 });
  const width = Math.min(space.width, space.height * RATIO);
  const height = width / RATIO;

  return (
    <View
      style={styles.space}
      onLayout={(e) => setSpace({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      pointerEvents={onMove ? 'box-none' : 'none'}>
      {width > 0 && (
        <View style={{ width, height, overflow: 'hidden' }} pointerEvents="box-none">
          {children}
          {overlays.map((item, i) => (
            <Overlay
              key={i}
              item={item}
              width={width}
              height={height}
              selected={selected === i}
              onSelect={onSelect && (() => onSelect(i))}
              onMove={onMove && ((x, y) => onMove(i, x, y))}
            />
          ))}
        </View>
      )}
    </View>
  );
}

function Overlay({
  item,
  width,
  height,
  selected,
  onSelect,
  onMove,
}: {
  item: StoryOverlay;
  width: number;
  height: number;
  selected: boolean;
  onSelect?: () => void;
  onMove?: (x: number, y: number) => void;
}) {
  const start = useRef({ pageX: 0, pageY: 0, x: 0, y: 0 });
  const fontSize = width * (item.kind === 'sticker' ? 0.18 : 0.075) * item.size;
  const box = width * 0.92;

  const grant = (e: GestureResponderEvent) => {
    start.current = { pageX: e.nativeEvent.pageX, pageY: e.nativeEvent.pageY, x: item.x, y: item.y };
    onSelect?.();
  };
  const move = (e: GestureResponderEvent) => {
    const s = start.current;
    onMove?.(clamp(s.x + (e.nativeEvent.pageX - s.pageX) / width), clamp(s.y + (e.nativeEvent.pageY - s.pageY) / height));
  };

  return (
    // This box is centred on the overlay's position, so text of any length stays centred there.
    <View
      style={[styles.box, { width: box, height, left: item.x * width - box / 2, top: item.y * height - height / 2 }]}
      pointerEvents="box-none">
      <View
        style={[styles.item, selected && styles.selected]}
        onStartShouldSetResponder={() => !!onMove}
        onResponderGrant={grant}
        onResponderMove={move}
        onResponderTerminationRequest={() => false}
        accessible
        accessibilityLabel={onMove ? `${item.kind === 'text' ? 'Text' : 'Sticker'} ${item.text}. Drag to move.` : item.text}>
        <Text
          allowFontScaling={false}
          style={[{ fontSize, lineHeight: fontSize * 1.3, color: item.color }, item.kind === 'text' && styles.text]}>
          {item.text}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  space: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  box: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  item: { padding: 4, borderWidth: 1, borderColor: 'transparent', borderRadius: 6 },
  selected: { borderColor: '#fff', borderStyle: 'dashed' },
  text: {
    userSelect: 'none',
    fontWeight: '800',
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.55)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
});
