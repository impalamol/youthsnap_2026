import { useState } from 'react';
import { View } from 'react-native';

import { Sheet } from '@/components/sheet';
import { Button, ErrorBanner, Field } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { useMe, useSession } from '@/lib/session';
import type { Me } from '@/lib/types';

/** Asks for a nickname once, after the first login. It can be skipped. */
export function NicknamePrompt() {
  const me = useMe();
  const { askSnapTimer, setUser } = useSession();
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const finish = async (chosen?: string) => {
    setBusy(true);
    setError(null);
    try {
      setUser((await api<{ user: Me }>('PATCH', '/users/me', { nicknameAsked: true, ...(chosen ? { nickname: chosen } : {}) })).user);
    } catch (e) {
      // Skipping must always work, even offline; it is then asked again next time.
      if (chosen) setError(e instanceof Error ? e.message : 'Could not save.');
      else setUser({ ...me, askNickname: false });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={me.askNickname && !askSnapTimer} onClose={() => finish()} title={`Namaste, ${me.firstName}! 👋`}>
      <View style={{ gap: Spacing.three, paddingBottom: Spacing.two }}>
        <Field
          label="What do your friends call you?"
          value={nickname}
          onChangeText={setNickname}
          maxLength={40}
          placeholder="Your nickname"
          hint="It’s shown on your profile and posts instead of your full name. You can change it later in Edit profile."
        />
        <ErrorBanner message={error} />
        <Button title="Save nickname" onPress={() => finish(nickname.trim())} loading={busy} disabled={!nickname.trim()} />
        <Button title="Skip" variant="ghost" onPress={() => finish()} disabled={busy} />
      </View>
    </Sheet>
  );
}
