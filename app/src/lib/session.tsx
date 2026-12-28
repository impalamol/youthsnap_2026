import { createContext, use, useCallback, useEffect, useMemo, useState, type PropsWithChildren } from 'react';

import { api, setAuthToken, setUnauthorizedHandler } from './api';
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
  const [user, setUser] = useState<Me | null>(null);
  const [snapTimer, setSnapTimer] = useState<SnapTimer | null>(null);
  const [askSnapTimer, setAskSnapTimer] = useState(false);

  const signOut = useCallback(async () => {
    api('POST', '/auth/logout').catch(() => {});
    setAuthToken(null);
    await tokenStore.set(null);
    clearReminders();
    setUser(null);
    setSnapTimer(null);
    setAskSnapTimer(false);
  }, []);

  // Restore a saved session on launch.
  useEffect(() => {
    setUnauthorizedHandler(() => void signOut());
    (async () => {
      const token = await tokenStore.get();
      if (token) {
        setAuthToken(token);
        try {
          const { user } = await api<{ user: Me }>('GET', '/users/me');
          setUser(user);
        } catch {
          setAuthToken(null);
        }
      }
      setLoading(false);
    })();
    return () => setUnauthorizedHandler(null);
  }, [signOut]);

  const value = useMemo<SessionValue>(
    () => ({
      isLoading,
      user,
      setUser,
      signOut,
      signIn: async (token, user, opts) => {
        setAuthToken(token);
        // "Remember me" off: keep the token in memory only, so closing the app signs out.
        await tokenStore.set(opts?.remember === false ? null : token);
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
    [isLoading, user, signOut, snapTimer, askSnapTimer],
  );

  return <SessionContext value={value}>{children}</SessionContext>;
}
