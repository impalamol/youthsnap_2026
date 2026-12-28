import { useCallback, useEffect, useRef, useState } from 'react';

import { get } from './api';
import type { Post } from './types';

/** Something happened to a post on another page. The lists that are still open behind it follow. */
type PostEvent = { type: 'new' } | /** Pinned or unpinned: profiles have a new order. */ { type: 'order' } | { type: 'changed'; post: Post } | { type: 'gone'; id: number };
const listeners = new Set<(e: PostEvent) => void>();
export const announcePost = (e: PostEvent) => listeners.forEach((listen) => listen(e));
export function onPostEvent(listen: (e: PostEvent) => void) {
  listeners.add(listen);
  return () => {
    listeners.delete(listen);
  };
}

/**
 * Paginated post list for any endpoint returning `{ posts }` and accepting `?before=<id>`.
 * Pass `null` to skip loading (e.g. until the data it depends on has arrived).
 */
export function usePosts(endpoint: string | null) {
  // Results are tagged with the endpoint they came from, so switching endpoints shows a
  // loading state immediately instead of the previous list.
  const [state, setState] = useState<{ endpoint: string | null; posts: Post[]; error: string | null }>({
    endpoint: null,
    posts: [],
    error: null,
  });
  const [refreshing, setRefreshing] = useState(false);
  /** The list that has no more pages, and the one a page is loading for: a late answer is about the list it was asked for. */
  const done = useRef<string | null>(null);
  const loadingMore = useRef<string | null>(null);

  const loading = endpoint !== null && state.endpoint !== endpoint;
  const posts = loading ? [] : state.posts;

  const fetchFirstPage = useCallback(async (url: string) => {
    try {
      const res = await get<{ posts: Post[] }>(url);
      if (res.posts.length === 0) done.current = url;
      else if (done.current === url) done.current = null;
      return { endpoint: url, posts: res.posts, error: null };
    } catch (e) {
      return { endpoint: url, posts: [], error: e instanceof Error ? e.message : 'Could not load posts.' };
    }
  }, []);

  useEffect(() => {
    if (!endpoint) return;
    let cancelled = false;
    fetchFirstPage(endpoint).then((next) => !cancelled && setState(next));
    return () => {
      cancelled = true;
    };
  }, [endpoint, fetchFirstPage]);

  useEffect(
    () =>
      onPostEvent((e) => {
        if (e.type === 'new' || (e.type === 'order' && endpoint?.startsWith('/users/'))) {
          // Without the new post the list is still right, so a failure here is no error to show.
          if (endpoint) fetchFirstPage(endpoint).then((next) => !next.error && setState((s) => (s.endpoint === endpoint ? next : s)));
        } else if (e.type === 'order') return;
        else if (e.type === 'gone') setState((s) => ({ ...s, posts: s.posts.filter((x) => x.id !== e.id) }));
        else setState((s) => (s.posts.some((x) => x.id === e.post.id) ? { ...s, posts: s.posts.map((x) => (x.id === e.post.id ? e.post : x)) } : s));
      }),
    [endpoint, fetchFirstPage],
  );

  const refresh = async () => {
    if (!endpoint) return;
    setRefreshing(true);
    const next = await fetchFirstPage(endpoint);
    // Without a connection the posts that are there stay. And the page may show another list by now.
    setState((s) => (s.endpoint !== endpoint ? s : next.error && s.posts.length > 0 ? { ...s, error: next.error } : next));
    setRefreshing(false);
  };

  const loadMore = async () => {
    const last = posts[posts.length - 1];
    if (!endpoint || !last || done.current === endpoint || loadingMore.current === endpoint) return;
    loadingMore.current = endpoint;
    try {
      const res = await get<{ posts: Post[] }>(`${endpoint}${endpoint.includes('?') ? '&' : '?'}before=${last.id}`);
      // Nothing new, or a list that comes as one page.
      if (!res.posts.some((n) => !posts.some((x) => x.id === n.id))) done.current = endpoint;
      setState((s) =>
        s.endpoint === endpoint ? { ...s, posts: [...s.posts, ...res.posts.filter((n) => !s.posts.some((x) => x.id === n.id))] } : s,
      );
    } catch {
      // Tried again when the person scrolls on.
    } finally {
      if (loadingMore.current === endpoint) loadingMore.current = null;
    }
  };

  return {
    posts,
    loading,
    refreshing,
    error: loading ? null : state.error,
    refresh,
    loadMore,
    update: (post: Post) => setState((s) => ({ ...s, posts: s.posts.map((x) => (x.id === post.id ? post : x)) })),
    remove: (id: number) => setState((s) => ({ ...s, posts: s.posts.filter((x) => x.id !== id) })),
  };
}
