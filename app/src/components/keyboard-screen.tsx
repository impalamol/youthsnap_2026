import { useHeaderHeight } from 'expo-router/react-navigation';
import type { PropsWithChildren } from 'react';
import { KeyboardAvoidingView, type ColorValue, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTheme } from '@/constants/theme';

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
