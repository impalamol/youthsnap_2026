import { router } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import type { ColorValue } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { useTheme } from '@/constants/theme';

const icon =
  (name: IconName, focusedName: IconName) =>
  function TabIcon({ color, focused, size }: { color: ColorValue; focused: boolean; size: number }) {
    return <Icon name={focused ? focusedName : name} size={size} color={color} />;
  };

export default function TabsLayout() {
  const t = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShadowVisible: false,
        tabBarHideOnKeyboard: true,
        tabBarLabelStyle: { lineHeight: 14 },
        tabBarActiveTintColor: t.primary,
        tabBarInactiveTintColor: t.textSecondary,
        tabBarStyle: { backgroundColor: t.background, borderTopColor: t.border },
      }}>
      <Tabs.Screen name="index" options={{ title: 'SnapLine', headerShown: false, tabBarIcon: icon('house', 'house-fill') }} />
      <Tabs.Screen
        name="reels"
        options={{
          title: 'Reels',
          headerShown: false,
          tabBarIcon: icon('film-slate', 'film-slate-fill'),
          // Reels are full-screen video, so the tab bar goes dark with them.
          tabBarStyle: { backgroundColor: '#000', borderTopColor: '#222' },
          tabBarActiveTintColor: '#fff',
        }}
      />
      <Tabs.Screen name="search" options={{ title: 'Explore', headerShown: false, href: null }} />
      <Tabs.Screen
        name="create"
        options={{ title: 'Create', tabBarIcon: ({ size }) => <Icon name="plus-circle-fill" size={size + 10} color={t.primary} /> }}
        listeners={{
          tabPress: (e) => {
            e.preventDefault();
            router.push('/compose');
          },
        }}
      />
      <Tabs.Screen name="discussions" options={{ title: 'Discussions', tabBarIcon: icon('chats-circle', 'chats-circle-fill') }} />
      <Tabs.Screen name="profile" options={{ title: 'Me', headerShown: false, tabBarIcon: icon('user-circle', 'user-circle-fill') }} />
    </Tabs>
  );
}
