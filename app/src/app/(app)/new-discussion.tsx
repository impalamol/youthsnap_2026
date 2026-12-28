import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { KeyboardScreen, StickyFooter } from '@/components/keyboard-screen';
import { TagPicker } from '@/components/tag-picker';
import { AppText, Button, Chip, Column, ErrorBanner, Field } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { post } from '@/lib/api';
import { ageGroupOf, type AgeGroup } from '@/lib/format';
import { useMe } from '@/lib/session';
import type { Discussion, PostTag } from '@/lib/types';

const AGE_GROUPS: AgeGroup[] = ['13-17', '18-25', '26+'];
/** Categories that can name what they are about. */
const DETAIL: Record<string, string> = {
  Community: 'Which community? e.g. Cricket fans',
  Gender: 'e.g. Women in engineering',
  Country: 'Which country? e.g. India',
  Region: 'Which region? e.g. Maharashtra',
};
const CATEGORIES = ['Open Discussion', 'Age Group', 'Community', 'Gender', 'Country', 'Region'];

export default function NewDiscussionScreen() {
  const t = useTheme();
  const me = useMe();
  const [kind, setKind] = useState<'general' | 'debate'>('debate');
  const [topic, setTopic] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Open Discussion');
  const [detail, setDetail] = useState('');
  const [ageGroup, setAgeGroup] = useState<AgeGroup>(ageGroupOf(me.dob));
  const [invited, setInvited] = useState<PostTag[]>([]);
  const [picking, setPicking] = useState(false);
  const [visibility, setVisibility] = useState<'public' | 'followers'>('public');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await post<{ discussion: Discussion }>('/discussions', {
        kind,
        topic,
        description,
        category,
        categoryDetail: DETAIL[category] ? detail.trim() : '',
        ageGroup: category === 'Age Group' ? ageGroup : 'all',
        visibility,
        invite: invited.map((x) => x.user.snapname),
      });
      router.replace({ pathname: '/discussion/[id]', params: { id: res.discussion.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create discussion.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardScreen>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
          <View style={styles.kinds}>
            {(['debate', 'general'] as const).map((k) => (
              <View
                key={k}
                style={[styles.kind, { borderColor: kind === k ? t.primary : t.border, backgroundColor: kind === k ? t.surface : t.background }]}>
                <Chip label={k === 'debate' ? '⚖️ Debate' : '💬 General'} selected={kind === k} onPress={() => setKind(k)} />
                <AppText variant="caption">
                  {k === 'debate' ? 'People pick a side — with or against your topic.' : 'An open forum conversation on your topic.'}
                </AppText>
              </View>
            ))}
          </View>

          <Field
            label="Topic"
            value={topic}
            onChangeText={setTopic}
            maxLength={150}
            placeholder={kind === 'debate' ? 'e.g. Online classes are better than offline' : 'e.g. Best street food in your city?'}
          />
          <Field label="Details (optional)" value={description} onChangeText={setDescription} multiline maxLength={2000} />

          <View style={{ gap: Spacing.two }}>
            <AppText variant="label">Category</AppText>
            <View style={styles.wrap}>
              {CATEGORIES.map((c) => (
                <Chip key={c} label={c} selected={category === c} onPress={() => setCategory(c)} />
              ))}
            </View>
            {category === 'Age Group' && (
              <>
                <View style={styles.wrap}>
                  {AGE_GROUPS.filter((g) => g !== '13-17' || me.isMinor).map((g) => (
                    <Chip key={g} label={g} selected={ageGroup === g} onPress={() => setAgeGroup(g)} />
                  ))}
                </View>
                <AppText variant="caption">Only people aged {ageGroup} will see it.</AppText>
              </>
            )}
            {DETAIL[category] && <Field label={category} value={detail} onChangeText={setDetail} maxLength={40} placeholder={DETAIL[category]} />}
          </View>

          <View style={{ gap: Spacing.two }}>
            <AppText variant="label">Who can join</AppText>
            <View style={styles.wrap}>
              <Chip label="🌍 Everyone" selected={visibility === 'public'} onPress={() => setVisibility('public')} />
              <Chip label="👥 My followers" selected={visibility === 'followers'} onPress={() => setVisibility('followers')} />
            </View>
          </View>

          <View style={{ gap: Spacing.two }}>
            <Button
              title={invited.length ? `Invited: ${invited.length}` : 'Invite people'}
              icon="user-plus"
              variant="secondary"
              onPress={() => setPicking(true)}
            />
            {invited.length > 0 && <AppText variant="caption">{invited.map((x) => `@${x.user.snapname}`).join(', ')}</AppText>}
          </View>
        </Column>
      </ScrollView>
      <StickyFooter>
        <ErrorBanner message={error} />
        <Button title="Publish" onPress={submit} loading={loading} disabled={topic.trim().length < 5} />
      </StickyFooter>
      {picking && (
        <TagPicker
          plain
          contacts
          title="Invite people"
          initial={invited}
          max={50}
          onCancel={() => setPicking(false)}
          onDone={(people) => {
            setPicking(false);
            setInvited(people);
          }}
        />
      )}
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  kinds: { flexDirection: 'row', gap: Spacing.two },
  kind: { flex: 1, padding: Spacing.three, borderRadius: Radius.lg, borderWidth: 1.5, gap: Spacing.two },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
