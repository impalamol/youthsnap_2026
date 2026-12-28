import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Sheet } from '@/components/sheet';
import { AppText, Chip, ErrorBanner } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { api } from '@/lib/api';
import { ACTIVITY_STATUSES, MOODS, activity } from '@/lib/format';
import { useMe, useSession } from '@/lib/session';
import { tick } from '@/lib/touch';
import type { Me } from '@/lib/types';

/** My activity and mood, beside "Edit profile". One tap opens the list, a second one changes it. */
export function MyStatus() {
  const me = useMe();
  const now = activity(me.activityStatus);
  const mood = me.mood ? MOODS[me.mood] : undefined;
  return (
    <>
      <Picker field="activityStatus" name="Activity status" title="What are you doing?" options={ACTIVITY_STATUSES} selected={me.activityStatus} text={`${now.emoji} ${now.label}`} />
      <Picker field="mood" name="Mood" title="How do you feel?" options={MOODS} selected={me.mood} text={mood ? `${mood.emoji} ${mood.label}` : '+ Mood'} note="Your mood is on your profile for 24 hours. Tap it again to take it away." clearable />
    </>
  );
}

function Picker({
  field,
  name,
  title,
  options,
  selected,
  text,
  note,
  clearable,
}: {
  field: 'activityStatus' | 'mood';
  name: string;
  title: string;
  options: Record<string, { label: string; emoji: string }>;
  selected: string | null;
  text: string;
  note?: string;
  /** Tapping the chosen one takes it away. */
  clearable?: boolean;
}) {
  const t = useTheme();
  const { setUser } = useSession();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choose = async (key: string) => {
    tick();
    setError(null);
    try {
      setUser((await api<{ user: Me }>('PATCH', '/users/me', { [field]: clearable && key === selected ? null : key })).user);
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    }
  };

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        hitSlop={{ top: 8, bottom: 8 }}
        accessibilityRole="button"
        accessibilityLabel={`${name}: ${text}. Change it`}
        style={({ pressed }) => [styles.pill, { backgroundColor: t.surfaceStrong, opacity: pressed ? 0.7 : 1 }]}>
        <AppText variant="small" numberOfLines={1} style={{ flexShrink: 1 }}>{text}</AppText>
        <Icon name="caret-down" size={12} weight="bold" color={t.textSecondary} />
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title={title}>
        <View style={styles.choices}>
          {Object.entries(options).map(([key, s]) => (
            <Chip key={key} label={`${s.emoji} ${s.label}`} selected={selected === key} onPress={() => choose(key)} />
          ))}
        </View>
        {note && <AppText variant="caption">{note}</AppText>}
        <ErrorBanner message={error} />
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  // As high as the small button beside it.
  pill: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 8, borderRadius: Radius.pill },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, paddingBottom: Spacing.two },
});
