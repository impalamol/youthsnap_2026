import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
} from 'expo-audio';
import { useIsFocused } from 'expo-router/react-navigation';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { AppText } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { mediaUri } from '@/lib/api';

const MAX_MS = 120_000;
/** Anything shorter is an accidental tap. */
const MIN_MS = 700;
// Speech needs one channel and far fewer bits than the music preset: about 0.5 MB for 2 minutes.
const VOICE = { ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, bitRate: 32_000 };

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0')}`;

export interface VoiceClip {
  uri: string;
  mimeType: string;
  durationMs: number;
}

/** Starts recording as soon as it is shown. The person then sends the clip or throws it away. */
export function VoiceRecorder({
  onSend,
  onCancel,
  onError,
  forPost,
}: {
  onSend: (clip: VoiceClip) => void;
  onCancel: () => void;
  onError: (message: string) => void;
  /** Recording a post: the clip is kept, not sent straight away. */
  forPost?: boolean;
}) {
  const t = useTheme();
  const recorder = useAudioRecorder(VOICE);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const full = elapsed >= MAX_MS;
  const failed = useRef(onError);

  useEffect(() => {
    let cancelled = false;
    const start = async () => {
      const permission = await requestRecordingPermissionsAsync();
      if (cancelled) return;
      if (!permission.granted) {
        throw new Error(
          permission.canAskAgain
            ? 'YouthSnap needs the microphone to record. Try again and tap Allow.'
            : 'The microphone is turned off for YouthSnap. You can allow it in your phone’s Settings.',
        );
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      if (cancelled) return;
      recorder.record();
      setStartedAt(Date.now());
    };
    start().catch((e) => !cancelled && failed.current(e instanceof Error ? e.message : 'Could not start recording.'));
    return () => {
      cancelled = true;
      // Back to normal playback: while recording is allowed, iPhones play sound through the earpiece.
      setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    };
  }, [recorder]);

  useEffect(() => {
    if (startedAt === null || full) return;
    const id = setInterval(() => setElapsed(Math.min(MAX_MS, Date.now() - startedAt)), 200);
    return () => clearInterval(id);
  }, [startedAt, full]);

  useEffect(() => {
    if (full) recorder.stop().catch(() => {});
  }, [full, recorder]);

  const finish = async (keep: boolean) => {
    try {
      if (!full && startedAt !== null) await recorder.stop();
    } catch {
      if (keep) return onError('The recording was lost. Please try again.');
    }
    if (!keep) return onCancel();
    if (!recorder.uri) return onError('The recording was lost. Please try again.');
    onSend({ uri: recorder.uri, mimeType: Platform.OS === 'web' ? 'audio/webm' : 'audio/mp4', durationMs: Math.round(elapsed) });
  };

  return (
    <View style={[styles.recorder, { backgroundColor: t.surface }]}>
      <Pressable onPress={() => finish(false)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Delete recording">
        <Icon name="trash" size={20} color={t.textSecondary} />
      </Pressable>
      <View style={[styles.dot, { backgroundColor: startedAt !== null && !full ? '#FF3B30' : t.textSecondary }]} />
      <AppText style={{ flex: 1 }} accessibilityLiveRegion="polite">
        {startedAt === null ? 'Starting…' : `${clock(elapsed)}${full ? ' · That’s the longest it can be' : ''}`}
      </AppText>
      <Pressable
        onPress={() => finish(true)}
        disabled={elapsed < MIN_MS}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={forPost ? 'Stop and keep the recording' : 'Send voice message'}>
        <Icon name={forPost ? 'check-circle-fill' : 'paper-plane-right-fill'} size={20} color={elapsed < MIN_MS ? t.textSecondary : t.primary} />
      </Pressable>
    </View>
  );
}

interface BubbleProps {
  url: string;
  durationMs: number;
  isMine: boolean;
  /** As wide as its container. */
  wide?: boolean;
  /** Only one voice message plays at a time, so the chat screen decides which. */
  active: boolean;
  onStart: () => void;
  onLongPress?: () => void;
  onEnd: () => void;
}

let stopOther: (() => void) | null = null;
function takeTurn(stop: () => void) {
  stopOther?.();
  stopOther = stop;
}

/** A recording in a post. Starting one stops any other, and leaving the screen stops it too. */
export function AudioCard({ url, durationMs }: { url: string; durationMs: number }) {
  const [active, setActive] = useState(false);
  const focused = useIsFocused();
  return (
    <VoiceBubble
      url={url}
      durationMs={durationMs}
      isMine={false}
      wide
      active={active && focused}
      onStart={() => {
        takeTurn(() => setActive(false));
        setActive(true);
      }}
      onEnd={() => setActive(false)}
    />
  );
}

export function VoiceBubble(props: BubbleProps) {
  // The player loads the file, so it only exists for the message being played.
  return props.active ? <ActiveVoice {...props} /> : <VoiceRow {...props} playing={false} progress={0} shownMs={props.durationMs} onPress={props.onStart} />;
}

function ActiveVoice(props: BubbleProps) {
  const { url, durationMs, onEnd } = props;
  const player = useAudioPlayer(mediaUri(url), { updateInterval: 100 });
  const status = useAudioPlayerStatus(player);

  useEffect(() => {
    player.play();
  }, [player]);
  useEffect(() => {
    if (status.didJustFinish) onEnd();
  }, [status.didJustFinish, onEnd]);

  const positionMs = status.currentTime * 1000;
  return (
    <VoiceRow
      {...props}
      playing={status.playing}
      progress={Math.min(1, positionMs / durationMs)}
      shownMs={Math.min(durationMs, positionMs)}
      onPress={() => (status.playing ? player.pause() : player.play())}
    />
  );
}

function VoiceRow({ isMine, wide, onLongPress, playing, progress, shownMs, onPress }: BubbleProps & { playing: boolean; progress: number; shownMs: number; onPress: () => void }) {
  const t = useTheme();
  const color = isMine ? t.primaryText : t.text;
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={[styles.bubble, wide && { width: '100%', minHeight: 56 }, { backgroundColor: isMine ? t.primary : t.surfaceStrong }]}
      accessibilityRole="button"
      accessibilityLabel={`${playing ? 'Pause' : 'Play'} recording, ${clock(shownMs)}`}>
      <Icon name={playing ? 'pause-fill' : 'play-fill'} size={20} color={color} />
      <View style={[styles.track, { backgroundColor: isMine ? 'rgba(255,255,255,0.4)' : t.border }]}>
        <View style={[styles.fill, { backgroundColor: color, width: `${progress * 100}%` }]} />
      </View>
      <AppText variant="small" style={{ color, fontVariant: ['tabular-nums'] }}>
        {clock(shownMs)}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  recorder: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 44, borderRadius: Radius.lg, paddingHorizontal: Spacing.three },
  dot: { width: 10, height: 10, borderRadius: 5 },
  bubble: { width: 220, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderRadius: Radius.lg, paddingHorizontal: Spacing.three },
  track: { flex: 1, height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4 },
});
