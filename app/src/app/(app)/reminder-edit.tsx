import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { DateTimeField } from '@/components/date-time-field';
import { KeyboardScreen, StickyFooter } from '@/components/keyboard-screen';
import { TagPicker } from '@/components/tag-picker';
import { AppText, Button, Chip, Column, ErrorBanner, Field, Loading } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { api, get } from '@/lib/api';
import { allowReminders, syncReminders } from '@/lib/reminders';
import type { Author, Reminder } from '@/lib/types';
import { goBack } from '@/lib/nav';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const BEFORE = [
  { label: 'At that time', ms: 0 },
  { label: '30 minutes before', ms: 30 * MINUTE },
  { label: '1 hour before', ms: 60 * MINUTE },
  { label: '1 day before', ms: DAY },
  { label: '1 week before', ms: 7 * DAY },
];
const CATEGORIES = ['Birthday', 'Anniversary', 'Other'] as const;

/** Tomorrow at 10 in the morning. */
const tomorrow = () => {
  const d = new Date(Date.now() + DAY);
  d.setHours(10, 0, 0, 0);
  return d;
};

/** Makes a SnapMeeting or SnapLifeEvent (?kind=), or changes one (?id=). */
export default function ReminderEditScreen() {
  const { kind, id } = useLocalSearchParams<{ kind: Reminder['kind']; id?: string }>();
  const isMeeting = kind !== 'life_event';
  const [ready, setReady] = useState(!id);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('Birthday');
  const [withWhom, setWithWhom] = useState('');
  const [location, setLocation] = useState('');
  const [message, setMessage] = useState('');
  const [eventAt, setEventAt] = useState(tomorrow);
  const [before, setBefore] = useState(isMeeting ? 60 * MINUTE : 0);
  const [people, setPeople] = useState<Author[]>([]);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!id) return;
    get<{ reminder: Reminder }>(`/reminders/${id}`)
      .then(({ reminder: r }) => {
        setTitle(r.title);
        if (r.category) setCategory(r.category);
        setWithWhom(r.withWhom);
        setLocation(r.location);
        setMessage(r.message);
        setEventAt(new Date(r.eventAt));
        setBefore(Math.max(0, r.eventAt - r.remindAt));
        setPeople(r.people);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setReady(true));
  }, [id]);

  if (!ready) return <Loading />;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await api(id ? 'PUT' : 'POST', `/reminders${id ? `/${id}` : ''}`, {
        kind: isMeeting ? 'meeting' : 'life_event',
        title,
        category: isMeeting ? '' : category,
        withWhom: isMeeting ? withWhom : '',
        location: isMeeting ? location : '',
        message,
        eventAt: eventAt.getTime(),
        remindAt: eventAt.getTime() - before,
        people: isMeeting ? people.map((u) => u.snapname) : [],
      });
      // Saved either way: without permission it still shows up under Notifications.
      await allowReminders().catch(() => false);
      syncReminders();
      goBack();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
      setSaving(false);
    }
  };

  // A reminder made with another gap keeps it as an extra choice.
  const choices = BEFORE.some((b) => b.ms === before) ? BEFORE : [...BEFORE, { label: `${Math.round(before / MINUTE)} minutes before`, ms: before }];

  return (
    <KeyboardScreen>
      <Stack.Screen options={{ title: isMeeting ? 'SnapMeeting' : 'SnapLifeEvent' }} />
      <ScrollView keyboardShouldPersistTaps="handled">
        <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
          {!isMeeting && (
            <View style={styles.wrap}>
              {CATEGORIES.map((c) => (
                <Chip key={c} label={c} selected={category === c} onPress={() => setCategory(c)} />
              ))}
            </View>
          )}
          <Field
            label={isMeeting ? 'Meeting subject' : 'What to remember'}
            value={title}
            onChangeText={setTitle}
            maxLength={100}
            placeholder={isMeeting ? 'e.g. Project work' : 'e.g. Aai’s birthday'}
          />
          {isMeeting && <Field label="Meeting with" value={withWhom} onChangeText={setWithWhom} maxLength={100} placeholder="e.g. Study group" />}
          {isMeeting && <Field label="Place" value={location} onChangeText={setLocation} maxLength={200} placeholder="e.g. College canteen" />}
          <DateTimeField label="Date and time" value={eventAt} onChange={setEventAt} />
          {!isMeeting && <AppText variant="caption">It comes back every year.</AppText>}
          <View style={{ gap: Spacing.two }}>
            <AppText variant="label">Remind me</AppText>
            <View style={styles.wrap}>
              {choices.map((b) => (
                <Chip key={b.ms} label={b.label} selected={before === b.ms} onPress={() => setBefore(b.ms)} />
              ))}
            </View>
          </View>
          <Field label="Message (optional)" value={message} onChangeText={setMessage} multiline maxLength={500} />
          {isMeeting && (
            <View style={{ gap: Spacing.two }}>
              <Button variant="secondary" icon="user-plus" title={people.length ? `People: ${people.length}` : 'Tag people'} onPress={() => setPicking(true)} />
              {people.length > 0 && <AppText variant="caption">{people.map((u) => `@${u.snapname}`).join(', ')} will be reminded too.</AppText>}
            </View>
          )}
        </Column>
      </ScrollView>
      <StickyFooter>
        <ErrorBanner message={error} />
        <Button title="Save" onPress={save} loading={saving} disabled={!title.trim() || (isMeeting && (!withWhom.trim() || !location.trim()))} />
      </StickyFooter>
      {picking && (
        <TagPicker
          plain
          contacts
          title="Tag people"
          initial={people.map((user) => ({ user, isPrivate: false }))}
          max={30}
          onCancel={() => setPicking(false)}
          onDone={(tags) => {
            setPicking(false);
            setPeople(tags.map((x) => x.user));
          }}
        />
      )}
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
