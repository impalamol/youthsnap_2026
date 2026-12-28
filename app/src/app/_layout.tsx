import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { View } from 'react-native';

import { Button, EmptyState } from '@/components/ui';
import { Colors, useTheme } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { HeartsProvider } from '@/lib/hearts';
import { FONTS, fontFamily } from '@/lib/fonts';
import { SessionProvider, useSession } from '@/lib/session';

SplashScreen.preventAutoHideAsync();

const navigationFont = (weight: '400' | '500' | '600') => ({ fontFamily: fontFamily(weight), fontWeight: 'normal' as const });
const NAVIGATION_FONTS = { regular: navigationFont('400'), medium: navigationFont('500'), bold: navigationFont('600'), heavy: navigationFont('600') };

export default function RootLayout() {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const c = Colors[scheme];
  // Without the font (it is part of the app, so that is rare) the phone's own font is used.
  const [fontsReady, fontsFailed] = useFonts(FONTS);
  if (!fontsReady && !fontsFailed) return null;
  return (
    <ThemeProvider
      value={{
        ...base,
        colors: { ...base.colors, primary: c.primary, background: c.background, card: c.background, text: c.text, border: c.border },
        fonts: NAVIGATION_FONTS,
      }}>
      <SessionProvider>
        <HeartsProvider>
          <RootNavigator />
        </HeartsProvider>
      </SessionProvider>
    </ThemeProvider>
  );
}

function RootNavigator() {
  const t = useTheme();
  const { user, isLoading, offline, retry } = useSession();

  useEffect(() => {
    if (!isLoading) SplashScreen.hideAsync();
  }, [isLoading]);

  if (isLoading) return null;
  if (offline && !user) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: t.background }}>
        <EmptyState
          icon="cloud-slash"
          title="Can’t reach YouthSnap"
          message="Check your internet connection. You are still logged in."
          action={<Button title="Try again" onPress={retry} />}
        />
      </View>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!!user}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Protected guard={!user}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      {/* Last, so it is never the screen the app starts on. */}
      <Stack.Screen name="info/[page]" options={{ headerShown: true, headerShadowVisible: false, headerBackButtonDisplayMode: 'minimal', headerTitleStyle: { fontSize: 17 }, title: '' }} />
    </Stack>
  );
}
