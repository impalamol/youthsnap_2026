import { Stack, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Logo } from '@/components/logo';
import { AppText, Column, EmptyState } from '@/components/ui';
import { LogoColors, Radius, Spacing, useTheme } from '@/constants/theme';
import { INFO_PAGES, type InfoPage } from '@/lib/info-pages';

/** About, rules and legal pages. Outside the login, so people can read them before they sign up. */
export default function InfoScreen() {
  const t = useTheme();
  const { bottom } = useSafeAreaInsets();
  const { page: name } = useLocalSearchParams<{ page: string }>();
  const page: InfoPage | undefined = Object.hasOwn(INFO_PAGES, name) ? INFO_PAGES[name as keyof typeof INFO_PAGES] : undefined;
  return (
    <ScrollView style={{ backgroundColor: t.background }} contentContainerStyle={{ paddingBottom: bottom + Spacing.five }}>
      <Stack.Screen options={{ title: page?.title ?? '' }} />
      {!page ? (
        <EmptyState icon="warning-circle" title="Page not found" message="Go back and try again." />
      ) : (
        <Column style={{ padding: Spacing.three, gap: Spacing.four }}>
          {name === 'about' && <Logo height={40} />}
          {page.draft && (
            <View style={[styles.draft, { backgroundColor: LogoColors[1] }]}>
              <AppText variant="small" style={{ color: '#101214', fontWeight: '700' }}>
                Draft. This text still has to be completed and checked before YouthSnap opens to everyone.
              </AppText>
            </View>
          )}
          <AppText>{page.intro}</AppText>
          {page.sections.map((s) => (
            <View key={s.heading} style={{ gap: Spacing.one }}>
              <AppText variant="heading" accessibilityRole="header">
                {s.heading}
              </AppText>
              <AppText selectable style={{ lineHeight: 24 }}>
                {s.text}
              </AppText>
            </View>
          ))}
        </Column>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  draft: { borderRadius: Radius.md, padding: Spacing.three },
});
