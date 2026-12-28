import { usePathname } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icon';
import { AppText } from '@/components/ui';
import { LogoColors, useTheme } from '@/constants/theme';
import { get } from '@/lib/api';
import { CLIPS } from '@/lib/names';

const UNREAD_EVERY_MS = 30_000;

/** The tabs in order, each with its own colour from the logo. Explore opens from the search button on SnapLine. */
const TABS: { route: string; label: string; icon: IconName; selected: IconName; color: string }[] = [
  { route: 'index', label: 'SnapLine', icon: 'house', selected: 'house-fill', color: LogoColors[0] },
  { route: 'reels', label: CLIPS, icon: 'film-slate', selected: 'film-slate-fill', color: LogoColors[1] },
  { route: 'create', label: 'Create a post', icon: 'plus', selected: 'plus', color: '' },
  { route: 'messages', label: 'Messages', icon: 'paper-plane-tilt', selected: 'paper-plane-tilt-fill', color: LogoColors[2] },
  { route: 'profile', label: 'Me', icon: 'user-circle', selected: 'user-circle-fill', color: LogoColors[3] },
];

/** Icons only; screen readers get the names. The open tab is filled in like a letter of the logo. */
export function TabBar({ state, navigation }: BottomTabBarProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [typing, setTyping] = useState(false);
  const current = state.routes[state.index].name;
  const overVideo = current === 'reels';
  const [unread, setUnread] = useState(0);
  const path = usePathname();

  // Asked again on every change of screen, so the number is right after reading a chat.
  useEffect(() => {
    let cancelled = false;
    const load = () => get<{ unread: number }>('/messages/unread').then((r) => !cancelled && setUnread(r.unread)).catch(() => {});
    load();
    const timer = setInterval(load, UNREAD_EVERY_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [path]);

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
        const count = name === 'messages' ? unread : 0;
        const press = () => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
        };
        return (
          <Pressable
            key={name}
            onPress={press}
            accessibilityRole={create ? 'button' : 'tab'}
            accessibilityLabel={count ? `${label}, ${count} unread` : label}
            accessibilityState={create ? undefined : { selected: focused }}
            style={({ pressed }) => [styles.tab, pressed && { opacity: 0.6 }]}>
            <View style={styles.shape}>
              {/* A layer of its own, made together with its round corners: a colour added later was square on a phone. */}
              {(focused || create) && <View style={[styles.fill, { backgroundColor: create ? ink : color }]} />}
              <Icon
                name={focused ? selected : icon}
                size={create ? 18 : 22}
                weight={create ? 'bold' : undefined}
                color={focused ? '#101214' : create ? (overVideo ? '#000' : t.surface) : ink}
              />
              {count > 0 && (
                <View style={[styles.count, { backgroundColor: t.primary, borderColor: overVideo ? '#000' : t.surface }]}>
                  <AppText style={styles.countText}>{count > 99 ? '99+' : count}</AppText>
                </View>
              )}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, height: 52, alignItems: 'center', justifyContent: 'center' },
  count: { position: 'absolute', top: -2, right: -4, minWidth: 19, height: 19, borderRadius: 8, borderWidth: 2, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center' },
  countText: { color: '#fff', fontSize: 10, lineHeight: 13, fontWeight: '800' },
  shape: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  fill: { position: 'absolute', top: 0, left: 0, width: 38, height: 38, borderRadius: 12, overflow: 'hidden' },
});
