import { router } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';

import { TabBar } from '@/components/tab-bar';

export default function TabsLayout() {
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShadowVisible: false, headerTitleStyle: { fontSize: 17 } }}>
      <Tabs.Screen name="index" options={{ title: 'SnapLine', headerShown: false }} />
      <Tabs.Screen name="reels" options={{ title: 'Reels', headerShown: false }} />
      <Tabs.Screen name="search" options={{ title: 'Explore', headerShown: false, href: null }} />
      <Tabs.Screen
        name="create"
        options={{ title: 'Create' }}
        listeners={{
          tabPress: (e) => {
            e.preventDefault();
            router.push('/compose');
          },
        }}
      />
      <Tabs.Screen name="discussions" options={{ title: 'Discussions' }} />
      <Tabs.Screen name="profile" options={{ title: 'Me', headerShown: false }} />
    </Tabs>
  );
}
