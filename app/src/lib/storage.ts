import * as SecureStore from 'expo-secure-store';

/** Session token storage — the device keychain / keystore on iOS and Android. */
export const tokenStore = {
  get: () => SecureStore.getItemAsync('ys_token'),
  set: (value: string | null) => (value ? SecureStore.setItemAsync('ys_token', value) : SecureStore.deleteItemAsync('ys_token')),
};

/** Small settings of this phone. Read at once, so the app never starts in the wrong colors. */
export const settingStore = {
  get: (key: string) => SecureStore.getItem(`ys_${key}`),
  set: (key: string, value: string) => SecureStore.setItem(`ys_${key}`, value),
};
