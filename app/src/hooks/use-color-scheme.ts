import { useSyncExternalStore } from 'react';
import { Appearance, Platform, useColorScheme as usePhoneScheme } from 'react-native';

import { settingStore } from '@/lib/storage';

/** Light, dark, or whatever the phone uses. Kept on this phone. */
export type LookChoice = 'light' | 'dark' | 'phone';

const read = (): LookChoice => {
  try {
    const saved = settingStore.get('look');
    return saved === 'light' || saved === 'dark' ? saved : 'phone';
  } catch {
    return 'phone';
  }
};

let choice = read();
const listeners = new Set<() => void>();

/** The phone's own parts, such as the keyboard, menus and the status bar, follow too. */
const tellPhone = () => {
  if (Platform.OS !== 'web') Appearance.setColorScheme(choice === 'phone' ? 'unspecified' : choice);
};
if (choice !== 'phone') tellPhone();

export function setLook(next: LookChoice) {
  choice = next;
  try {
    settingStore.set('look', next);
  } catch {
    // Can't be saved: it lasts until the app is closed.
  }
  tellPhone();
  listeners.forEach((tell) => tell());
}

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => {
    listeners.delete(tell);
  };
};

export const useLook = () => useSyncExternalStore(subscribe, () => choice, () => choice);

export function useColorScheme() {
  const phone = usePhoneScheme();
  const look = useLook();
  return look === 'phone' ? phone : look;
}
