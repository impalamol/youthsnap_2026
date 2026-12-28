import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icon';
import { LogoColors, useTheme } from '@/constants/theme';

/** The tabs in order, each with its own colour from the logo. Explore opens from the search button on SnapLine. */
const TABS: { route: string; label: string; icon: IconName; selected: IconName; color: string }[] = [
  { route: 'index', label: 'SnapLine', icon: 'house', selected: 'house-fill', color: LogoColors[0] },
  { route: 'reels', label: 'Reels', icon: 'film-slate', selected: 'film-slate-fill', color: LogoColors[1] },
  { route: 'create', label: 'Create a post', icon: 'plus', selected: 'plus', color: '' },
  { route: 'discussions', label: 'Discussions', icon: 'chats-circle', selected: 'chats-circle-fill', color: LogoColors[2] },
  { route: 'profile', label: 'Me', icon: 'user-circle', selected: 'user-circle-fill', color: LogoColors[3] },
];

/** Icons only; screen readers get the names. The open tab is filled in like a letter of the logo. */
export function TabBar({ state, navigation }: BottomTabBarProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [typing, setTyping] = useState(false);
  const current = state.routes[state.index].name;
  const overVideo = current === 'reels';

  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setTyping(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setTyping(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

  if (typing) return null;

  const ink = overVideo ? '#fff' : t.text;
  return (
    <View style={[styles.bar, { paddingBottom: insets.bottom, backgroundColor: overVideo ? '#000' : t.surface, borderTopColor: overVideo ? '#24272B' : t.border }]}>
      {TABS.map(({ route: name, label, icon, selected, color }) => {
        const route = state.routes.find((r) => r.name === name);
        if (!route) return null;
        const focused = current === name;
        const create = name === 'create';
        const press = () => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
        };
        return (
          <Pressable
            key={name}
            onPress={press}
            accessibilityRole={create ? 'button' : 'tab'}
            accessibilityLabel={label}
            accessibilityState={create ? undefined : { selected: focused }}
            style={({ pressed }) => [styles.tab, pressed && { opacity: 0.6 }]}>
            <View style={[styles.shape, focused && { backgroundColor: color }, create && { backgroundColor: ink }]}>
              <Icon
                name={focused ? selected : icon}
                size={create ? 22 : 25}
                weight={create ? 'bold' : undefined}
                color={focused ? '#101214' : create ? (overVideo ? '#000' : t.surface) : ink}
              />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, height: 60, alignItems: 'center', justifyContent: 'center' },
  shape: { width: 50, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
