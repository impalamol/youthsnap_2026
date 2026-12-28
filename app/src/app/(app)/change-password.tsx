import { useState } from 'react';
import { ScrollView } from 'react-native';

import { KeyboardScreen, StickyFooter } from '@/components/keyboard-screen';
import { AppText, Button, Column, ErrorBanner, Field } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { post } from '@/lib/api';
import { goBack } from '@/lib/nav';

export default function ChangePasswordScreen() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const differs = !!again && again !== next;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await post('/auth/change-password', { current, newPassword: next });
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change your password.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardScreen>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
          {done ? (
            <AppText>Your password is changed, and your other devices are logged out.</AppText>
          ) : (
            <>
              <Field label="Current password" value={current} onChangeText={setCurrent} secureTextEntry autoCapitalize="none" autoComplete="current-password" />
              <Field
                label="New password"
                value={next}
                onChangeText={setNext}
                secureTextEntry
                autoCapitalize="none"
                autoComplete="new-password"
                hint="At least 8 characters, with a letter and a number."
              />
              <Field
                label="New password again"
                value={again}
                onChangeText={setAgain}
                secureTextEntry
                autoCapitalize="none"
                autoComplete="new-password"
                error={differs ? 'This isn’t the same as above.' : null}
              />
            </>
          )}
        </Column>
      </ScrollView>
      <StickyFooter>
        <ErrorBanner message={error} />
        {done ? <Button title="Done" onPress={() => goBack()} /> : <Button title="Change password" onPress={save} loading={saving} disabled={!current || next.length < 8 || again !== next} />}
      </StickyFooter>
    </KeyboardScreen>
  );
}
