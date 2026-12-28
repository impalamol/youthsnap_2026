import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { KeyboardScreen, StickyFooter } from '@/components/keyboard-screen';
import { TagPeople } from '@/components/tag-picker';
import { AudioCard, VoiceRecorder, type VoiceClip } from '@/components/voice-message';
import { AppText, Button, Chip, Column, ErrorBanner, Field, ToggleRow, UploadProgress } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { post, uploadMedia } from '@/lib/api';
import { recordVideo, takePhoto } from '@/lib/camera';
import { CLIP, CLIPS } from '@/lib/names';
import { useMe } from '@/lib/session';
import { TOPIC_GROUPS, topicLabel } from '@/lib/topics';
import type { PostControls, PostPhoto, PostTag } from '@/lib/types';
import { VIDEO_FILL, REEL_MAX_MS, TWO_MINUTE_MAX_MS, formatSeconds, videoDurationMs } from '@/lib/video';
import { keepDraft, readDraft, type Draft } from '@/lib/draft';
import { goBack } from '@/lib/nav';
import { announcePost } from '@/lib/use-posts';

type Kind = 'text' | 'photo' | 'video' | 'link' | 'dare' | 'poem' | 'blog' | 'survey' | 'audio';

const KINDS: { kind: Kind; label: string }[] = [
  { kind: 'text', label: '✍️ Text' },
  { kind: 'photo', label: '📷 Photo' },
  { kind: 'video', label: `🎬 ${CLIP}` },
  { kind: 'link', label: '🔗 Link' },
  { kind: 'dare', label: '🔥 Dare' },
  { kind: 'poem', label: '🪶 Poetry' },
  { kind: 'blog', label: '📖 Blog' },
  { kind: 'survey', label: '📊 Survey' },
  { kind: 'audio', label: '🎙️ Audio' },
];

/** What most people come for. The others are behind "More". */
const FIRST_KINDS: Kind[] = ['photo', 'video', 'text'];

const MAX_PHOTOS = 10;

const TEXT_LABEL: Partial<Record<Kind, string>> = { text: "What's happening?", dare: 'Your dare', poem: 'Your poem', blog: 'Your blog', survey: 'Your question', audio: 'About it (optional)' };
const PLACEHOLDER: Partial<Record<Kind, string>> = {
  dare: 'I dare @friend to…',
  poem: 'A sher, a charoli, a few lines…\nin any language',
  blog: 'Tell the whole story…',
  survey: 'Which one do you like best?',
};

const DEFAULT_CONTROLS: PostControls = {
  views: true,
  dislike: false,
  comments: true,
  publicComments: true,
  privateComments: true,
  share: true,
  download: true,
};

const order = (kind: Kind) => (FIRST_KINDS.includes(kind) ? FIRST_KINDS.indexOf(kind) : FIRST_KINDS.length);

