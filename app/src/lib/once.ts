import { post, uploadMedia } from '@/lib/api';

type Asset = Parameters<typeof uploadMedia>[0];

/**
 * Sends something once, however often it is tried. After a lost answer the same thing goes out with the same key, and
 * the server gives back what it has already. Files that were uploaded aren't uploaded again.
 */
export function makeOnce() {
  const keys = new Map<string, string>();
  const uploaded = new Map<string, string>();
  return {
    async upload(asset: Asset, onProgress: (f: number) => void) {
      const url = uploaded.get(asset.uri) ?? (await uploadMedia(asset, onProgress)).url;
      uploaded.set(asset.uri, url);
      return url;
    },
    async send<T>(path: string, body: object): Promise<T> {
      const what = path + JSON.stringify(body);
      const clientKey = keys.get(what) ?? `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
      keys.set(what, clientKey);
      const res = await post<T>(path, { ...body, clientKey });
      keys.delete(what); // the same words again are a new message
      return res;
    },
  };
}
