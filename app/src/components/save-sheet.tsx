import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Sheet } from '@/components/sheet';
import { AppText, Button, Chip, ErrorBanner, Field } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { api, get } from '@/lib/api';
import type { Post } from '@/lib/types';

const DEFAULT = 'Save for later';

/** Shown after saving a post: keep it where it is, move it to a collection, or make a new one. */
export function SaveSheet({ post, onClose, onChange }: { post: Post; onClose: () => void; onChange: (post: Post) => void }) {
  const [names, setNames] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    get<{ categories: { category: string }[] }>('/posts/save-categories')
      .then((r) => setNames(r.categories.map((c) => c.category)))
      .catch(() => {});
  }, []);

  const run = async (work: () => Promise<{ post: Post }>) => {
    setBusy(true);
    setError(null);
    try {
      onChange((await work()).post);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
      setBusy(false);
    }
  };
  const move = (category: string) => run(() => api('PUT', `/posts/${post.id}/save`, { category }));

  return (
    <Sheet visible onClose={onClose} title="Saved">
      <View style={{ gap: Spacing.three }}>
        <AppText color="textSecondary">Choose a collection. Only you can see your collections.</AppText>
        <ScrollView style={{ maxHeight: 180 }}>
          <View style={styles.chips}>
            {[...new Set([DEFAULT, ...names])].map((x) => (
              <Chip key={x} label={x} selected={x === post.savedIn} onPress={() => !busy && move(x)} />
            ))}
          </View>
        </ScrollView>
        <Field label="New collection" value={name} onChangeText={setName} maxLength={40} placeholder="e.g. Recipes, Trek plans" />
        <ErrorBanner message={error} />
        <View style={{ flexDirection: 'row', gap: Spacing.two }}>
          <Button title="Remove from saved" variant="secondary" onPress={() => run(() => api('DELETE', `/posts/${post.id}/save`))} disabled={busy} style={{ flex: 1 }} />
          <Button title="Create and save" onPress={() => move(name.trim())} loading={busy} disabled={!name.trim()} style={{ flex: 1 }} />
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