function moved<T>(list: T[], from: number, to: number) {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export default function ComposeScreen() {
  const t = useTheme();
  const me = useMe();
  const params = useLocalSearchParams<{ kind?: Kind; challengeId?: string; challengeTitle?: string; challengeType?: 'video' | 'photo' | 'any' }>();
  const [kind, setKind] = useState<Kind>(params.kind && KINDS.some((k) => k.kind === params.kind) ? params.kind : 'text');
  const [video, setVideo] = useState<{ asset: ImagePicker.ImagePickerAsset; durationMs: number } | null>(null);
  // TwoMinuteStory: the same video post with a 2-minute limit and its own feed.
  const [twoMinute, setTwoMinute] = useState(false);
  const videoLimit = twoMinute ? TWO_MINUTE_MAX_MS : REEL_MAX_MS;
  const kinds = !params.challengeId
    ? KINDS
    : KINDS.filter((k) => (params.challengeType === 'any' ? k.kind === 'photo' || k.kind === 'video' : k.kind === params.challengeType));
  const [more, setMore] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  // The words are kept on the phone until they are posted; photos have to be chosen again.
  const [draft] = useState(() => (params.challengeId ? null : readDraft()));
  const posted = useRef(false);
  const latest = useRef<Draft | null>(null);
  useEffect(() => {
    if (params.challengeId) return;
    const typed = !!(title.trim() || body.trim() || linkUrl.trim());
    if (!typed && !latest.current) return; // just opened: an older draft stays
    latest.current = { kind, title, body, linkUrl };
    const timer = setTimeout(() => keepDraft(typed ? latest.current : null), 600);
    return () => clearTimeout(timer);
  }, [kind, title, body, linkUrl, params.challengeId]);
  // Leaving the page right after the last letter.
  useEffect(
    () => () => {
      const words = latest.current;
      if (words && !posted.current) keepDraft(words.title.trim() || words.body.trim() || words.linkUrl.trim() ? words : null);
    },
    [],
  );
  const [images, setImages] = useState<ImagePicker.ImagePickerAsset[]>([]);
  const [recording, setRecording] = useState(false);
  const [clip, setClip] = useState<VoiceClip | null>(null);
  const [topic, setTopic] = useState<string | null>(null);
  const [showTopics, setShowTopics] = useState(false);
  const [options, setOptions] = useState(['', '']);
  const [days, setDays] = useState<1 | 3 | 7>(1);
  const answers = options.map((o) => o.trim()).filter(Boolean);
  const [controls, setControls] = useState(DEFAULT_CONTROLS);
  const [tags, setTags] = useState<PostTag[]>([]);
  const [showControls, setShowControls] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);

  const setControl = (key: keyof PostControls) => (value: boolean) => setControls((c) => ({ ...c, [key]: value }));
  const hashtagCount = (`${title} ${body}`.match(/#[\p{L}\p{M}\p{N}_]+/gu) ?? []).length;
  const bodyLimit = kind === 'dare' ? 300 : kind === 'blog' ? 20_000 : 2000;

  const maxPhotos = kind === 'blog' ? 1 : MAX_PHOTOS;
  const chosen = images.slice(0, maxPhotos);

  const pickImages = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
      allowsMultipleSelection: true,
      orderedSelection: true,
      selectionLimit: maxPhotos - images.length,
    });
    // Some Android pickers ignore the selection limit.
    if (!res.canceled) setImages((list) => [...list, ...res.assets].slice(0, maxPhotos));
  };

  const pickVideo = async () => {
    setError(null);
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], videoMaxDuration: videoLimit / 1000 });
    if (!res.canceled) await acceptVideo(res.assets[0]);
  };

  const shoot = async () => {
    setError(null);
    try {
      const asset = await (kind === 'video' ? recordVideo(videoLimit) : takePhoto());
      if (!asset) return;
      if (kind === 'video') await acceptVideo(asset);
      else setImages((list) => [...list, asset].slice(0, maxPhotos));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open the camera.');
    }
  };

  const acceptVideo = async (asset: ImagePicker.ImagePickerAsset) => {
    const durationMs = await videoDurationMs(asset);
    if (!durationMs) return setError("Couldn't read that video's length. Try another file.");
    if (durationMs > videoLimit + 500) {
      return setError(`That video is ${formatSeconds(durationMs)}. ${twoMinute ? 'A TwoMinuteStory can be up to 2 minutes' : `${CLIPS} can be up to 60 seconds`} — trim it and try again.`);
    }
    setVideo({ asset, durationMs });
  };

  // The same for every try of this post, so a lost answer doesn't make it appear twice. What was uploaded isn't sent again.
  const [clientKey] = useState(() => `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);
  const uploaded = useRef(new Map<string, string>());
  const upload = async (asset: Parameters<typeof uploadMedia>[0], onProgress: (f: number) => void) => {
    const url = uploaded.current.get(asset.uri) ?? (await uploadMedia(asset, onProgress)).url;
    uploaded.current.set(asset.uri, url);
    return url;
  };

  const submit = async () => {
    Keyboard.dismiss();
    setError(null);
    setLoading(true);
    try {
      const mediaUrl =
        kind === 'video' && video ? await upload(video.asset, setProgress) : kind === 'audio' && clip ? await upload(clip, setProgress) : undefined;
      const photos: PostPhoto[] = [];
      if (kind === 'photo' || kind === 'blog') {
        // One at a time, so a slow connection isn't split ten ways.
        for (const [i, image] of chosen.entries()) {
          const url = await upload(image, (f) => setProgress((i + f) / chosen.length));
          photos.push({ url, aspect: image.width && image.height ? image.width / image.height : 1 });
        }
      }
      await post('/posts', {
        clientKey,
        // A poem and a blog are text; a cover photo makes the blog a photo post.
        kind: kind === 'poem' || kind === 'survey' || kind === 'audio' ? 'text' : kind === 'blog' ? (photos.length ? 'photo' : 'text') : kind,
        body,
        title: kind === 'text' || kind === 'dare' || kind === 'survey' ? undefined : title.trim() || undefined,
        mediaUrl,
        photos: photos.length ? photos : undefined,
        linkUrl: kind === 'link' ? linkUrl.trim() : undefined,
        durationMs: kind === 'video' ? video?.durationMs : kind === 'audio' ? clip?.durationMs : undefined,
        videoAspect: kind === 'video' && video?.asset.width && video.asset.height ? Math.min(10, Math.max(0.1, video.asset.width / video.asset.height)) : undefined,
        topic: topic ?? undefined,
        survey: kind === 'survey' ? { options: answers, days } : undefined,
        format: kind === 'poem' || kind === 'blog' || kind === 'survey' || kind === 'audio' ? kind : kind === 'video' && twoMinute ? 'two_minute' : undefined,
        challengeId: params.challengeId ? Number(params.challengeId) : undefined,
        controls,
        tags: tags.map((x) => ({ snapname: x.user.snapname, isPrivate: x.isPrivate })),
      });
      posted.current = true;
      keepDraft(null);
      announcePost({ type: 'new' });
      goBack();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not post.');
    } finally {
      setLoading(false);
      setProgress(null);
    }
  };

  const canPost =
    (kind === 'text' && body.trim()) ||
    (kind === 'poem' && body.split('\n').filter((line) => line.trim()).length >= 2) ||
    (kind === 'blog' && title.trim() && body.trim()) ||
    (kind === 'survey' && body.trim() && answers.length >= 2) ||
    (kind === 'audio' && title.trim() && clip) ||
    (kind === 'photo' && images.length > 0) ||
    (kind === 'video' && video) ||
    (kind === 'link' && linkUrl.trim()) ||
    (kind === 'dare' && body.trim() && body.length <= 300);

  return (
    <KeyboardScreen>
      <ScrollView keyboardShouldPersistTaps="handled">
        {/* What is on its way can't be changed any more. */}
        <Column style={{ padding: Spacing.three, gap: Spacing.three, pointerEvents: loading ? 'none' : 'auto', opacity: loading ? 0.6 : 1 }}>
          {draft && !title && !body && !linkUrl && (
            <Button
              title="Go on with your unfinished post"
              icon="pencil-simple"
              variant="secondary"
              onPress={() => {
                setKind(draft.kind as Kind);
                setTitle(draft.title);
                setBody(draft.body);
                setLinkUrl(draft.linkUrl);
              }}
            />
          )}
          <View style={styles.kinds}>
            {[...kinds].sort((a, b) => order(a.kind) - order(b.kind)).filter((k) => more || FIRST_KINDS.includes(k.kind) || k.kind === kind).map((k) => (
              <Chip key={k.kind} label={k.label} selected={kind === k.kind} onPress={() => setKind(k.kind)} />
            ))}
            {!more && kinds.length > FIRST_KINDS.length && <Chip label="More…" onPress={() => setMore(true)} />}
          </View>

          {params.challengeId && (
            <AppText variant="label" color="primary">
              🏆 Your entry for “{params.challengeTitle}”
            </AppText>
          )}
          {params.challengeId && me.isPrivate && (
            <AppText variant="caption">Your account is private, so only your followers will see this entry.</AppText>
          )}

          {kind === 'dare' && (
            <AppText variant="small" color="textSecondary">
              Speak your mind with courage 💪 Tag someone with @snapname to dare them.
            </AppText>
          )}

          {kind === 'poem' && (
            <AppText variant="small" color="textSecondary">
              Speak in Poetry 🪶 Write at least two lines. People answer your poem in poetry too.
            </AppText>
          )}

          {kind === 'video' && (
            <>
              <View style={styles.kinds}>
                <Chip
                  label={`${CLIP} · 60 sec`}
                  selected={!twoMinute}
                  onPress={() => {
                    setTwoMinute(false);
                    // A longer clip no longer fits.
                    if (video && video.durationMs > REEL_MAX_MS + 500) setVideo(null);
                  }}
                />
                <Chip label="TwoMinuteStory · 2 min" selected={twoMinute} onPress={() => setTwoMinute(true)} />
              </View>
              <Pressable
                onPress={pickVideo}
                style={[styles.picker, styles.reelPicker, { borderColor: t.border, backgroundColor: t.surface }]}
                accessibilityRole="button"
                accessibilityLabel={video ? 'Change video' : 'Choose a video'}>
                {video ? (
                  <VideoPreview uri={video.asset.uri} />
                ) : (
                  <View style={{ alignItems: 'center', gap: Spacing.two, padding: Spacing.four }}>
                    <Icon name="video-camera" size={40} color={t.textSecondary} />
                    <AppText color="textSecondary">Tap to choose a video</AppText>
                    <AppText variant="caption">{twoMinute ? 'Up to 2 minutes' : 'Up to 60 seconds'} · vertical works best</AppText>
                  </View>
                )}
              </Pressable>
              {video && (
                <AppText variant="caption" style={{ textAlign: 'center' }}>
                  {formatSeconds(video.durationMs)} · tap the video to change it
                </AppText>
              )}
            </>
          )}

          {kind === 'audio' &&
            (recording ? (
              <VoiceRecorder
                forPost
                onSend={(c) => {
                  setClip(c);
                  setRecording(false);
                }}
                onCancel={() => setRecording(false)}
                onError={(message) => {
                  setRecording(false);
                  setError(message);
                }}
              />
            ) : clip ? (
              <View style={{ gap: Spacing.two }}>
                <AudioCard key={clip.uri} url={clip.uri} durationMs={clip.durationMs} />
                <Button title="Record again" icon="microphone" variant="secondary" small onPress={() => setClip(null)} />
              </View>
            ) : (
              <View style={{ gap: Spacing.two }}>
                <Button
                  title="Start recording"
                  icon="microphone"
                  onPress={() => {
                    setError(null);
                    setRecording(true);
                  }}
                />
                <AppText variant="caption" style={{ textAlign: 'center' }}>A song, a story, a thought. Up to 2 minutes.</AppText>
              </View>
            ))}

          {kind !== 'text' && kind !== 'dare' && kind !== 'video' && kind !== 'survey' && (
            <Field label={kind === 'poem' ? 'Title (optional)' : kind === 'blog' ? 'Blog title' : kind === 'audio' ? 'Title' : 'Title (SnapTitle)'} value={title} onChangeText={setTitle} maxLength={200} placeholder="Give it a title" />
          )}

          {(kind === 'photo' || kind === 'blog') &&
            (images.length === 0 ? (
              <Pressable
                onPress={pickImages}
                style={[styles.picker, kind === 'blog' && styles.cover, { borderColor: t.border, backgroundColor: t.surface }]}
                accessibilityRole="button"
                accessibilityLabel={kind === 'blog' ? 'Choose a cover photo' : 'Choose photos'}>
                <View style={{ alignItems: 'center', gap: Spacing.two }}>
                  <Icon name="images" size={40} color={t.textSecondary} />
                  <AppText color="textSecondary">{kind === 'blog' ? 'Add a cover photo (optional)' : 'Tap to choose photos'}</AppText>
                  {kind === 'photo' && <AppText variant="caption">Up to {MAX_PHOTOS} in one post</AppText>}
                </View>
              </Pressable>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: Spacing.two }}>
                {chosen.map((image, i) => (
                  <View key={image.uri + i} style={[styles.thumb, { backgroundColor: t.surface }]}>
                    <Image source={{ uri: image.uri }} style={styles.preview} contentFit="cover" />
                    <Pressable
                      onPress={() => setImages((list) => list.filter((_, x) => x !== i))}
                      hitSlop={8}
                      style={styles.remove}
                      accessibilityLabel={`Remove photo ${i + 1}`}>
                      <Icon name="x" size={16} color="#fff" />
                    </Pressable>
                    {chosen.length > 1 && (
                      <View style={styles.order}>
                        {([[-1, 'caret-left', 'earlier'], [1, 'caret-right', 'later']] as const).map(([step, icon, word]) => (
                          <Pressable
                            key={word}
                            onPress={() => setImages((list) => moved(list, i, i + step))}
                            disabled={!chosen[i + step]}
                            style={[styles.move, !chosen[i + step] && { opacity: 0.35 }]}
                            accessibilityRole="button"
                            accessibilityLabel={`Show photo ${i + 1} ${word}`}>
                            <Icon name={icon} size={18} color="#fff" />
                          </Pressable>
                        ))}
                      </View>
                    )}
                  </View>
                ))}
                {images.length < maxPhotos && (
                  <Pressable
                    onPress={pickImages}
                    style={[styles.thumb, styles.addMore, { borderColor: t.border, backgroundColor: t.surface }]}
                    accessibilityLabel="Add more photos">
                    <Icon name="plus" size={40} color={t.textSecondary} />
                  </Pressable>
                )}
              </ScrollView>
            ))}

          {(kind === 'photo' || kind === 'video') && (
            <Button
              title={kind === 'video' ? 'Record a video' : 'Take a photo'}
              icon={kind === 'video' ? 'video-camera' : 'camera'}
              variant="secondary"
              small
              onPress={shoot}
              disabled={loading || (kind === 'photo' && images.length >= MAX_PHOTOS)}
            />
          )}

          {kind === 'link' && (
            <Field label="Link" value={linkUrl} onChangeText={setLinkUrl} autoCapitalize="none" keyboardType="url" placeholder="https://" />
          )}

          <Field
            label={TEXT_LABEL[kind] ?? 'Caption'}
            value={body}
            onChangeText={setBody}
            multiline
            tall={kind === 'blog'}
            maxLength={bodyLimit}
            placeholder={PLACEHOLDER[kind] ?? 'Share a moment… use #hashtags in any language'}
            hint={`${body.length}/${bodyLimit}${hashtagCount ? ` · ${hashtagCount}/30 hashtags` : ''}`}
            error={hashtagCount > 30 ? 'Use at most 30 hashtags.' : null}
          />

          {kind === 'survey' && (
            <>
              {options.map((option, i) => (
                <Field
                  key={i}
                  label={i < 2 ? `Answer ${i + 1}` : `Answer ${i + 1} (optional)`}
                  value={option}
                  onChangeText={(text) => setOptions((list) => list.map((o, x) => (x === i ? text : o)))}
                  maxLength={60}
                />
              ))}
              {options.length < 4 && <Button title="Add an answer" icon="plus" variant="secondary" small onPress={() => setOptions((list) => [...list, ''])} />}
              <AppText variant="label">People can vote for</AppText>
              <View style={styles.kinds}>
                {([1, 3, 7] as const).map((n) => (
                  <Chip key={n} label={n === 1 ? '1 day' : `${n} days`} selected={days === n} onPress={() => setDays(n)} />
                ))}
              </View>
              <AppText variant="caption">Nobody sees who voted for what. Votes can’t be changed.</AppText>
            </>
          )}

          <TagPeople tags={tags} onChange={setTags} />

          <Pressable onPress={() => setShowTopics((s) => !s)} style={styles.controlsHeader} accessibilityRole="button">
            <Icon name="sparkle" size={20} color={t.text} />
            <AppText variant="label" style={{ flex: 1 }}>
              SnapForU topic
            </AppText>
            <AppText variant="small" color="textSecondary">{topic ? topicLabel(topic) : 'None'}</AppText>
            <Icon name={showTopics ? 'caret-up' : 'caret-down'} size={16} color={t.textSecondary} />
          </Pressable>
          {showTopics && (
            <View style={styles.kinds}>
              {TOPIC_GROUPS.flatMap((g) => g.topics).map((x) => (
                <Chip key={x.id} label={x.label} selected={topic === x.id} onPress={() => setTopic(topic === x.id ? null : x.id)} />
              ))}
            </View>
          )}

          <Pressable onPress={() => setShowControls((s) => !s)} style={styles.controlsHeader} accessibilityRole="button">
            <Icon name="sliders-horizontal" size={20} color={t.text} />
            <AppText variant="label" style={{ flex: 1 }}>
              Post controls
            </AppText>
            <Icon name={showControls ? 'caret-up' : 'caret-down'} size={16} color={t.textSecondary} />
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
        </Column>
      </ScrollView>
      <StickyFooter>
        <ErrorBanner message={error} />
        <UploadProgress value={progress} />
        <Button title="Post" icon="paper-plane-right-fill" onPress={submit} loading={loading} disabled={!canPost || hashtagCount > 30} />
      </StickyFooter>
    </KeyboardScreen>
  );
}

function VideoPreview({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  return <VideoView player={player} style={VIDEO_FILL} contentFit="cover" nativeControls={false} />;
}

const styles = StyleSheet.create({
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  picker: { aspectRatio: 1, borderWidth: 1, borderStyle: 'dashed', borderRadius: Radius.lg, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  cover: { aspectRatio: 2.4 },
  thumb: { width: 160, height: 200, borderRadius: Radius.md, overflow: 'hidden' },
  order: { position: 'absolute', left: 8, right: 8, bottom: 8, flexDirection: 'row', justifyContent: 'space-between' },
  move: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  addMore: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderStyle: 'dashed' },
  remove: { position: 'absolute', top: 8, right: 8, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: Radius.pill, padding: 4 },
  preview: { width: '100%', height: '100%' },
  reelPicker: { aspectRatio: 9 / 16, maxHeight: 480, width: '100%', maxWidth: 270, alignSelf: 'center' },
  controlsHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.two },
  controls: { borderRadius: Radius.md, paddingHorizontal: Spacing.three, paddingVertical: Spacing.one },
});
