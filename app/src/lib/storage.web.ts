/** Session token storage — localStorage on web (SecureStore has no web implementation). */
export const tokenStore = {
  get: async () => {
    try {
      return localStorage.getItem('ys_token');
    } catch {
      return null;
    }
  },
  set: async (value: string | null) => {
    try {
      if (value) localStorage.setItem('ys_token', value);
      else localStorage.removeItem('ys_token');
    } catch {
      // Storage blocked (private mode) — the session just won't survive a reload.
    }
  },
};

export const settingStore = {
  get: (key: string) => (typeof localStorage === 'undefined' ? null : localStorage.getItem(`ys_${key}`)),
  set: (key: string, value: string) => localStorage.setItem(`ys_${key}`, value),
};
