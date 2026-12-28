import { createContext, use, useCallback, useEffect, useMemo, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';

import { get } from './api';
import { useSession } from './session';
import type { Gender } from './types';

type Hearts = Record<string, Gender | null>;

const HeartsContext = createContext<{ ready: boolean; hearts: Hearts; reload: () => void }>({ ready: false, hearts: {}, reload: () => {} });

/** Knows whom the signed-in user follows, so the hearts appear beside a name on every screen at once. */
export function HeartsProvider({ children }: PropsWithChildren) {
  const { user } = useSession();
  const myId = user?.id;
  const [loaded, setLoaded] = useState<{ id?: number; hearts: Hearts }>({ hearts: {} });

  const reload = useCallback(() => {
    if (!myId) return;
    get<{ hearts: Hearts }>('/users/me/hearts')
      .then((r) => setLoaded({ id: myId, hearts: r.hearts }))
      .catch(() => {});
  }, [myId]);

  useEffect(() => {
    reload();
    // Someone may have accepted a follow request in the meantime.
    const sub = AppState.addEventListener('change', (state) => state === 'active' && reload());
    return () => sub.remove();
  }, [reload]);

  // Never the previous person's hearts after switching accounts.
  const value = useMemo(() => ({ ready: loaded.id !== undefined && loaded.id === myId, hearts: loaded.id === myId ? loaded.hearts : {}, reload }), [loaded, myId, reload]);
  return <HeartsContext value={value}>{children}</HeartsContext>;
}

export const useHearts = () => use(HeartsContext);
