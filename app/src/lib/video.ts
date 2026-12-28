import type { ImagePickerAsset } from 'expo-image-picker';
import type { VideoPlayer } from 'expo-video';
import { Platform } from 'react-native';

/** Spec limits. */
export const REEL_MAX_MS = 60_000; // #ShowTheWorld: Entertainment & Acts, 1 minute
export const TWO_MINUTE_MAX_MS = 120_000; // #ShowTheWorld: TwoMinuteStory
export const STORY_VIDEO_MAX_MS = 45_000; // SnapStory video

/**
 * Length of a picked video in ms. Native pickers report it; on web we read the file's metadata.
 */
export async function videoDurationMs(asset: ImagePickerAsset): Promise<number | null> {
  if (asset.duration) return Math.round(asset.duration);
  if (Platform.OS !== 'web') return null;
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => resolve(Number.isFinite(video.duration) ? Math.round(video.duration * 1000) : null);
    video.onerror = () => resolve(null);
    video.src = asset.uri;
  });
}

/**
 * Browsers refuse to autoplay video with sound until the user interacts with the page,
 * so on web videos start muted with a speaker toggle. Phones play with sound.
 */
export const START_MUTED = Platform.OS === 'web';

/** The player is a native object synced to React state; kept outside components for the React Compiler. */
export function setPlayerMuted(player: VideoPlayer, muted: boolean) {
  player.muted = muted;
}

/** Fills the parent. Width and height are needed because a web <video> ignores inset stretching. */
export const VIDEO_FILL = { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' } as const;

export const formatSeconds = (ms: number) => `${Math.round(ms / 1000)}s`;
