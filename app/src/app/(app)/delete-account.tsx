import { useState } from 'react';
import { ScrollView } from 'react-native';

import { KeyboardScreen, StickyFooter } from '@/components/keyboard-screen';
import { AppText, Button, Column, ErrorBanner, Field, ToggleRow } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { post } from '@/lib/api';
import { clips } from '@/lib/names';
import { useMe, useSession } from '@/lib/session';

export default function DeleteAccountScreen() {
  const me = useMe();
  const { signOut } = useSession();
  const [password, setPassword] = useState('');
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await post('/users/me/delete', { password });
      await signOut();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the account.');
      setBusy(false);
    }
  };

  return (
    <KeyboardScreen>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
          <AppText variant="heading">Delete @{me.snapname}?</AppText>
          <AppText>
            This removes your profile, posts, {clips}, stories, comments, discussions, challenges and chats right away. Your chats also disappear for the
            people you talked to.
          </AppText>
          <AppText>Nobody can bring it back, including us. If you only need a break, you can log out instead.</AppText>
          <Field label="Your password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="current-password" />
          <ToggleRow label="I understand this can’t be undone" value={sure} onChange={setSure} />
        </Column>
      </ScrollView>
      <StickyFooter>
        <ErrorBanner message={error} />
        <Button title="Delete my account" onPress={remove} loading={busy} disabled={!sure || !password} />
      </StickyFooter>
    </KeyboardScreen>
  );
}
