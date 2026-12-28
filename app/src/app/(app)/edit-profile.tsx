import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';

import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { KeyboardScreen, StickyFooter } from '@/components/keyboard-screen';
import { AppText, Avatar, Button, Chip, Column, Divider, ErrorBanner, Field, ToggleRow } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { api, mediaUri, uploadMedia } from '@/lib/api';
import { ACTIVITY_STATUSES, BIO_MAX } from '@/lib/format';
import { clips } from '@/lib/names';
import { useMe, useSession } from '@/lib/session';
import type { Me } from '@/lib/types';
import { goBack } from '@/lib/nav';

export default function EditProfileScreen() {
  const t = useTheme();
  const me = useMe();
  const { setUser } = useSession();
  const [nickname, setNickname] = useState(me.nickname ?? '');
  const [nativeName, setNativeName] = useState(me.nativeName ?? '');
  const [gender, setGender] = useState(me.gender);
  const [bio, setBio] = useState(me.bio ?? '');
  const [status, setStatus] = useState(me.activityStatus);
  const [avatarUrl, setAvatarUrl] = useState(me.avatarUrl);
  const [coverUrls, setCoverUrls] = useState(me.coverUrls);
  const [photoNotice, setPhotoNotice] = useState<'followers' | 'buddies' | 'nobody'>('followers');
  const newPhoto = (!!avatarUrl && avatarUrl !== me.avatarUrl) || coverUrls.some((url) => !me.coverUrls.includes(url));
  const [isPrivate, setIsPrivate] = useState(me.isPrivate);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickAvatar = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 });
    if (res.canceled) return;
    setUploading(true);
    try {
      setAvatarUrl((await uploadMedia(res.assets[0])).url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const addCover = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [4, 3], quality: 0.85 });
    if (res.canceled) return;
    setUploading(true);
    setError(null);
    try {
      const { url } = await uploadMedia(res.assets[0]);
      setCoverUrls((list) => [...list, url].slice(0, 4));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await api<{ user: Me }>('PATCH', '/users/me', { nickname, nativeName, gender, bio: bio === (me.bio ?? '') ? undefined : bio, activityStatus: status, avatarUrl, coverUrls, isPrivate, photoNotice: newPhoto ? photoNotice : 'nobody' });
      setUser(res.user);
      goBack();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardScreen>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
          <Pressable onPress={pickAvatar} style={{ alignItems: 'center', gap: Spacing.two }} accessibilityRole="button" accessibilityLabel="Change profile photo">
            <Avatar user={{ ...me, avatarUrl }} size={96} />
            <AppText color="primary" variant="label">
              {uploading ? 'Uploading…' : 'Change profile photo'}
            </AppText>
          </Pressable>
          <Divider />

          <View style={{ gap: Spacing.two }}>
            <AppText variant="label">Cover photos</AppText>
            <View style={styles.covers}>
              {coverUrls.map((url, i) => (
                <Pressable
                  key={url}
                  onPress={() => setCoverUrls((list) => list.filter((x) => x !== url))}
                  style={[styles.cover, { backgroundColor: t.surface }]}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove cover photo ${i + 1}`}>
                  <Image source={{ uri: mediaUri(url) }} style={StyleSheet.absoluteFill} contentFit="cover" />
                  <Icon name="x-circle-fill" size={20} color="#fff" style={styles.removeCover} />
                </Pressable>
              ))}
              {coverUrls.length < 4 && (
                <Pressable
                  onPress={addCover}
                  disabled={uploading}
                  style={[styles.cover, styles.addCover, { borderColor: t.border }]}
                  accessibilityRole="button"
                  accessibilityLabel="Add a cover photo">
                  <Icon name="plus" size={22} color={t.textSecondary} />
                </Pressable>
              )}
            </View>
            <AppText variant="caption">One photo fills the cover. With more, they show two at a time and change every 10 seconds.</AppText>
          </View>

          {newPhoto && (
            <View style={{ gap: Spacing.two }}>
              <AppText variant="label">Tell people about your new photo</AppText>
              <View style={styles.statuses}>
                <Chip label="Followers" selected={photoNotice === 'followers'} onPress={() => setPhotoNotice('followers')} />
                <Chip label="💛 Only Best Buddies" selected={photoNotice === 'buddies'} onPress={() => setPhotoNotice('buddies')} />
                <Chip label="Nobody" selected={photoNotice === 'nobody'} onPress={() => setPhotoNotice('nobody')} />
              </View>
            </View>
          )}

          <Divider />

          <Field label="Nickname" value={nickname} onChangeText={setNickname} maxLength={40} hint="Shown on your SnapWall instead of your full name." />
          <Divider />
          <Field
            label="Name in my language"
            value={nativeName}
            onChangeText={setNativeName}
            maxLength={60}
            placeholder="e.g. आरव देशमुख"
            hint="Write your name in Devanagari, Gujarati, Bengali, Tamil… It isn’t shown next to your name, but people can find you by it."
          />
          <Divider />
          <View style={{ gap: Spacing.two }}>
            <AppText variant="label">I am</AppText>
            <View style={styles.statuses}>
              {([['male', 'Male'], ['female', 'Female'], [null, 'Rather not say']] as const).map(([value, label]) => (
                <Chip key={label} label={label} selected={gender === value} onPress={() => setGender(value)} />
              ))}
            </View>
            <AppText variant="caption">Colours the hearts next to names: pink for female, blue for male, gray if you’d rather not say. {me.isMinor ? 'Only people who follow you see your colour.' : 'People who see your posts see your colour.'}</AppText>
          </View>
          <Divider />
          <Field label="Bio" value={bio} onChangeText={setBio} multiline maxLength={BIO_MAX} hint={`${bio.length}/${BIO_MAX}`} />
          <Divider />

          <View style={{ gap: Spacing.two }}>
            <AppText variant="label">Activity status</AppText>
            <View style={styles.statuses}>
              {Object.entries(ACTIVITY_STATUSES).map(([key, s]) => (
                <Chip key={key} label={`${s.emoji} ${s.label}`} selected={status === key} onPress={() => setStatus(key)} />
              ))}
            </View>
          </View>

          <Divider />
          <ToggleRow
            label="Private account"
            description={
              isPrivate
                ? `Only people you accept can see your posts, ${clips} and followers.`
                : me.isMinor
                  ? 'Anyone on YouthSnap can see your posts. We recommend keeping a teen account private.'
                  : 'Anyone on YouthSnap can see your posts.'
            }
            value={isPrivate}
            onChange={setIsPrivate}
          />
          {me.isPrivate && !isPrivate && <AppText variant="caption">Everyone waiting in your follow requests will be accepted.</AppText>}
        </Column>
      </ScrollView>
      <StickyFooter>
        <ErrorBanner message={error} />
        <Button title="Save" onPress={save} loading={saving} disabled={uploading} />
      </StickyFooter>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  covers: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  cover: { width: 96, height: 72, borderRadius: 10, overflow: 'hidden' },
  addCover: { borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  removeCover: { position: 'absolute', top: 4, right: 4 },
  statuses: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
