import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { KeyboardScreen, StickyFooter } from '@/components/keyboard-screen';
import { AppText, Avatar, Button, Checkbox, Chip, Column, ErrorBanner, Field, ToggleRow, UploadProgress } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { get, post, uploadMedia } from '@/lib/api';
import { displayName } from '@/lib/format';
import { useMe } from '@/lib/session';
import type { Author, Challenge } from '@/lib/types';
import { REEL_MAX_MS, formatSeconds, videoDurationMs } from '@/lib/video';

const TYPES = [
  { value: 'video', label: '🎬 Video' },
  { value: 'photo', label: '📷 Photo' },
  { value: 'any', label: 'Either' },
] as const;
const AGES = ['all', '13-17', '18-25', '26+'] as const;
const DAYS = [1, 3, 7, 14, 30];
const AUDIENCES = [
  { value: 'public', label: '🌍 Everyone' },
  { value: 'followers', label: '👥 My followers' },
  { value: 'selected', label: '🎯 Choose people' },
] as const;

export default function NewChallengeScreen() {
  const me = useMe();
  const [title, setTitle] = useState('');
  const [hashtags, setHashtags] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState<Challenge['type']>('video');
  const [ageGroup, setAgeGroup] = useState<(typeof AGES)[number]>('all');
  const [audience, setAudience] = useState<Challenge['audience']>('public');
  const [days, setDays] = useState(7);
  const [official, setOfficial] = useState(false);
  const [invite, setInvite] = useState<string[]>([]);
  const [followers, setFollowers] = useState<Author[] | null>(null);
  const [media, setMedia] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => {
    if (audience !== 'selected' || followers) return;
    get<{ users: Author[] }>(`/users/${me.snapname}/followers`)
      .then((r) => setFollowers(r.users))
      .catch(() => setError('Could not load your followers.'));
  }, [audience, followers, me.snapname]);

  const pick = async () => {
    setError(null);
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 0.85 });
    if (res.canceled) return;
    const asset = res.assets[0];
    const durationMs = asset.type === 'video' ? await videoDurationMs(asset) : null;
    if (durationMs && durationMs > REEL_MAX_MS + 500) {
      return setError(`That video is ${formatSeconds(durationMs)}. Intro videos can be up to 60 seconds.`);
    }
    setMedia(asset);
  };

  const submit = async () => {
    setError(null);
    setLoading(true);
    try {
      const uploaded = media ? await uploadMedia(media, setProgress) : null;
      const res = await post<{ challenge: Challenge }>('/challenges', {
        title,
        hashtags,
        description,
        type,
        ageGroup,
        audience: official ? 'public' : audience,
        invite: audience === 'selected' ? invite : [],
        days,
        official,
        mediaUrl: uploaded?.url,
        mediaType: uploaded ? (uploaded.type.startsWith('video/') ? 'video' : 'image') : undefined,
      });
      router.replace({ pathname: '/challenge/[id]', params: { id: res.challenge.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the challenge.');
    } finally {
      setLoading(false);
      setProgress(null);
    }
  };

  const ready = title.trim().length >= 3 && hashtags.trim() && (audience !== 'selected' || invite.length > 0);

  return (
    <KeyboardScreen>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
          <Field label="Challenge title" value={title} onChangeText={setTitle} maxLength={100} placeholder="e.g. One-minute garba" />
          <Field
            label="Hashtags"
            value={hashtags}
            onChangeText={setHashtags}
            maxLength={200}
            autoCapitalize="none"
            placeholder="#GarbaChallenge #नवरात्री"
            hint="1 to 5, added to every entry"
          />
          <Field label="What should people do? (optional)" value={description} onChangeText={setDescription} multiline maxLength={1000} />
          <Button
            title={media ? `${media.type === 'video' ? 'Video' : 'Photo'} added · change` : 'Add an intro video or photo (optional)'}
            variant="secondary"
            icon={media ? 'check-circle-fill' : 'video-camera'}
            onPress={pick}
          />

          <Group label="People enter with">
            {TYPES.map((o) => (
              <Chip key={o.value} label={o.label} selected={type === o.value} onPress={() => setType(o.value)} />
            ))}
          </Group>
          <Group label="Runs for">
            {DAYS.map((d) => (
              <Chip key={d} label={d === 1 ? '1 day' : `${d} days`} selected={days === d} onPress={() => setDays(d)} />
            ))}
          </Group>
          {me.isAdmin && <ToggleRow label="Official YouthSnap challenge" value={official} onChange={setOfficial} />}
          {!official && (
            <Group label="Who can join">
              {AUDIENCES.map((o) => (
                <Chip key={o.value} label={o.label} selected={audience === o.value} onPress={() => setAudience(o.value)} />
              ))}
            </Group>
          )}
          {(official || audience !== 'selected') && (
            <Group label="Age group">
              {AGES.filter((a) => a !== '13-17' || me.isMinor).map((a) => (
                <Chip key={a} label={a === 'all' ? 'All' : a} selected={ageGroup === a} onPress={() => setAgeGroup(a)} />
              ))}
            </Group>
          )}
          {!official && audience === 'selected' && (
            <View style={{ gap: Spacing.three }}>
              <AppText variant="label">Challenge your followers{invite.length ? ` (${invite.length})` : ''}</AppText>
              {followers?.length === 0 && <AppText color="textSecondary">You don’t have followers to challenge yet.</AppText>}
              {followers?.map((f) => {
                const selected = invite.includes(f.snapname);
                const toggle = () => setInvite((list) => (selected ? list.filter((s) => s !== f.snapname) : [...list, f.snapname]));
                return (
                  <Pressable key={f.snapname} onPress={toggle} style={styles.person}>
                    <Avatar user={f} size={36} />
                    <View style={{ flex: 1 }}>
                      <Checkbox label={`${displayName(f)}  @${f.snapname}`} value={selected} onChange={toggle} />
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        </Column>
      </ScrollView>
      <StickyFooter>
        <ErrorBanner message={error} />
        <UploadProgress value={progress} />
        <Button title="Start the challenge" icon="trophy-fill" onPress={submit} loading={loading} disabled={!ready} />
      </StickyFooter>
    </KeyboardScreen>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: Spacing.two }}>
      <AppText variant="label">{label}</AppText>
      <View style={styles.wrap}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  person: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
});
