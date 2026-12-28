import { createContext, use, useCallback, useEffect, useMemo, useState, type PropsWithChildren } from 'react';

import { ApiError, api, setAuthToken, setUnauthorizedHandler } from './api';
import { keepDraft } from './draft';
import { forgetSearches } from './recent-searches';
import { tokenStore } from './storage';
import { clearReminders } from './reminders';
import type { Me } from './types';

/** SnapTimer: a self-imposed usage limit chosen at login (spec §SnapTimer). */
export interface SnapTimer {
  endsAt: number;
  logoutOnTimeout: boolean;
}

interface SessionValue {
  isLoading: boolean;
  /** Logged in, but YouthSnap couldn't be reached when the app started. */
  offline: boolean;
  retry: () => void;
  user: Me | null;
  signIn: (token: string, user: Me, opts?: { askSnapTimer?: boolean; remember?: boolean }) => Promise<void>;
  signOut: () => Promise<void>;
  setUser: (user: Me) => void;

  snapTimer: SnapTimer | null;
  /** True right after a login where the user ticked "SnapTimer". */
  askSnapTimer: boolean;
  startSnapTimer: (minutes: number, logoutOnTimeout: boolean) => void;
  extendSnapTimer: (minutes: number) => void;
  stopSnapTimer: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

export function useSession() {
  const value = use(SessionContext);
  if (!value) throw new Error('useSession must be used inside <SessionProvider>');
  return value;
}

/** The signed-in user. Only use inside the authenticated part of the app. */
export function useMe(): Me {
  const { user } = useSession();
  if (!user) throw new Error('useMe used while signed out');
  return user;
}

export function SessionProvider({ children }: PropsWithChildren) {
  const [isLoading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [user, setUser] = useState<Me | null>(null);
  const [snapTimer, setSnapTimer] = useState<SnapTimer | null>(null);
  const [askSnapTimer, setAskSnapTimer] = useState(false);

  const signOut = useCallback(async () => {
    api('POST', '/auth/logout').catch(() => {});
    setAuthToken(null);
    // Not for the next person on this phone.
    keepDraft(null);
    forgetSearches();
    await tokenStore.set(null).catch(() => {});
    clearReminders();
    setUser(null);
    setOffline(false);
    setSnapTimer(null);
    setAskSnapTimer(false);
  }, []);

  // Restore a saved session on launch.
  const restore = useCallback(async () => {
    // Some phones lose the key of their safe storage, after a restore for example. Then the person logs in again.
    const token = await tokenStore.get().catch(() => null);
    if (token) {
      setAuthToken(token);
      try {
        const { user } = await api<{ user: Me }>('GET', '/users/me');
        setUser(user);
        setOffline(false);
      } catch (e) {
        // A bad network or a server in trouble doesn't end the session. Only a refused login does (see signOut).
        if (!(e instanceof ApiError && e.status === 401)) setOffline(true);
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => void signOut());
    void (async () => restore())();
    return () => setUnauthorizedHandler(null);
  }, [signOut, restore]);

  const value = useMemo<SessionValue>(
    () => ({
      isLoading,
      offline,
      retry: () => void restore(),
      user,
      setUser,
      signOut,
      signIn: async (token, user, opts) => {
        setAuthToken(token);
        // "Remember me" off: keep the token in memory only, so closing the app signs out.
        await tokenStore.set(opts?.remember === false ? null : token).catch(() => {});
        setUser(user);
        setAskSnapTimer(!!opts?.askSnapTimer);
      },
      snapTimer,
      askSnapTimer,
      startSnapTimer: (minutes, logoutOnTimeout) => {
        setSnapTimer({ endsAt: Date.now() + minutes * 60_000, logoutOnTimeout });
        setAskSnapTimer(false);
      },
      extendSnapTimer: (minutes) =>
        setSnapTimer((t) => t && { ...t, endsAt: Math.max(t.endsAt, Date.now()) + minutes * 60_000 }),
      stopSnapTimer: () => {
        setSnapTimer(null);
        setAskSnapTimer(false);
      },
    }),
    [isLoading, offline, restore, user, signOut, snapTimer, askSnapTimer],
  );

  return <SessionContext value={value}>{children}</SessionContext>;
}
