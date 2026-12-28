import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';

import { useVideoPlayer, VideoView } from 'expo-video';
import { useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { KeyboardScreen, StickyFooter } from '@/components/keyboard-screen';
import { OverlayTools } from '@/components/overlay-tools';
import { StoryCanvas } from '@/components/story-canvas';
import { AppText, Button, Column, ErrorBanner, Field, ToggleRow, UploadProgress } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { recordVideo, takePhoto } from '@/lib/camera';
import type { StoryOverlay } from '@/lib/types';
import { VIDEO_FILL, STORY_VIDEO_MAX_MS, formatSeconds, videoDurationMs } from '@/lib/video';
import { makeOnce } from '@/lib/once';
import { goBack } from '@/lib/nav';

interface Picked {
  asset: ImagePicker.ImagePickerAsset;
  type: 'image' | 'video';
  durationMs: number | null;
}

export default function NewStoryScreen() {
  const t = useTheme();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [caption, setCaption] = useState('');
  const [overlays, setOverlays] = useState<StoryOverlay[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [allowLikes, setAllowLikes] = useState(true);
  const [allowComments, setAllowComments] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [once] = useState(makeOnce);
  const [progress, setProgress] = useState<number | null>(null);

  const pick = async () => {
    setError(null);
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      quality: 0.85,
      videoMaxDuration: STORY_VIDEO_MAX_MS / 1000,
    });
    if (!res.canceled) await accept(res.assets[0]);
  };

  const shoot = async (mode: 'photo' | 'video') => {
    setError(null);
    try {
      const asset = await (mode === 'photo' ? takePhoto() : recordVideo(STORY_VIDEO_MAX_MS));
      if (asset) await accept(asset);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open the camera.');
    }
  };

  const accept = async (asset: ImagePicker.ImagePickerAsset) => {
    const type = asset.type === 'video' || asset.mimeType?.startsWith('video/') ? 'video' : 'image';
    const durationMs = type === 'video' ? await videoDurationMs(asset) : null;
    if (type === 'video' && !durationMs) return setError("Couldn't read that video's length. Try another file.");
    if (type === 'video' && durationMs && durationMs > STORY_VIDEO_MAX_MS + 500) {
      setError(`That video is ${formatSeconds(durationMs)}. Story videos can be up to 45 seconds — trim it and try again.`);
      return;
    }
    setPicked({ asset, type, durationMs });
  };

  const share = async () => {
    if (!picked) return;
    Keyboard.dismiss();
    setLoading(true);
    setError(null);
    try {
      const url = await once.upload(picked.asset, setProgress);
      await once.send('/stories', {
        mediaUrl: url,
        mediaType: picked.type,
        durationMs: picked.durationMs ?? undefined,
        caption,
        overlays: overlays.filter((o) => o.text.trim()),
        allowLikes,
        allowComments,
      });
      goBack();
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
        {/* What is on its way can't be changed any more. */}
        <Column style={{ padding: Spacing.three, gap: Spacing.three, pointerEvents: loading ? 'none' : 'auto', opacity: loading ? 0.6 : 1 }}>
          {picked ? (
            <>
              <View style={[styles.frame, styles.preview]}>
                <StoryCanvas
                  overlays={overlays}
                  selected={selected}
                  onSelect={setSelected}
                  onMove={(index, x, y) => setOverlays((list) => list.map((o, i) => (i === index ? { ...o, x, y } : o)))}>
                  <Pressable style={StyleSheet.absoluteFill} onPress={() => setSelected(null)} accessible={false}>
                    {picked.type === 'image' ? (
                      <Image source={{ uri: picked.asset.uri }} style={StyleSheet.absoluteFill} contentFit="contain" />
                    ) : (
                      <Preview uri={picked.asset.uri} />
                    )}
                  </Pressable>
                </StoryCanvas>
                {caption ? (
                  <View style={styles.captionPreview} pointerEvents="none">
                    <AppText style={styles.captionText}>{caption}</AppText>
                  </View>
                ) : null}
              </View>
              <OverlayTools overlays={overlays} onChange={setOverlays} selected={selected} onSelect={setSelected} />
              <Button title="Choose a different photo or video" variant="ghost" small onPress={pick} />
            </>
          ) : (
            <Pressable
              onPress={pick}
              style={[styles.frame, styles.picker, { borderColor: t.border, backgroundColor: t.surface }]}
              accessibilityRole="button"
              accessibilityLabel="Choose a photo or video">
              <View style={{ alignItems: 'center', gap: Spacing.two, padding: Spacing.four }}>
                <Icon name="images" size={40} color={t.textSecondary} />
                <AppText variant="label">Choose a photo or video</AppText>
                <AppText variant="caption" style={{ textAlign: 'center' }}>
                  Photos show for 10 seconds · videos up to 45 seconds · disappears after 24 hours
                </AppText>
              </View>
            </Pressable>
          )}
          <View style={styles.camera}>
            <View style={{ flex: 1 }}>
              <Button title="Take photo" icon="camera" variant="secondary" small onPress={() => shoot('photo')} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title="Record video" icon="video-camera" variant="secondary" small onPress={() => shoot('video')} />
            </View>
          </View>

          <Field label="Caption (optional)" value={caption} onChangeText={setCaption} maxLength={200} placeholder="Say something…" />
          <View style={[styles.controls, { backgroundColor: t.surface }]}>
            <ToggleRow label="Allow likes" value={allowLikes} onChange={setAllowLikes} />
            <ToggleRow label="Allow replies" description="Replies come to you privately" value={allowComments} onChange={setAllowComments} />
          </View>
          <AppText variant="caption">Only you and your followers can see your story.</AppText>
        </Column>
      </ScrollView>
      <StickyFooter>
        <ErrorBanner message={error} />
          <UploadProgress value={progress} />
        <Button title="Share to story" icon="plus-circle" onPress={share} loading={loading} disabled={!picked} />
      </StickyFooter>
    </KeyboardScreen>
  );
}

function Preview({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  return <VideoView player={player} style={VIDEO_FILL} contentFit="contain" nativeControls={false} />;
}

const styles = StyleSheet.create({
  frame: { aspectRatio: 9 / 16, alignSelf: 'center', width: '100%', maxWidth: 290, borderRadius: Radius.lg, overflow: 'hidden' },
  camera: { flexDirection: 'row', gap: Spacing.two },
  preview: { backgroundColor: '#111' },
  picker: { borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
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
