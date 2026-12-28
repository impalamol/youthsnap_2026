import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { CrownBadge } from '@/components/crown';
import { PersonName } from '@/components/person-name';
import { Icon } from '@/components/icon';
import { useCountUp } from '@/components/motion';
import { CoverPhoto } from '@/components/cover-photo';
import { HighlightsRow } from '@/components/highlights-row';
import { linesOf, RichText } from '@/components/post-card';
import { PostGrid } from '@/components/post-grid';
import { PostList } from '@/components/post-list';
import { ReportSheet } from '@/components/report-sheet';
import { Sheet } from '@/components/sheet';
import { AppText, Avatar, Button, Column, EmptyState, Loading } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { api, get, post } from '@/lib/api';
import { MOODS, activity, compact } from '@/lib/format';
import { useHearts } from '@/lib/hearts';
import { CLIPS, TITLES, clips } from '@/lib/names';
import type { Professional, Profile } from '@/lib/types';
import { onPostEvent, usePosts } from '@/lib/use-posts';

type ProfileTab = 'grid' | 'reels' | 'all' | 'reshared' | 'tagged';
const TAB_QUERY: Record<ProfileTab, string> = { grid: '?media=all', reels: '?media=video', all: '', reshared: '?media=reshared', tagged: '?media=tagged' };
const TABS: { key: ProfileTab; icon: 'grid-nine' | 'film-slate' | 'list-bullets' | 'repeat' | 'tag'; label: string }[] = [
  { key: 'grid', icon: 'grid-nine', label: 'Photos and videos' },
  { key: 'reels', icon: 'film-slate', label: CLIPS },
  { key: 'all', icon: 'list-bullets', label: 'All posts' },
  { key: 'reshared', icon: 'repeat', label: 'Reshared posts' },
  { key: 'tagged', icon: 'tag', label: 'Tagged posts' },
];

const EMPTY = {
  all: { icon: 'chat-circle', title: 'No posts yet' },
  reshared: { icon: 'repeat', title: 'Nothing reshared yet' },
  tagged: { icon: 'tag', title: 'No tagged posts yet' },
} as const;

const BUDDY_ACTION: Record<Profile['buddy'], string> = {
  none: 'Add as Best Buddy',
  sent: 'Take back Best Buddy request',
  received: 'Accept Best Buddy request',
  buddies: 'Remove from Best Buddies',
};

export function ProfileView({ snapname, actions }: { snapname: string; actions?: ReactNode }) {
  const t = useTheme();
  const { reload } = useHearts();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [menu, setMenu] = useState(false);
  const [tab, setTab] = useState<ProfileTab>('grid');
  const feed = usePosts(profile?.canSeePosts ? `/users/${snapname}/posts${TAB_QUERY[tab]}` : null);

  useEffect(() => {
    const load = () =>
      get<{ user: Profile }>(`/users/${snapname}`)
        .then((r) => setProfile(r.user))
        .catch((e) => setError(e.message));
    load();
    // The number of posts.
    return onPostEvent((e) => {
      if (e.type === 'new' || e.type === 'gone') load();
    });
  }, [snapname]);

  if (error) return <EmptyState icon="user" title="Profile unavailable" message={error} />;
  if (!profile) return <Loading />;

  const toggleFollow = async () => {
    const res = await api<{ user: Profile }>(profile.isFollowing || profile.followRequested ? 'DELETE' : 'POST', `/users/${snapname}/follow`);
    setProfile(res.user);
    reload();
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

  const status = activity(profile.activityStatus);
  const about = [
    !profile.isMe && `${status.emoji} ${status.label}`,
    !profile.isMe && profile.mood && MOODS[profile.mood] && `${MOODS[profile.mood].emoji} ${MOODS[profile.mood].label}`,
    profile.professional?.category,
    profile.isStar && 'SnapStar',
    profile.buddy === 'buddies' && '💛 Best Buddy',
  ]
    .filter(Boolean)
    .join(' · ');

  const header = (
    <View>
      <CoverPhoto urls={profile.coverUrls} />
      <View style={styles.header}>
        <View style={styles.topRow}>
          <Avatar user={profile} size={72} />
          <View style={{ flex: 1, gap: 2 }}>
            <View style={styles.name}>
              <View style={{ flexShrink: 1 }}>
                <PersonName user={profile} variant="heading" gap={t.background} />
              </View>
              {profile.isPrivate && <Icon name="lock-fill" size={16} color={t.textSecondary} accessibilityLabel="Private account" />}
            </View>
            {/* The Snapname is in the bar at the top of the screen. */}
            {about ? <AppText variant="caption" numberOfLines={1}>{about}</AppText> : null}
            <View style={styles.stats}>
              <Stat value={profile.posts} label="Posts" />
              <Stat value={profile.followers} label="Followers" onPress={profile.canSeePosts ? () => people('followers') : undefined} />
              <Stat value={profile.following} label="Following" onPress={profile.canSeePosts ? () => people('following') : undefined} />
            </View>
          </View>
        </View>
        {profile.crowns.length > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {profile.crowns.map((c) => (
              <CrownBadge key={`${c.kind}${c.year}${c.category}`} label={`${TITLES[c.kind][c.category]} ${c.year}`} />
            ))}
          </View>
        )}
        <Bio text={profile.bio} isMe={profile.isMe} />
        {profile.professional && <Contacts of={profile.professional} />}
        <View style={styles.actions}>
          {profile.isMe ? (
            actions
          ) : (
            <>
              <Button
                small
                title={profile.isFollowing ? 'Following' : profile.followRequested ? 'Requested' : 'Follow'}
                variant={profile.isFollowing || profile.followRequested ? 'secondary' : 'primary'}
                onPress={toggleFollow}
                style={{ flex: 1 }}
              />
              {profile.canMessage && <Button small title="Message" variant="secondary" icon="paper-plane-tilt" onPress={openChat} style={{ flex: 1 }} />}
              <Button small title="•••" variant="secondary" onPress={() => setMenu(true)} />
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
              <Icon name={tab === key && icon !== 'list-bullets' && icon !== 'repeat' ? `${icon}-fill` : icon} size={20} color={tab === key ? t.text : t.textSecondary} />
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
              icon="lock"
              title="This account is private"
              message={
                profile.followRequested
                  ? `You’ll see @${snapname}’s photos and ${clips} once they accept your request.`
                  : `Follow @${snapname} to see their photos and ${clips}.`
              }
            />
          </Column>
        </ScrollView>
      ) : tab === 'all' || tab === 'reshared' || tab === 'tagged' ? (
        <PostList feed={feed} header={header} empty={<EmptyState {...EMPTY[tab]} />} />
      ) : (
        <PostGrid
          feed={feed}
          header={header}
          manage={profile.isMe}
          empty={<EmptyState icon={tab === 'reels' ? 'film-slate' : 'images'} title={tab === 'reels' ? `No ${clips} yet` : 'No photos yet'} />}
        />
      )}
      <Sheet
        visible={menu}
        onClose={() => setMenu(false)}
        actions={[
          ...(profile.buddy !== 'none' || profile.canMessage
            ? [{ label: BUDDY_ACTION[profile.buddy], icon: 'hand-heart' as const, onPress: () => changeBuddy(profile.buddy === 'none' || profile.buddy === 'received') }]
            : []),
          ...(profile.buddy === 'received' ? [{ label: 'Delete Best Buddy request', icon: 'x-circle' as const, onPress: () => changeBuddy(false) }] : []),
          {
            label: profile.isMuted ? `Unmute @${snapname}` : `Mute @${snapname}`,
            icon: profile.isMuted ? 'speaker-high' : 'speaker-slash',
            onPress: async () => {
              try {
                setProfile((await api<{ user: Profile }>(profile.isMuted ? 'DELETE' : 'PUT', `/users/${snapname}/mute`)).user);
                if (!profile.isMuted) Alert.alert(`@${snapname} is muted`, 'Their posts stay out of your SnapLine. They aren’t told.');
              } catch (e) {
                Alert.alert('Something went wrong', e instanceof Error ? e.message : 'Please try again.');
              }
            },
          },
          {
            label: `Report @${snapname}`,
            icon: 'flag',
            destructive: true,
            onPress: () => setReporting(true),
          },
          {
            label: `Block @${snapname}`,
            icon: 'prohibit',
            destructive: true,
            onPress: async () => {
              await api('POST', `/users/${snapname}/block`);
              setError(`You blocked @${snapname}. They can't see your profile or posts.`);
            },
          },
        ]}
      />
      <ReportSheet visible={reporting} onClose={() => setReporting(false)} type="user" id={profile.id} />
    </>
  );
}

