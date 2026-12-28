import Constants from 'expo-constants';
import { File as LocalFile, UploadType } from 'expo-file-system';
import { Platform } from 'react-native';

import { dataSaverOn } from './data-saver';

/**
 * Where the API runs. A release build must set EXPO_PUBLIC_API_URL (https). In development we use the
 * address the app was loaded from: the PC serving the bundle also runs the API on port 4000, so a phone
 * on the same Wi-Fi works with no setup.
 */
function devApiUrl() {
  // In a browser, also one on another device: the PC that served the page.
  if (Platform.OS === 'web') return `http://${window.location.hostname}:4000`;
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  if (host && /^\d+\.\d+\.\d+\.\d+$/.test(host) && host !== '127.0.0.1') return `http://${host}:4000`;
  // The Android emulator reaches the host machine at 10.0.2.2.
  return Platform.OS === 'android' ? 'http://10.0.2.2:4000' : 'http://localhost:4000';
}

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? devApiUrl();

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(status: number, message: string, data: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

const REQUEST_LIMIT_MS = 30_000;

let authToken: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

/** Called when the server rejects our token, so the session can sign out. */
export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorized = handler;
}

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  let res: Response;
  const token = authToken;
  // On a dead connection a request can hang for minutes. Uploads may take long, so they get no limit.
  const abort = new AbortController();
  const timer = isForm ? undefined : setTimeout(() => abort.abort(), REQUEST_LIMIT_MS);
  let text: string;
  try {
    res = await fetch(API_URL + path, {
      signal: abort.signal,
      method,
      headers: {
        ...(isForm || body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
    text = await res.text();
  } catch {
    throw new ApiError(0, "Can't reach YouthSnap. Check your internet connection.", {});
  } finally {
    clearTimeout(timer);
  }
  return parseResponse<T>(res.status, text, token);
}

/** `token`: the login the request was sent with. A late answer to an old one must not end a new one. */
function parseResponse<T>(status: number, text: string, token: string | null): T {
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    // A proxy or crashed server can answer with HTML instead of JSON.
    throw new ApiError(status, 'YouthSnap is having trouble right now. Please try again.', {});
  }
  if (status < 200 || status >= 300) {
    if (status === 401 && token && token === authToken) onUnauthorized?.();
    throw new ApiError(status, typeof data.error === 'string' ? data.error : 'Something went wrong.', data);
  }
  return data as T;
}

export const get = <T>(path: string) => api<T>('GET', path);
export const post = <T>(path: string, body?: unknown) => api<T>('POST', path, body);

/** Uploaded files come back as server-relative paths; external URLs pass through. */
export function mediaUri(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  return url.startsWith('/') ? API_URL + url : url;
}

/** A smaller copy of an uploaded photo: `tile` for grids, `screen` for a photo as wide as the phone (less with Data Saver). */
export function photoUri(url: string | null | undefined, size: 'tile' | 'screen'): string | undefined {
  const uri = mediaUri(url);
  return uri && url!.startsWith('/uploads/') ? `${uri}${uri.includes('?') ? '&' : '?'}w=${size === 'tile' ? 400 : dataSaverOn() ? 640 : 1080}` : uri;
}

interface PickedMedia {
  uri: string;
  type?: string | null;
  mimeType?: string | null;
  fileName?: string | null;
  file?: File;
}

/** Uploads a picked photo or video. `onProgress` gets 0–1 (phones only). */
export async function uploadMedia(asset: PickedMedia, onProgress?: (fraction: number) => void) {
  type Uploaded = { url: string; type: string };
  if (Platform.OS === 'web') {
    const form = new FormData();
    const blob = asset.file ?? (await (await fetch(asset.uri)).blob());
    form.append('file', blob, asset.fileName ?? 'upload');
    return api<Uploaded>('POST', '/uploads', form);
  }
  // fetch() can't send a file by uri, and would hold a whole video in memory. This streams it from disk.
  let res;
  const token = authToken;
  try {
    res = await new LocalFile(asset.uri).upload(`${API_URL}/uploads`, {
      uploadType: UploadType.MULTIPART,
      fieldName: 'file',
      mimeType: asset.mimeType ?? (asset.type === 'video' ? 'video/mp4' : 'image/jpeg'),
      headers: token ? { authorization: `Bearer ${token}` } : {},
      sessionType: 'foreground',
      onProgress: ({ bytesSent, totalBytes }) => totalBytes > 0 && onProgress?.(Math.min(1, bytesSent / totalBytes)),
    });
  } catch {
    throw new ApiError(0, "The upload didn't finish. Check your connection and try again.", {});
  }
  return parseResponse<Uploaded>(res.status, res.body, token);
}
