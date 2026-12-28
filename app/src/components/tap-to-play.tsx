import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { AppText } from '@/components/ui';

/** Over a video that isn't loaded yet, see lib/data-saver.ts. */
export function TapToPlay({ onPress }: { onPress: () => void }) {
  return (
    <Pressable style={[StyleSheet.absoluteFill, styles.fill]} onPress={onPress} accessibilityRole="button" accessibilityLabel="Play video">
      <View style={styles.disc}>
        <Icon name="play-fill" size={28} color="#fff" />
      </View>
      <AppText variant="caption" style={{ color: '#fff' }}>Data Saver is on. Tap to play.</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: '#15191F' },
  disc: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' },
});
