import type { PropsWithChildren } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { KeyboardScreen } from '@/components/keyboard-screen';
import { AppText, Column } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';

export function AuthShell({ title, subtitle, children, brand }: PropsWithChildren<{ title: string; subtitle?: string; brand?: boolean }>) {
  const t = useTheme();
  return (
    <KeyboardScreen>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Column style={{ maxWidth: 440, gap: Spacing.three }}>
            {brand && (
              <View style={styles.brand}>
                <AppText style={[styles.logo, { color: t.primary }]}>
                  Youth<AppText style={[styles.logo, { color: t.accent }]}>Snap</AppText>
                </AppText>
                <AppText color="textSecondary">Share moments, share happiness ✨</AppText>
              </View>
            )}
            <View style={{ gap: Spacing.one, marginBottom: Spacing.two }}>
              <AppText variant="title">{title}</AppText>
              {subtitle && <AppText color="textSecondary">{subtitle}</AppText>}
            </View>
            {children}
          </Column>
        </ScrollView>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, justifyContent: 'center', padding: Spacing.four },
  brand: { alignItems: 'center', gap: Spacing.one, marginBottom: Spacing.four, marginTop: Spacing.five },
  logo: { fontSize: 40, lineHeight: 48, fontWeight: '900', letterSpacing: -1 },
});
