import { LinearGradient } from 'expo-linear-gradient';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icon';
import { Gradient, Radius, Spacing, useTheme } from '@/constants/theme';

const HEIGHT = 64;

/** The tabs in order. Explore isn't here: it opens from the search button on SnapLine. */
const TABS: { route: string; label: string; icon: IconName; selected: IconName }[] = [
  { route: 'index', label: 'SnapLine', icon: 'house', selected: 'house-fill' },
  { route: 'reels', label: 'Reels', icon: 'film-slate', selected: 'film-slate-fill' },
  { route: 'create', label: 'Create', icon: 'plus', selected: 'plus' },
  { route: 'discussions', label: 'Discussions', icon: 'chats-circle', selected: 'chats-circle-fill' },
  { route: 'profile', label: 'Me', icon: 'user-circle', selected: 'user-circle-fill' },
];

/** Room that lists leave at the bottom, so the floating bar never covers the last item. */
export function useTabBarSpace() {
  return HEIGHT + Spacing.three + Spacing.two + useSafeAreaInsets().bottom;
}

/** Floating tab bar. Icons only: the open tab sits in a filled circle, and screen readers get the names. */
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

  return (
    <View style={[styles.wrap, { bottom: insets.bottom + Spacing.two }]} pointerEvents="box-none">
      <View style={[styles.bar, { backgroundColor: overVideo ? 'rgba(20,18,22,0.75)' : t.surface, borderColor: overVideo ? 'rgba(255,255,255,0.15)' : t.border }]}>
        {TABS.map(({ route: name, label, icon, selected }) => {
          const route = state.routes.find((r) => r.name === name);
          if (!route) return null;
          const focused = current === name;
          const press = () => {
            const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
          };
          if (name === 'create') {
            return (
              <Pressable key={name} onPress={press} accessibilityRole="button" accessibilityLabel="Create a post" style={({ pressed }) => pressed && { opacity: 0.8 }}>
                <LinearGradient colors={Gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.create}>
                  <Icon name="plus" weight="bold" size={24} color="#fff" />
                </LinearGradient>
              </Pressable>
            );
          }
          return (
            <Pressable
              key={name}
              onPress={press}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: focused }}
              style={[styles.tab, focused && { backgroundColor: overVideo ? '#fff' : t.text }]}>
              <Icon name={focused ? selected : icon} size={24} color={focused ? (overVideo ? '#000' : t.background) : overVideo ? '#fff' : t.textSecondary} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: Spacing.three, right: Spacing.three, alignItems: 'center' },
  bar: {
    width: '100%',
    maxWidth: 440,
    height: HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.two,
    borderRadius: Radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    boxShadow: '0 8px 24px rgba(40, 16, 8, 0.18)',
  },
  tab: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  create: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
});
