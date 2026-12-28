import { useState } from 'react';
import { ScrollView } from 'react-native';

import { AppText, Column, ErrorBanner, ToggleRow } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { api } from '@/lib/api';
import { useMe, useSession } from '@/lib/session';
import type { Me, NotificationGroup } from '@/lib/types';

const GROUPS: [group: NotificationGroup, label: string, description: string][] = [
  ['likes', 'Likes', 'On your posts and stories'],
  ['comments', 'Comments and replies', 'On your posts, stories and discussions'],
  ['follows', 'Followers', 'New followers and accepted requests'],
  ['tags', 'Tags', 'When someone tags you in a post'],
  ['invites', 'Invites', 'To challenges, discussions and meetings'],
  ['challenges', 'Challenge entries', 'When someone enters your challenge'],
  ['photos', 'New photos', 'When people you know change their photo'],
];

export default function NotificationSettingsScreen() {
  const t = useTheme();
  const me = useMe();
  const { setUser } = useSession();
  const [muted, setMuted] = useState(me.muted);
  const [error, setError] = useState<string | null>(null);

  const toggle = async (group: NotificationGroup, on: boolean) => {
    const before = muted;
    const next = on ? muted.filter((g) => g !== group) : [...muted, group];
    setMuted(next);
    setError(null);
    try {
      setUser((await api<{ user: Me }>('PATCH', '/users/me', { muted: next })).user);
    } catch (e) {
      setMuted(before);
      setError(e instanceof Error ? e.message : 'Could not save.');
    }
  };

  return (
    <ScrollView style={{ backgroundColor: t.background }}>
      <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
        <ErrorBanner message={error} />
        {GROUPS.map(([group, label, description]) => (
          <ToggleRow key={group} label={label} description={description} value={!muted.includes(group)} onChange={(on) => toggle(group, on)} />
        ))}
        <AppText variant="caption">Follow and Best Buddy requests, reminders, new logins and badges you win always arrive.</AppText>
      </Column>
    </ScrollView>
  );
}
