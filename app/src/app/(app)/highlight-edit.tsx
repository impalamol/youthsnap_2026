import { Image } from 'expo-image';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { AppText, Button, Column, EmptyState, ErrorBanner, Field, Loading } from '@/components/ui';
import { MaxContentWidth, Spacing, useTheme } from '@/constants/theme';
import { api, get, mediaUri } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import type { Story } from '@/lib/types';
import { goBack } from '@/lib/nav';

const newestFirst = (stories: Story[]) => [...new Map(stories.map((s) => [s.id, s])).values()].sort((a, b) => b.id - a.id);

/** Makes a story highlight, or changes one (?id=). */
export default function HighlightEditScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [stories, setStories] = useState<Story[] | null>(null);
  const [chosen, setChosen] = useState<number[]>([]);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Oldest story loaded from the archive; null when there are no more, or while a page loads. */
  const cursor = useRef<number | null>(null);

  useEffect(() => {
    Promise.all([
      get<{ stories: Story[] }>('/stories/archive'),
      id ? get<{ title: string; stories: Story[] }>(`/stories/highlights/${id}`) : null,
    ])
      .then(([archive, current]) => {
        if (current) {
          setTitle(current.title);
          setChosen(current.stories.map((s) => s.id));
        }
        // Stories already in the highlight can be older than the first page.
        setStories(newestFirst([...archive.stories, ...(current?.stories ?? [])]));
        cursor.current = archive.stories.at(-1)?.id ?? null;
      })
      .catch((e: Error) => {
        setError(e.message);
        setStories([]);
      });
  }, [id]);

  if (!stories) return <Loading />;

  const loadMore = async () => {
    const before = cursor.current;
    if (before === null) return;
    cursor.current = null;
    try {
      const page = (await get<{ stories: Story[] }>(`/stories/archive?before=${before}`)).stories;
      cursor.current = page.at(-1)?.id ?? null;
      setStories((list) => newestFirst([...(list ?? []), ...page]));
    } catch {
      cursor.current = before; // scrolling again retries
    }
  };

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      goBack();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
      setBusy(false);
    }
  };
  const save = () => run(() => api(id ? 'PUT' : 'POST', `/stories/highlights${id ? `/${id}` : ''}`, { title: title.trim(), storyIds: chosen }));
  const remove = () => run(() => api('DELETE', `/stories/highlights/${id}`));
  const toggle = (storyId: number) => setChosen((list) => (list.includes(storyId) ? list.filter((x) => x !== storyId) : [...list, storyId]));

  return (
    <KeyboardScreen>
      <Stack.Screen options={{ title: id ? 'Edit highlight' : 'New highlight' }} />
      <FlatList
        data={stories}
        numColumns={3}
        keyExtractor={(s) => String(s.id)}
        keyboardShouldPersistTaps="handled"
        onEndReached={loadMore}
        onEndReachedThreshold={0.6}
        columnWrapperStyle={styles.gridRow}
        ListHeaderComponent={
          <Column style={{ padding: Spacing.three, gap: Spacing.two }}>
            <Field label="Name" value={title} onChangeText={setTitle} maxLength={30} placeholder="e.g. Goa trip" />
            <AppText variant="caption">Everyone who can see your profile will see these stories, for as long as you keep the highlight.</AppText>
          </Column>
        }
        ListEmptyComponent={error ? null : <EmptyState icon="clock" title="No stories yet" message="Post a story first. You can add it here even after its 24 hours are over." />}
        renderItem={({ item }) => {
          const selected = chosen.includes(item.id);
          return (
            <Pressable
              onPress={() => toggle(item.id)}
              style={[styles.tile, { backgroundColor: t.surfaceStrong }]}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={`Story from ${timeAgo(item.createdAt)}${item.caption ? `: ${item.caption}` : ''}`}>
              {item.mediaType === 'image' ? (
                <Image source={{ uri: mediaUri(item.mediaUrl) }} style={StyleSheet.absoluteFill} contentFit="cover" />
              ) : (
                <View style={styles.video}>
                  <Icon name="video-camera-fill" size={22} color={t.textSecondary} />
                  <AppText variant="caption" numberOfLines={2} style={{ textAlign: 'center' }}>
                    {item.caption || timeAgo(item.createdAt)}
                  </AppText>
                </View>
              )}
              <View style={[styles.check, { backgroundColor: selected ? t.primary : 'rgba(0,0,0,0.35)' }]}>
                {selected && <Icon name="check" size={16} color="#fff" />}
              </View>
            </Pressable>
          );
        }}
      />
      <Column style={{ padding: Spacing.three, gap: Spacing.two }}>
        <ErrorBanner message={error} />
        <Button title={chosen.length ? `Save (${chosen.length})` : 'Save'} onPress={save} loading={busy} disabled={!title.trim() || chosen.length === 0} />
        {id && <Button title="Delete highlight" variant="secondary" onPress={remove} disabled={busy} />}
      </Column>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  gridRow: { gap: 2, marginBottom: 2, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  tile: { flex: 1, maxWidth: '33.1%', aspectRatio: 9 / 14, overflow: 'hidden' },
  video: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.one, padding: Spacing.two },
  check: { position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
});
