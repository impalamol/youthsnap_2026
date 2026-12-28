import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { CoverPhoto } from '@/components/cover-photo';
import { HighlightsRow } from '@/components/highlights-row';
import { PostGrid } from '@/components/post-grid';
import { PostList } from '@/components/post-list';
import { Sheet } from '@/components/sheet';
import { AppText, Avatar, Button, Column, EmptyState, Loading } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { api, get, post } from '@/lib/api';
import { activity, compact, displayName } from '@/lib/format';
import type { Profile } from '@/lib/types';
import { usePosts } from '@/lib/use-posts';

type ProfileTab = 'grid' | 'reels' | 'all' | 'tagged';
const TAB_QUERY: Record<ProfileTab, string> = { grid: '?media=all', reels: '?media=video', all: '', tagged: '?media=tagged' };
const TABS: { key: ProfileTab; icon: ComponentProps<typeof Ionicons>['name']; label: string }[] = [
  { key: 'grid', icon: 'grid', label: 'Photos and videos' },
  { key: 'reels', icon: 'film', label: 'Reels' },
  { key: 'all', icon: 'list', label: 'All posts' },
  { key: 'tagged', icon: 'pricetag', label: 'Tagged posts' },
];

const BUDDY_ACTION: Record<Profile['buddy'], string> = {
  none: 'Add as B-Buddy',
  sent: 'Take back B-Buddy request',
  received: 'Accept B-Buddy request',
  buddies: 'Remove from B-Buddies',
};

export function ProfileView({ snapname, actions }: { snapname: string; actions?: ReactNode }) {
  const t = useTheme();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [tab, setTab] = useState<ProfileTab>('grid');
  const feed = usePosts(profile?.canSeePosts ? `/users/${snapname}/posts${TAB_QUERY[tab]}` : null);

  useEffect(() => {
    get<{ user: Profile }>(`/users/${snapname}`)
      .then((r) => setProfile(r.user))
      .catch((e) => setError(e.message));
  }, [snapname]);

  if (error) return <EmptyState icon="person-outline" title="Profile unavailable" message={error} />;
  if (!profile) return <Loading />;

  const status = activity(profile.activityStatus);
  const toggleFollow = async () => {
    const res = await api<{ user: Profile }>(profile.isFollowing || profile.followRequested ? 'DELETE' : 'POST', `/users/${snapname}/follow`);
    setProfile(res.user);
  };

  const changeBuddy = async (add: boolean) => {
    try {
      const { state } = await api<{ state: Profile['buddy'] }>(add ? 'POST' : 'DELETE', `/buddies/${snapname}`);
      setProfile((p) => p && { ...p, buddy: state });
    } catch (e) {
      Alert.alert('Couldn’t do that', e instanceof Error ? e.message : 'Please try again.');
    }
  };

  const openChat = async () => {
    const res = await post<{ conversation: { id: number } }>(`/messages/with/${snapname}`);
    router.push({ pathname: '/messages/[id]', params: { id: res.conversation.id } });
  };

  const people = (list: 'followers' | 'following') => router.push({ pathname: '/people/[snapname]', params: { snapname, list } });

  const header = (
    <View>
      <CoverPhoto urls={profile.coverUrls} />
      <View style={styles.header}>
        <View style={styles.topRow}>
          <Avatar user={profile} size={84} />
          <View style={styles.stats}>
            <Stat value={profile.posts} label="Posts" />
            <Stat value={profile.followers} label="Followers" onPress={profile.canSeePosts ? () => people('followers') : undefined} />
            <Stat value={profile.following} label="Following" onPress={profile.canSeePosts ? () => people('following') : undefined} />
          </View>
        </View>
        <View style={{ gap: 2 }}>
          <AppText variant="heading">{displayName(profile)}</AppText>
          {profile.nativeName && <AppText variant="label" color="textSecondary">{profile.nativeName}</AppText>}
          <AppText variant="small" color="textSecondary">
            @{profile.snapname}
            {profile.isPrivate && ' 🔒'}
            {profile.buddy === 'buddies' && ' · 💛 B-Buddy'}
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
                title={profile.isFollowing ? 'Following' : profile.followRequested ? 'Requested' : 'Follow'}
                variant={profile.isFollowing || profile.followRequested ? 'secondary' : 'primary'}
                onPress={toggleFollow}
                style={{ flex: 1 }}
              />
              {profile.canMessage && <Button title="Message" variant="secondary" icon="paper-plane-outline" onPress={openChat} style={{ flex: 1 }} />}
              <Button title="•••" variant="secondary" onPress={() => setMenu(true)} />
            </>
          )}
        </View>
      </View>
      {profile.canSeePosts && <HighlightsRow snapname={snapname} isMe={profile.isMe} />}
      {profile.canSeePosts && (
        <View style={[styles.tabs, { borderColor: t.border }]}>
          {TABS.map(({ key, icon, label }) => (
            <Pressable
              key={key}
              onPress={() => setTab(key)}
              style={[styles.tab, { borderBottomColor: tab === key ? t.text : 'transparent' }]}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: tab === key }}>
              <Ionicons name={tab === key ? icon : (`${icon}-outline` as typeof icon)} size={22} color={tab === key ? t.text : t.textSecondary} />
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );

  return (
    <>
      {!profile.canSeePosts ? (
        <ScrollView style={{ backgroundColor: t.background }}>
          <Column>
            {header}
            <EmptyState
              icon="lock-closed-outline"
              title="This account is private"
              message={
                profile.followRequested
                  ? `You’ll see @${snapname}’s photos and reels once they accept your request.`
                  : `Follow @${snapname} to see their photos and reels.`
              }
            />
          </Column>
        </ScrollView>
      ) : tab === 'all' || tab === 'tagged' ? (
        <PostList feed={feed} header={header} empty={<EmptyState icon={tab === 'all' ? 'chatbox-outline' : 'pricetag-outline'} title={tab === 'all' ? 'No posts yet' : 'No tagged posts yet'} />} />
      ) : (
        <PostGrid
          feed={feed}
          header={header}
          empty={<EmptyState icon={tab === 'reels' ? 'film-outline' : 'images-outline'} title={tab === 'reels' ? 'No reels yet' : 'No photos yet'} />}
        />
      )}
      <Sheet
        visible={menu}
        onClose={() => setMenu(false)}
        actions={[
          ...(profile.buddy !== 'none' || profile.canMessage
            ? [{ label: BUDDY_ACTION[profile.buddy], icon: 'heart-circle-outline' as const, onPress: () => changeBuddy(profile.buddy === 'none' || profile.buddy === 'received') }]
            : []),
          ...(profile.buddy === 'received' ? [{ label: 'Delete B-Buddy request', icon: 'close-circle-outline' as const, onPress: () => changeBuddy(false) }] : []),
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

function Stat({ value, label, onPress }: { value: number; label: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={{ alignItems: 'center', flex: 1 }} accessibilityRole={onPress ? 'button' : undefined}>
      <AppText variant="heading">{compact(value)}</AppText>
      <AppText variant="caption">{label}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { padding: Spacing.three, gap: Spacing.three },
  tabs: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, marginBottom: 2 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 12, borderBottomWidth: 2 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.four },
  stats: { flex: 1, flexDirection: 'row' },
  status: { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  actions: { flexDirection: 'row', gap: Spacing.two },
});
