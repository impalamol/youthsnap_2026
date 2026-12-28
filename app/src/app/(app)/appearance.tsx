import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { AppText, Column } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { setLook, useLook, type LookChoice } from '@/hooks/use-color-scheme';

const CHOICES: { key: LookChoice; icon: IconName; title: string; detail: string }[] = [
  { key: 'light', icon: 'sun', title: 'Light', detail: 'White and light gray' },
  { key: 'dark', icon: 'moon', title: 'Dark', detail: 'Easier on the eyes at night' },
  { key: 'phone', icon: 'device-mobile', title: 'Same as phone', detail: 'Changes together with your phone’s setting' },
];

/** Light or dark mode. */
export default function AppearanceScreen() {
  const t = useTheme();
  const look = useLook();
  return (
    <ScrollView style={{ backgroundColor: t.background }}>
      <Column style={{ padding: Spacing.three }}>
        <View style={{ borderRadius: Radius.md, paddingHorizontal: Spacing.three, backgroundColor: t.surface }} accessibilityRole="radiogroup">
          {CHOICES.map((c) => {
            const selected = c.key === look;
            return (
              <Pressable key={c.key} onPress={() => setLook(c.key)} style={styles.row} accessibilityRole="radio" accessibilityState={{ checked: selected }}>
                <Icon name={c.icon} size={22} color={selected ? t.primary : t.text} />
                <View style={{ flex: 1 }}>
                  <AppText variant="label">{c.title}</AppText>
                  <AppText variant="caption">{c.detail}</AppText>
                </View>
                <View style={[styles.ring, { borderColor: selected ? t.primary : t.border }]}>{selected && <View style={[styles.dot, { backgroundColor: t.primary }]} />}</View>
              </Pressable>
            );
          })}
        </View>
      </Column>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 66, paddingVertical: Spacing.two },
  ring: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
