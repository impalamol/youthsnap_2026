import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { KeyboardScreen } from '@/components/keyboard-screen';
import { AppText, Button, Column, ErrorBanner, Field, ToggleRow, UploadProgress } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { post, uploadMedia } from '@/lib/api';
import { VIDEO_FILL, STORY_VIDEO_MAX_MS, formatSeconds, videoDurationMs } from '@/lib/video';

interface Picked {
  asset: ImagePicker.ImagePickerAsset;
  type: 'image' | 'video';
  durationMs: number | null;
}

export default function NewStoryScreen() {
  const t = useTheme();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [caption, setCaption] = useState('');
  const [allowLikes, setAllowLikes] = useState(true);
  const [allowComments, setAllowComments] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);

  const pick = async () => {
    setError(null);
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      quality: 0.85,
      videoMaxDuration: STORY_VIDEO_MAX_MS / 1000,
    });
    if (res.canceled) return;
    const asset = res.assets[0];
    const type = asset.type === 'video' || asset.mimeType?.startsWith('video/') ? 'video' : 'image';
    const durationMs = type === 'video' ? await videoDurationMs(asset) : null;
    if (type === 'video' && durationMs && durationMs > STORY_VIDEO_MAX_MS + 500) {
      setError(`That video is ${formatSeconds(durationMs)}. Story videos can be up to 45 seconds — trim it and try again.`);
      return;
    }
    setPicked({ asset, type, durationMs });
  };

  const share = async () => {
    if (!picked) return;
    setLoading(true);
    setError(null);
    try {
      const { url } = await uploadMedia(picked.asset, setProgress);
      await post('/stories', {
        mediaUrl: url,
        mediaType: picked.type,
        durationMs: picked.durationMs ?? undefined,
        caption,
        allowLikes,
        allowComments,
      });
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not share your story.');
    } finally {
      setLoading(false);
      setProgress(null);
    }
  };

  return (
    <KeyboardScreen>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
          <Pressable
            onPress={pick}
            style={[styles.picker, { borderColor: t.border, backgroundColor: t.surface }]}
            accessibilityRole="button"
            accessibilityLabel={picked ? 'Choose a different photo or video' : 'Choose a photo or video'}>
            {picked?.type === 'image' && <Image source={{ uri: picked.asset.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />}
            {picked?.type === 'video' && <Preview uri={picked.asset.uri} />}
            {!picked && (
              <View style={{ alignItems: 'center', gap: Spacing.two, padding: Spacing.four }}>
                <Ionicons name="images-outline" size={44} color={t.textSecondary} />
                <AppText variant="label">Choose a photo or video</AppText>
                <AppText variant="caption" style={{ textAlign: 'center' }}>
                  Photos show for 10 seconds · videos up to 45 seconds · disappears after 24 hours
                </AppText>
              </View>
            )}
            {picked && caption ? (
              <View style={styles.captionPreview} pointerEvents="none">
                <AppText style={styles.captionText}>{caption}</AppText>
              </View>
            ) : null}
          </Pressable>
          {picked && <Button title="Change" variant="ghost" small onPress={pick} />}

          <Field label="Caption (optional)" value={caption} onChangeText={setCaption} maxLength={200} placeholder="Say something…" />
          <View style={[styles.controls, { backgroundColor: t.surface }]}>
            <ToggleRow label="Allow likes" value={allowLikes} onChange={setAllowLikes} />
            <ToggleRow label="Allow replies" description="Replies come to you privately" value={allowComments} onChange={setAllowComments} />
          </View>
          <AppText variant="caption">Only you and your followers can see your story.</AppText>

          <ErrorBanner message={error} />
            <UploadProgress value={progress} />
          <Button title="Share to story" icon="add-circle-outline" onPress={share} loading={loading} disabled={!picked} />
        </Column>
      </ScrollView>
    </KeyboardScreen>
  );
}

function Preview({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  return <VideoView player={player} style={VIDEO_FILL} contentFit="cover" nativeControls={false} />;
}

const styles = StyleSheet.create({
  picker: {
    aspectRatio: 9 / 16,
    maxHeight: 520,
    alignSelf: 'center',
    width: '100%',
    maxWidth: 300,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  captionPreview: { position: 'absolute', bottom: Spacing.four, left: Spacing.two, right: Spacing.two, alignItems: 'center' },
  captionText: {
    color: '#fff',
    fontWeight: '700',
    textAlign: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    overflow: 'hidden',
  },
  controls: { borderRadius: Radius.md, paddingHorizontal: Spacing.three, paddingVertical: Spacing.one },
});
