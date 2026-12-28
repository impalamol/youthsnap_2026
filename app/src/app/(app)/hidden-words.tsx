import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { KeyboardScreen } from '@/components/keyboard-screen';
import { AppText, Button, Column, ErrorBanner, Field } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { api } from '@/lib/api';
import { useMe, useSession } from '@/lib/session';
import type { Me } from '@/lib/types';

export default function HiddenWordsScreen() {
  const t = useTheme();
  const { hiddenWords: words } = useMe();
  const { setUser } = useSession();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (hiddenWords: string[]) => {
    setBusy(true);
    setError(null);
    try {
      setUser((await api<{ user: Me }>('PATCH', '/users/me', { hiddenWords })).user);
      setText('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };
  const add = () => save([...words, ...text.split(',').map((w) => w.trim()).filter(Boolean)]);

  return (
    <KeyboardScreen>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
          <AppText color="textSecondary">
            Comments on your posts with any of these words are hidden from everyone else. The person who wrote one isn’t told.
          </AppText>
          <Field
            label="Words or phrases"
            value={text}
            onChangeText={setText}
            autoCapitalize="none"
            placeholder="Any language, separated by commas"
            hint="Only whole words match, so add other forms and spellings too."
            onSubmitEditing={() => text.trim() && add()}
          />
          <Button title="Add" onPress={add} loading={busy} disabled={!text.trim()} />
          <ErrorBanner message={error} />
          <View style={styles.words}>
            {words.map((word) => (
              <Pressable
                key={word}
                onPress={() => save(words.filter((w) => w !== word))}
                disabled={busy}
                style={[styles.word, { backgroundColor: t.surfaceStrong }]}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${word}`}>
                <AppText variant="small">{word}</AppText>
                <Ionicons name="close" size={16} color={t.textSecondary} />
              </Pressable>
            ))}
          </View>
        </Column>
      </ScrollView>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  words: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  word: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one, minHeight: 40, borderRadius: Radius.pill, paddingHorizontal: Spacing.three },
});