/** Email, call and website buttons of a professional account. */
function Contacts({ of }: { of: Professional }) {
  const open = (url: string) => Linking.openURL(url).catch(() => Alert.alert('No app on this phone can open that.'));
  const buttons = [
    of.email && { title: 'Email', url: `mailto:${of.email}` },
    of.phone && { title: 'Call', url: `tel:${of.phone.replace(/[^+0-9]/g, '')}` },
    of.website && { title: 'Website', url: of.website },
  ].filter((x) => !!x);
  if (!buttons.length) return null;
  return (
    <View style={styles.actions}>
      {buttons.map((x) => (
        <Button key={x.title} small title={x.title} variant="secondary" onPress={() => open(x.url)} style={{ flex: 1 }} />
      ))}
    </View>
  );
}

const BIO_LINES = 4;

function Bio({ text, isMe }: { text: string | null; isMe: boolean }) {
  const [open, setOpen] = useState(false);
  if (!text) {
    if (!isMe) return null;
    return (
      <Pressable onPress={() => router.push('/edit-profile')} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'flex-start' }}>
        <AppText variant="small" color="primary">+ Add a bio</AppText>
      </Pressable>
    );
  }
  const long = linesOf(text) > BIO_LINES;
  return (
    <View>
      <RichText text={text} numberOfLines={long && !open ? BIO_LINES : undefined} style={{ fontSize: 13, lineHeight: 19 }} />
      {long && (
        <Pressable onPress={() => setOpen((o) => !o)} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'flex-start' }}>
          <AppText variant="small" color="textSecondary">{open ? 'less' : 'more'}</AppText>
        </Pressable>
      )}
    </View>
  );
}

function Stat({ value, label, onPress }: { value: number; label: string; onPress?: () => void }) {
  const shown = useCountUp(value);
  return (
    <Pressable onPress={onPress} disabled={!onPress} hitSlop={{ top: 6, bottom: 12, left: 4, right: 4 }} style={styles.stat} accessibilityRole={onPress ? 'button' : undefined}>
      <AppText variant="label" accessibilityLabel={compact(value)}>{compact(shown)}</AppText>
      <AppText variant="caption">{label}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: Spacing.three, paddingVertical: 12, gap: 10 },
  tabs: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, marginBottom: 2 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 9, borderBottomWidth: 2 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  name: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, marginTop: 4 },
  stat: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  actions: { flexDirection: 'row', gap: Spacing.two },
});
