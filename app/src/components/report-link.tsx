import { useState } from 'react';
import { Pressable } from 'react-native';

import { AppText } from '@/components/ui';
import { post } from '@/lib/api';

/** Small "Report" link for comments, discussions and replies. */
export function ReportLink({ type, id }: { type: 'comment' | 'discussion' | 'discussion_reply' | 'contest_entry' | 'story_reply'; id: number }) {
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'failed'>('idle');
  const report = async () => {
    setState('sending');
    try {
      await post('/reports', { targetType: type, targetId: id, reason: `Reported ${type.replace('_', ' ')}` });
      setState('done');
    } catch {
      setState('failed');
    }
  };
  return (
    <Pressable onPress={report} disabled={state === 'sending' || state === 'done'} hitSlop={6} accessibilityRole="button">
      <AppText variant="caption">{state === 'done' ? 'Reported. Thank you.' : state === 'failed' ? 'Not sent. Try again' : 'Report'}</AppText>
    </Pressable>
  );
}
