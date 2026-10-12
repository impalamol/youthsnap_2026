import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { PostList } from '@/components/post-list';
import { Sheet } from '@/components/sheet';
import { AppText, Avatar, Button, EmptyState, Loading } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { api, get } from '@/lib/api';
import { activity, compact, displayName } from '@/lib/format';
import type { Profile } from '@/lib/types';
import { usePosts } from '@/lib/use-posts';

export function ProfileView({ snapname, actions }: { snapname: string; actions?: ReactNode }) {
  const t = useTheme();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const feed = usePosts(profile ? `/users/${snapname}/posts` : null);

  useEffect(() => {
    get<{ user: Profile }>(`/users/${snapname}`)
      .then((r) => setProfile(r.user))
      .catch((e) => setError(e.message));
  }, [snapname]);

  if (error) return <EmptyState icon="person-outline" title="Profile unavailable" message={error} />;
  if (!profile) return <Loading />;

  const status = activity(profile.activityStatus);
  const toggleFollow = async () => {
    const res = await api<{ user: Profile }>(profile.isFollowing ? 'DELETE' : 'POST', `/users/${snapname}/follow`);
    setProfile(res.user);
  };

  return (
    <>
      <PostList
        feed={feed}
        header={
          <View style={[styles.header, { borderBottomColor: t.border }]}>
            <View style={styles.topRow}>
              <Avatar user={profile} size={84} />
              <View style={styles.stats}>
                <Stat value={profile.posts} label="Posts" />
                <Stat value={profile.followers} label="Followers" />
                <Stat value={profile.following} label="Following" />
              </View>
            </View>
            <View style={{ gap: 2 }}>
              <AppText variant="heading">{displayName(profile)}</AppText>
              {profile.nativeName && <AppText variant="label" color="textSecondary">{profile.nativeName}</AppText>}
              <AppText variant="small" color="textSecondary">
                @{profile.snapname}
              </AppText>
            </View>
            <View style={[styles.status, { backgroundColor: t.surface }]}>
              <AppText variant="small">
                {status.emoji} {status.label}
              </AppText>
            </View>
            {profile.bio && <AppText>{profile.bio}</AppText>}
            <View style={styles.actions}>
              {profile.isMe ? (
                actions
              ) : (
                <>
                  <Button
                    title={profile.isFollowing ? 'Following' : 'Follow'}
                    variant={profile.isFollowing ? 'secondary' : 'primary'}
                    onPress={toggleFollow}
                    style={{ flex: 1 }}
                  />
                  <Button title="•••" variant="secondary" onPress={() => setMenu(true)} />
                </>
              )}
            </View>
          </View>
        }
        empty={<EmptyState icon="images-outline" title="No posts yet" />}
      />
      <Sheet
        visible={menu}
        onClose={() => setMenu(false)}
        actions={[
          {
            label: `Report @${snapname}`,
            icon: 'flag-outline',
            destructive: true,
            onPress: () => api('POST', '/reports', { targetType: 'user', targetId: profile.id, reason: `Reported profile @${snapname}` }),
          },
          {
            label: `Block @${snapname}`,
            icon: 'ban-outline',
            destructive: true,
            onPress: async () => {
              await api('POST', `/users/${snapname}/block`);
              setError(`You blocked @${snapname}. They can't see your profile or posts.`);
            },
          },
        ]}
      />
    </>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <View style={{ alignItems: 'center', flex: 1 }}>
      <AppText variant="heading">{compact(value)}</AppText>
      <AppText variant="caption">{label}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { padding: Spacing.three, gap: Spacing.three, borderBottomWidth: StyleSheet.hairlineWidth },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.four },
  stats: { flex: 1, flexDirection: 'row' },
  status: { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  actions: { flexDirection: 'row', gap: Spacing.two },
});
