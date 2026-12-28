import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, Avatar, Button, Chip, Column, EmptyState } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { get } from '@/lib/api';
import { displayName } from '@/lib/format';
import type { Author, PostTag, TagGroup } from '@/lib/types';

const MAX_TAGS = 20;

/** "Tag people" row for the post screens. Opens the picker. */
export function TagPeople({ tags, onChange }: { tags: PostTag[]; onChange: (tags: PostTag[]) => void }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable onPress={() => setOpen(true)} style={styles.trigger} accessibilityRole="button">
        <Ionicons name="pricetag-outline" size={20} color={t.text} />
        <AppText variant="label">Tag people</AppText>
        <AppText variant="small" color="textSecondary" numberOfLines={1} style={{ flex: 1, textAlign: 'right' }}>
          {tags.map((x) => `@${x.user.snapname}${x.isPrivate ? ' 🔒' : ''}`).join(', ')}
        </AppText>
        <Ionicons name="chevron-forward" size={18} color={t.textSecondary} />
      </Pressable>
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
            <Ionicons name="close" size={26} color={t.text} />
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
            found ? <EmptyState icon="people-outline" title="No one to show" message={query ? contacts ? 'Nobody with that name in your chats or following.' : 'Nobody with that name can be tagged by you.' : contacts ? 'People you follow and chat with show up here.' : 'People you follow and your followers show up here.'} /> : null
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
                <Ionicons name={has(u.snapname) ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={has(u.snapname) ? t.primary : t.textSecondary} />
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
