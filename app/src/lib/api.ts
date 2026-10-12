import { Platform } from 'react-native';

/**
 * API base URL. Set EXPO_PUBLIC_API_URL for a real device (your PC's LAN IP, e.g. http://192.168.1.5:4000).
 * The Android emulator reaches the host machine at 10.0.2.2.
 */
export const API_URL =
  process.env.EXPO_PUBLIC_API_URL ?? (Platform.OS === 'android' ? 'http://10.0.2.2:4000' : 'http://localhost:4000');

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(status: number, message: string, data: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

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
  try {
    res = await fetch(API_URL + path, {
      method,
      headers: {
        ...(isForm || body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(authToken ? { authorization: `Bearer ${authToken}` } : {}),
      },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Can't reach YouthSnap. Check your internet connection.", {});
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    if (res.status === 401 && authToken) onUnauthorized?.();
    throw new ApiError(res.status, data.error ?? 'Something went wrong.', data);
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

export async function uploadMedia(asset: { uri: string; mimeType?: string | null; fileName?: string | null; file?: File }) {
  const form = new FormData();
  if (Platform.OS === 'web') {
    const blob = asset.file ?? (await (await fetch(asset.uri)).blob());
    form.append('file', blob, asset.fileName ?? 'upload');
  } else {
    // React Native's FormData accepts { uri, name, type } objects for files.
    form.append('file', { uri: asset.uri, name: asset.fileName ?? 'upload.jpg', type: asset.mimeType ?? 'image/jpeg' } as unknown as Blob);
  }
  return api<{ url: string; type: string }>('POST', '/uploads', form);
}
