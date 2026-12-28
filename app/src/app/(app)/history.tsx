import { useState } from 'react';

import { PostList } from '@/components/post-list';
import { AppText, Button, Column, EmptyState } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { usePosts } from '@/lib/use-posts';

/** The posts this person looked at most recently, so one that slipped away can be found again. */
export default function HistoryScreen() {
  const feed = usePosts('/posts/history');
  const [error, setError] = useState<string | null>(null);

  const clear = async () => {
    setError(null);
    try {
      await api('DELETE', '/posts/history');
      await feed.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not clear the list.');
    }
  };

  return (
    <PostList
      feed={feed}
      header={
        feed.posts.length ? (
          <Column style={{ padding: Spacing.three, gap: Spacing.two }}>
            <AppText variant="caption">Your last 50 posts. Only you can see this list.</AppText>
            <Button small title="Clear list" variant="secondary" onPress={clear} style={{ alignSelf: 'flex-start' }} />
            {error && <AppText color="danger">{error}</AppText>}
          </Column>
        ) : undefined
      }
      empty={<EmptyState icon="time-outline" title="Nothing here yet" message="Posts you look at show up here, so you can find them again." />}
    />
  );
}
