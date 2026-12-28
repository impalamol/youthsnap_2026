import { ScrollView, StyleSheet, View } from 'react-native';

import { AppText, Column, ToggleRow } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { setDataSaver, useDataSaver } from '@/lib/data-saver';
import { clips } from '@/lib/names';

/** Uses less mobile data. */
export default function DataSaverScreen() {
  const t = useTheme();
  const on = useDataSaver();
  return (
    <ScrollView style={{ backgroundColor: t.background }}>
      <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
        <View style={[styles.card, { backgroundColor: t.surface }]}>
          <ToggleRow label="Data Saver" description="Uses less mobile data and helps on a slow network" value={on} onChange={setDataSaver} />
        </View>
        <AppText variant="caption" style={{ paddingHorizontal: Spacing.two }}>
          When it is on, photos are smaller, and videos and {clips} start only when you tap them. Stories still play by themselves. Your own posts are always sent in full quality.
        </AppText>
      </Column>
    </ScrollView>
  );
}

const styles = StyleSheet.create({ card: { borderRadius: Radius.md, paddingHorizontal: Spacing.three } });
