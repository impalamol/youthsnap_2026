import { useEffect, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TextInput } from '@/components/text';
import { Icon } from '@/components/icon';
import { AppText, Avatar, Button, Chip, Column, EmptyState, ErrorBanner, Field } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { api, get } from '@/lib/api';
import { displayName } from '@/lib/format';
import type { Author, PostTag, TagGroup } from '@/lib/types';

const MAX_TAGS = 20;

/** "Tag people" row for the post screens. Opens the picker. */
export function TagPeople({ tags, onChange }: { tags: PostTag[]; onChange: (tags: PostTag[]) => void }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState<TagGroup[]>([]);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    get<{ groups: TagGroup[] }>('/tags/groups').then((r) => setGroups(r.groups)).catch(() => {});
  }, []);

  const inGroup = (g: TagGroup) => g.members.length > 0 && g.members.every((u) => tags.some((x) => x.user.snapname === u.snapname));
  const add = (users: Author[]) =>
    onChange([...tags, ...users.filter((u) => !tags.some((x) => x.user.snapname === u.snapname)).map((user) => ({ user, isPrivate: false }))].slice(0, MAX_TAGS));
  /** Tags everyone in the group, or takes them all out again. */
  const toggle = (g: TagGroup) => {
    if (inGroup(g)) onChange(tags.filter((x) => !g.members.some((u) => u.snapname === x.user.snapname)));
    else add(g.members);
  };
  const create = async (members: Author[]) => {
    setChoosing(false);
    if (!members.length) return;
    setError(null);
    try {
      const { group } = await api<{ group: TagGroup }>('POST', '/tags/groups', { name: name.trim(), members: members.map((u) => u.snapname) });
      setGroups((all) => [...all, group]);
      add(group.members);
      setNaming(false);
      setName('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not make the group.');
    }
  };

  return (
    <>
      <Pressable onPress={() => setOpen(true)} style={styles.trigger} accessibilityRole="button">
        <Icon name="tag" size={20} color={t.text} />
        <AppText variant="label">Tag people</AppText>
        <AppText variant="small" color="textSecondary" numberOfLines={1} style={{ flex: 1, textAlign: 'right' }}>
          {tags.map((x) => `@${x.user.snapname}${x.isPrivate ? ' 🔒' : ''}`).join(', ')}
        </AppText>
        <Icon name="caret-right" size={16} color={t.textSecondary} />
      </Pressable>
      <View style={styles.chips}>
        {groups.map((g) => (
          <Chip key={g.id} label={`👥 ${g.name} (${g.members.length})`} selected={inGroup(g)} onPress={() => toggle(g)} />
        ))}
        <Chip label={naming ? 'Cancel' : '＋ New tag group'} onPress={() => setNaming((x) => !x)} />
      </View>
      {naming && (
        <>
          <Field label="Name of the group" value={name} onChangeText={setName} maxLength={30} placeholder="e.g. College friends" hint="Only you can see your groups." />
          <Button small title="Choose people" onPress={() => setChoosing(true)} disabled={!name.trim()} />
        </>
      )}
      <ErrorBanner message={error} />
      {choosing && (
        <TagPicker
          plain
          title={name.trim()}
          initial={tags.map(({ user }) => ({ user, isPrivate: false }))}
          max={MAX_TAGS}
          onDone={(next) => create(next.map((x) => x.user))}
          onCancel={() => setChoosing(false)}
        />
      )}
      {open && (
        <TagPicker
          title="Tag people"
          initial={tags}
          max={MAX_TAGS}
          onDone={(next) => {
            setOpen(false);
            onChange(next);
          }}
          onCancel={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** Full-screen people picker. With `plain`, there are no private tags and no groups (used to fill a group). */
export function TagPicker({
  title,
  initial,
  max,
  plain,
  contacts,
  onDone,
  onCancel,
}: {
  title: string;
  initial: PostTag[];
  max: number;
  plain?: boolean;
  /** Offer people the viewer can message, instead of people they can tag. */
  contacts?: boolean;
  onDone: (tags: PostTag[]) => void;
  onCancel: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [tags, setTags] = useState(initial);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ users: Author[] } | null>(null);
  const [groups, setGroups] = useState<TagGroup[]>([]);
  const [isPrivate, setPrivate] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(
      () =>
        get<{ users: Author[] }>(contacts ? '/messages/contacts' : `/tags/people?q=${encodeURIComponent(query.trim())}`)
          .then((r) => !cancelled && setFound({ users: r.users }))
          .catch(() => !cancelled && setFound({ users: [] })),
      query ? 300 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, contacts]);

  useEffect(() => {
    if (!plain) get<{ groups: TagGroup[] }>('/tags/groups').then((r) => setGroups(r.groups)).catch(() => {});
  }, [plain]);

  // The contacts list comes whole, so it is searched here.
  const q = contacts ? query.trim().toLowerCase() : '';
  const shown = (found?.users ?? []).filter((u) => !q || [u.snapname, u.name, u.nickname, u.nativeName].some((x) => x?.toLowerCase().includes(q)));

  const has = (snapname: string) => tags.some((x) => x.user.snapname === snapname);
  const add = (users: Author[]) =>
    setTags((list) => [...list, ...users.filter((u) => !list.some((x) => x.user.snapname === u.snapname)).map((user) => ({ user, isPrivate }))].slice(0, max));
  const remove = (snapname: string) => setTags((list) => list.filter((x) => x.user.snapname !== snapname));

  return (
    <Modal visible animationType="slide" onRequestClose={onCancel}>
      <View style={{ flex: 1, backgroundColor: t.background, paddingTop: insets.top, paddingBottom: insets.bottom }}>
        <Column style={styles.top}>
          <Pressable onPress={onCancel} hitSlop={10} accessibilityLabel="Cancel">
            <Icon name="x" size={22} color={t.text} />
          </Pressable>
          <AppText variant="heading" style={{ flex: 1 }}>
            {title}
          </AppText>
          <Button small title="Done" onPress={() => onDone(tags)} />
        </Column>
        <Column style={{ paddingHorizontal: Spacing.three, gap: Spacing.two, paddingBottom: Spacing.two }}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search people"
            placeholderTextColor={t.textSecondary}
            style={[styles.input, { backgroundColor: t.surface, color: t.text }]}
            autoCapitalize="none"
            accessibilityLabel="Search people"
          />
          {!plain && (
            <>
              <View style={styles.chips}>
                <Chip label="🌍 Public tag" selected={!isPrivate} onPress={() => setPrivate(false)} />
                <Chip label="🔒 Private tag" selected={isPrivate} onPress={() => setPrivate(true)} />
              </View>
              <AppText variant="caption">
                {isPrivate ? 'Only you and the person you tag will see it.' : 'Everyone sees it, and the post shows on their profile under Tagged.'}
              </AppText>
            </>
          )}
          {groups.length > 0 && (
            <View style={styles.chips}>
              {groups.map((g) => (
                <Chip key={g.id} label={`👥 ${g.name} (${g.members.length})`} onPress={() => add(g.members)} />
              ))}
            </View>
          )}
          {tags.length > 0 && (
            <View style={styles.chips}>
              {tags.map((x) => (
                <Chip key={x.user.snapname} selected label={`${x.isPrivate ? '🔒 ' : ''}@${x.user.snapname}  ✕`} onPress={() => remove(x.user.snapname)} />
              ))}
            </View>
          )}
          {tags.length >= max && <AppText variant="caption">That’s the most you can add ({max}).</AppText>}
        </Column>
        <FlatList
          data={shown}
          keyExtractor={(u) => u.snapname}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            found ? <EmptyState icon="users" title="No one to show" message={query ? contacts ? 'Nobody with that name in your chats or following.' : 'Nobody with that name can be tagged by you.' : contacts ? 'People you follow and chat with show up here.' : 'People you follow and your followers show up here.'} /> : null
          }
          renderItem={({ item: u }) => (
            <Column>
              <Pressable
                onPress={() => (has(u.snapname) ? remove(u.snapname) : add([u]))}
                style={styles.row}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: has(u.snapname) }}
                accessibilityLabel={displayName(u)}>
                <Avatar user={u} size={42} />
                <View style={{ flex: 1 }}>
                  <AppText variant="label">{displayName(u)}</AppText>
                  <AppText variant="caption">@{u.snapname}</AppText>
                </View>
                <Icon name={has(u.snapname) ? 'check-circle-fill' : 'circle'} size={20} color={has(u.snapname) ? t.primary : t.textSecondary} />
              </Pressable>
            </Column>
          )}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  trigger: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 44 },
  top: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, padding: Spacing.three },
  input: { minHeight: 44, borderRadius: Radius.lg, paddingHorizontal: Spacing.three, fontSize: 15 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
});
