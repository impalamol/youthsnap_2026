import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { KeyboardScreen } from '@/components/keyboard-screen';
import { TagPicker } from '@/components/tag-picker';
import { AppText, Button, Column, EmptyState, ErrorBanner, Field, Loading } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { api, get } from '@/lib/api';
import type { Author, TagGroup } from '@/lib/types';

const MAX_MEMBERS = 50;

/** Saved groups of people to tag together. */
export default function TagGroupsScreen() {
  const t = useTheme();
  const [groups, setGroups] = useState<TagGroup[] | null>(null);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<TagGroup | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    get<{ groups: TagGroup[] }>('/tags/groups')
      .then((r) => setGroups(r.groups))
      .catch((e: Error) => {
        setGroups([]);
        setError(e.message);
      });
  }, []);

  if (!groups) return <Loading />;

  const run = async (work: () => Promise<void>) => {
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    }
  };
  const create = () =>
    run(async () => {
      const { group } = await api<{ group: TagGroup }>('POST', '/tags/groups', { name: name.trim(), members: [] });
      setGroups([...groups, group]);
      setName('');
      setEditing(group);
    });
  const save = (g: TagGroup, members: Author[]) =>
    run(async () => {
      const { group } = await api<{ group: TagGroup }>('PUT', `/tags/groups/${g.id}`, { name: g.name, members: members.map((u) => u.snapname) });
      setGroups((list) => list && list.map((x) => (x.id === group.id ? group : x)));
    });
  const remove = (g: TagGroup) =>
    run(async () => {
      await api('DELETE', `/tags/groups/${g.id}`);
      setGroups((list) => list && list.filter((x) => x.id !== g.id));
    });

  return (
    <KeyboardScreen>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
          <Field label="New group" value={name} onChangeText={setName} maxLength={30} placeholder="e.g. College friends" hint="Only you can see your groups." />
          <Button title="Create group" onPress={create} disabled={!name.trim()} />
          <ErrorBanner message={error} />
          {groups.length === 0 && <EmptyState icon="people-outline" title="No groups yet" message="Make one, then tag everyone in it with one tap." />}
          {groups.map((g) => (
            <View key={g.id} style={[styles.group, { backgroundColor: t.surface }]}>
              <AppText variant="label">{g.name}</AppText>
              <AppText variant="small" color="textSecondary">
                {g.members.length ? g.members.map((u) => `@${u.snapname}`).join(', ') : 'Nobody in this group yet'}
              </AppText>
              <View style={{ flexDirection: 'row', gap: Spacing.two }}>
                <Button small title="Change people" variant="secondary" onPress={() => setEditing(g)} />
                <Button small title="Delete" variant="ghost" onPress={() => remove(g)} />
              </View>
            </View>
          ))}
        </Column>
      </ScrollView>
      {editing && (
        <TagPicker
          plain
          title={editing.name}
          initial={editing.members.map((user) => ({ user, isPrivate: false }))}
          max={MAX_MEMBERS}
          onCancel={() => setEditing(null)}
          onDone={(tags) => {
            setEditing(null);
            save(editing, tags.map((x) => x.user));
          }}
        />
      )}
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  group: { borderRadius: Radius.md, padding: Spacing.three, gap: Spacing.two },
});
