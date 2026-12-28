import { useSyncExternalStore } from 'react';

import { settingStore } from './storage';

/** Data Saver: smaller photos, and a video loads only after a tap. Kept on this phone. */
const read = () => {
  try {
    return settingStore.get('data_saver') === '1';
  } catch {
    return false;
  }
};

let on = read();
const listeners = new Set<() => void>();

export const dataSaverOn = () => on;

export function setDataSaver(next: boolean) {
  on = next;
  try {
    settingStore.set('data_saver', next ? '1' : '0');
  } catch {
    // Can't be saved: it lasts until the app is closed.
  }
  listeners.forEach((tell) => tell());
}

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => {
    listeners.delete(tell);
  };
};

export const useDataSaver = () => useSyncExternalStore(subscribe, dataSaverOn, dataSaverOn);
