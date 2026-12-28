import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';

import { KeyboardScreen, StickyFooter } from '@/components/keyboard-screen';
import { TagPeople } from '@/components/tag-picker';
import { Button, Column, EmptyState, ErrorBanner, Field, Loading } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { api, get } from '@/lib/api';
import type { Post, PostTag } from '@/lib/types';
import { goBack } from '@/lib/nav';
import { announcePost } from '@/lib/use-posts';

export default function EditPostScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [post, setPost] = useState<Post | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tags, setTags] = useState<PostTag[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    get<{ post: Post }>(`/posts/${id}`)
      .then((r) => {
        setPost(r.post);
        setTitle(r.post.title ?? '');
        setBody(r.post.body);
        setTags(r.post.tags);
      })
      .catch((e: Error) => setError(e.message));
  }, [id]);

  if (!post) return error ? <EmptyState icon="warning-circle" title="Post unavailable" message={error} /> : <Loading />;

  const max = post.format === 'blog' ? 20_000 : post.kind === 'dare' ? 300 : 2000;
  const needsText = (post.kind === 'text' && post.format !== 'audio') || post.kind === 'dare' || post.format === 'blog';

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const { post: saved } = await api<{ post: Post }>('PATCH', `/posts/${id}`, { title, body });
      announcePost({ type: 'changed', post: saved });
      if (tags !== post.tags) await api('PUT', `/posts/${id}/tags`, { tags: tags.map((x) => ({ snapname: x.user.snapname, isPrivate: x.isPrivate })) });
      goBack();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
      setSaving(false);
    }
  };

  return (
    <KeyboardScreen>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
          <Field label="Title (SnapTitle)" value={title} onChangeText={setTitle} maxLength={200} />
          <Field
            label={needsText ? 'Text' : 'Caption'}
            value={body}
            onChangeText={setBody}
            multiline
            maxLength={max}
            hint={`${body.length}/${max}`}
          />
          <TagPeople tags={tags} onChange={setTags} />
        </Column>
      </ScrollView>
      <StickyFooter>
        <ErrorBanner message={error} />
        <Button title="Save" onPress={save} loading={saving} disabled={needsText && !body.trim()} />
      </StickyFooter>
    </KeyboardScreen>
  );
}
