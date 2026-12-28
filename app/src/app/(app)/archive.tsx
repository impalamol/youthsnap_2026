import { PostGrid } from '@/components/post-grid';
import { EmptyState } from '@/components/ui';
import { usePosts } from '@/lib/use-posts';

/** The signed-in user's archived posts. Open one to bring it back. */
export default function ArchiveScreen() {
  const feed = usePosts('/posts/archived');
  return (
    <PostGrid
      manage
      feed={feed}
      empty={<EmptyState icon="archive" title="Nothing archived" message="Archived posts are hidden from everyone but keep their likes and comments." />}
    />
  );
}
