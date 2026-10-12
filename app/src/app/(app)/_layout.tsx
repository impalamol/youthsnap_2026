import { Stack } from 'expo-router';
import { View } from 'react-native';

import { SnapTimerBanner, SnapTimerSetup } from '@/components/snap-timer';

export default function AppLayout() {
  return (
    <View style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShadowVisible: false, headerBackButtonDisplayMode: 'minimal' }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="compose" options={{ presentation: 'modal', title: 'Create post' }} />
        <Stack.Screen name="post/[id]" options={{ title: 'Post' }} />
        <Stack.Screen name="user/[snapname]" options={{ title: '' }} />
        <Stack.Screen name="hashtag/[tag]" options={{ title: '' }} />
        <Stack.Screen name="discussion/[id]" options={{ title: 'Discussion' }} />
        <Stack.Screen name="new-discussion" options={{ presentation: 'modal', title: 'Start a discussion' }} />
        <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
        <Stack.Screen name="edit-profile" options={{ title: 'Edit profile' }} />
        <Stack.Screen name="saved" options={{ title: 'Saved' }} />
      </Stack>
      <SnapTimerSetup />
      <SnapTimerBanner />
    </View>
  );
}
