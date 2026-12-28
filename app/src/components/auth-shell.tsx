import type { PropsWithChildren, ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { KeyboardScreen, StickyFooter } from '@/components/keyboard-screen';
import { Logo } from '@/components/logo';
import { AppText, Column } from '@/components/ui';
import { Spacing } from '@/constants/theme';

export function AuthShell({ title, subtitle, children, brand, footer }: PropsWithChildren<{ title: string; subtitle?: string; brand?: boolean; /** Main button of a long form, always in sight. */ footer?: ReactNode }>) {
  return (
    <KeyboardScreen>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Column style={{ maxWidth: 440, gap: Spacing.three }}>
            {brand && (
              <View style={styles.brand}>
                <Logo height={48} />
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
        {footer && <StickyFooter>{footer}</StickyFooter>}
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, justifyContent: 'center', padding: Spacing.four },
  brand: { alignItems: 'center', gap: Spacing.one, marginBottom: Spacing.four, marginTop: Spacing.five },
});
