import * as SecureStore from 'expo-secure-store';

/** Session token storage — the device keychain / keystore on iOS and Android. */
export const tokenStore = {
  get: () => SecureStore.getItemAsync('ys_token'),
  set: (value: string | null) => (value ? SecureStore.setItemAsync('ys_token', value) : SecureStore.deleteItemAsync('ys_token')),
};
