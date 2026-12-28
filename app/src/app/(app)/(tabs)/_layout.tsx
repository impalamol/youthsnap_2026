import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import type { ComponentProps } from 'react';
import type { ColorValue } from 'react-native';

import { useTheme } from '@/constants/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

const icon =
  (name: IconName, focusedName: IconName) =>
  function TabIcon({ color, focused, size }: { color: ColorValue; focused: boolean; size: number }) {
    return <Ionicons name={focused ? focusedName : name} size={size} color={color} />;
  };

export default function TabsLayout() {
  const t = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShadowVisible: false,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: t.primary,
        tabBarInactiveTintColor: t.textSecondary,
        tabBarStyle: { backgroundColor: t.background, borderTopColor: t.border },
      }}>
      <Tabs.Screen name="index" options={{ title: 'SnapLine', headerShown: false, tabBarIcon: icon('home-outline', 'home') }} />
      <Tabs.Screen
        name="reels"
        options={{
          title: 'Reels',
          headerShown: false,
          tabBarIcon: icon('film-outline', 'film'),
          // Reels are full-screen video, so the tab bar goes dark with them.
          tabBarStyle: { backgroundColor: '#000', borderTopColor: '#222' },
          tabBarActiveTintColor: '#fff',
        }}
      />
      <Tabs.Screen name="search" options={{ title: 'Explore', headerShown: false, href: null }} />
      <Tabs.Screen
        name="create"
        options={{ title: 'Create', tabBarIcon: ({ size }) => <Ionicons name="add-circle" size={size + 10} color={t.primary} /> }}
        listeners={{
          tabPress: (e) => {
            e.preventDefault();
            router.push('/compose');
          },
        }}
      />
      <Tabs.Screen name="discussions" options={{ title: 'Discussions', tabBarIcon: icon('chatbubbles-outline', 'chatbubbles') }} />
      <Tabs.Screen name="profile" options={{ title: 'Me', headerShown: false, tabBarIcon: icon('person-circle-outline', 'person-circle') }} />
    </Tabs>
  );
}
