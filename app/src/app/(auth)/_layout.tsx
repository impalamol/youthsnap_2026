import { Stack } from 'expo-router';

import { useTheme } from '@/constants/theme';

export default function AuthLayout() {
  const t = useTheme();
  return (
    <Stack screenOptions={{ headerStyle: { backgroundColor: t.background }, headerTitle: '', headerShadowVisible: false, headerBackButtonDisplayMode: 'minimal', headerTitleStyle: { fontSize: 17 } }}>
      <Stack.Screen name="index" options={{ headerShown: false, title: 'Log in' }} />
      <Stack.Screen name="signup" options={{ title: 'Create account' }} />
      <Stack.Screen name="verify" options={{ title: 'Verify' }} />
      <Stack.Screen name="forgot" options={{ title: 'Forgot password' }} />
    </Stack>
  );
}
