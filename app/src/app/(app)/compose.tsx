import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText, Button, Chip, Column, ErrorBanner, Field, ToggleRow } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { post, uploadMedia } from '@/lib/api';
import type { PostControls } from '@/lib/types';

type Kind = 'text' | 'photo' | 'link' | 'dare';

const KINDS: { kind: Kind; label: string }[] = [
  { kind: 'text', label: '✍️ Text' },
  { kind: 'photo', label: '📷 Photo' },
  { kind: 'link', label: '🔗 Link' },
  { kind: 'dare', label: '🔥 Dare' },
];

const DEFAULT_CONTROLS: PostControls = {
  views: true,
  dislike: false,
  comments: true,
  publicComments: true,
  privateComments: true,
  share: true,
  download: true,
};

export default function ComposeScreen() {
  const t = useTheme();
  const [kind, setKind] = useState<Kind>('text');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [image, setImage] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [controls, setControls] = useState(DEFAULT_CONTROLS);
  const [showControls, setShowControls] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const setControl = (key: keyof PostControls) => (value: boolean) => setControls((c) => ({ ...c, [key]: value }));
  const hashtagCount = (`${title} ${body}`.match(/#[\p{L}\p{M}\p{N}_]+/gu) ?? []).length;
  const bodyLimit = kind === 'dare' ? 300 : 2000;

  const pickImage = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85, allowsEditing: true });
    if (!res.canceled) setImage(res.assets[0]);
  };

  const submit = async () => {
    setError(null);
    setLoading(true);
    try {
      const mediaUrl = kind === 'photo' && image ? (await uploadMedia(image)).url : undefined;
      await post('/posts', {
        kind,
        body,
        title: title || undefined,
        mediaUrl,
        linkUrl: kind === 'link' ? linkUrl.trim() : undefined,
        controls,
      });
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not post.');
    } finally {
      setLoading(false);
    }
  };

  const canPost =
    (kind === 'text' && body.trim()) ||
    (kind === 'photo' && image) ||
    (kind === 'link' && linkUrl.trim()) ||
    (kind === 'dare' && body.trim() && body.length <= 300);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
          <View style={styles.kinds}>
            {KINDS.map((k) => (
              <Chip key={k.kind} label={k.label} selected={kind === k.kind} onPress={() => setKind(k.kind)} />
            ))}
          </View>

          {kind === 'dare' && (
            <AppText variant="small" color="textSecondary">
              Speak your mind with courage 💪 Tag someone with @snapname to dare them.
            </AppText>
          )}

          {kind !== 'text' && kind !== 'dare' && (
            <Field label="Title (SnapTitle)" value={title} onChangeText={setTitle} maxLength={200} placeholder="Give it a title" />
          )}

          {kind === 'photo' && (
            <Pressable
              onPress={pickImage}
              style={[styles.picker, { borderColor: t.border, backgroundColor: t.surface }]}
              accessibilityRole="button"
              accessibilityLabel={image ? 'Change photo' : 'Choose a photo'}>
              {image ? (
                <Image source={{ uri: image.uri }} style={styles.preview} contentFit="cover" />
              ) : (
                <View style={{ alignItems: 'center', gap: Spacing.two }}>
                  <Ionicons name="image-outline" size={40} color={t.textSecondary} />
                  <AppText color="textSecondary">Tap to choose a photo</AppText>
                </View>
              )}
            </Pressable>
          )}

          {kind === 'link' && (
            <Field label="Link" value={linkUrl} onChangeText={setLinkUrl} autoCapitalize="none" keyboardType="url" placeholder="https://" />
          )}

          <Field
            label={kind === 'dare' ? 'Your dare' : kind === 'text' ? "What's happening?" : 'Caption'}
            value={body}
            onChangeText={setBody}
            multiline
            maxLength={bodyLimit}
            placeholder={kind === 'dare' ? 'I dare @friend to…' : 'Share a moment… use #hashtags in any language'}
            hint={`${body.length}/${bodyLimit}${hashtagCount ? ` · ${hashtagCount}/30 hashtags` : ''}`}
            error={hashtagCount > 30 ? 'Use at most 30 hashtags.' : null}
          />

          <Pressable onPress={() => setShowControls((s) => !s)} style={styles.controlsHeader} accessibilityRole="button">
            <Ionicons name="options-outline" size={20} color={t.text} />
            <AppText variant="label" style={{ flex: 1 }}>
              Post controls
            </AppText>
            <Ionicons name={showControls ? 'chevron-up' : 'chevron-down'} size={18} color={t.textSecondary} />
          </Pressable>
          {showControls && (
            <View style={[styles.controls, { backgroundColor: t.surface }]}>
              <ToggleRow label="Show view count" value={controls.views} onChange={setControl('views')} />
              <ToggleRow label="Allow dislikes" value={controls.dislike} onChange={setControl('dislike')} />
              <ToggleRow label="Allow comments" value={controls.comments} onChange={setControl('comments')} />
              {controls.comments && (
                <>
                  <ToggleRow label="Public comments" description="Everyone can see these" value={controls.publicComments} onChange={setControl('publicComments')} />
                  <ToggleRow label="Private comments" description="Only you and the commenter can see these" value={controls.privateComments} onChange={setControl('privateComments')} />
                </>
              )}
              <ToggleRow label="Allow sharing" value={controls.share} onChange={setControl('share')} />
              <ToggleRow label="Allow downloads" value={controls.download} onChange={setControl('download')} />
            </View>
          )}

          <ErrorBanner message={error} />
          <Button title="Post" icon="send" onPress={submit} loading={loading} disabled={!canPost || hashtagCount > 30} />
        </Column>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  picker: { aspectRatio: 1, borderWidth: 1, borderStyle: 'dashed', borderRadius: Radius.lg, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  preview: { width: '100%', height: '100%' },
  controlsHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.two },
  controls: { borderRadius: Radius.md, paddingHorizontal: Spacing.three, paddingVertical: Spacing.one },
});
