import { useHeaderHeight } from 'expo-router/react-navigation';
import type { PropsWithChildren } from 'react';
import { KeyboardAvoidingView, StyleSheet, View, type ColorValue, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { MaxContentWidth, Spacing, useTheme } from '@/constants/theme';

/**
 * Base for every screen with a text input. Android draws edge-to-edge and no longer resizes the
 * window for the keyboard, so without this the keyboard covers the input. Also keeps content
 * clear of the system navigation bar, and of the status bar when the screen has no header.
 */
export function KeyboardScreen({ children, style, background }: PropsWithChildren<{ style?: StyleProp<ViewStyle>; background?: ColorValue }>) {
  const t = useTheme();
  const headerHeight = useHeaderHeight();
  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: background ?? t.background }}
      edges={headerHeight > 0 ? ['bottom', 'left', 'right'] : ['top', 'bottom', 'left', 'right']}>
      <KeyboardAvoidingView style={[{ flex: 1 }, style]} behavior="padding" keyboardVerticalOffset={headerHeight}>
        {children}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/**
 * The page's main button, always in sight below the part that scrolls, and above the keyboard. Goes after the
 * ScrollView inside a KeyboardScreen; on any other page give it `safe`, to stay clear of the phone's own buttons.
 */
export function StickyFooter({ children, safe }: PropsWithChildren<{ safe?: boolean }>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.footer, { backgroundColor: t.background, borderTopColor: t.border }, safe && { paddingBottom: insets.bottom + 10 }]}>
      <View style={styles.inside}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: Spacing.three, paddingVertical: 10 },
  inside: { width: '100%', maxWidth: MaxContentWidth - 2 * Spacing.three, alignSelf: 'center', gap: Spacing.two },
});
