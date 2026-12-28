import { useState } from 'react';

import { Sheet } from '@/components/sheet';
import { AppText } from '@/components/ui';
import { post } from '@/lib/api';

export type Reportable = 'user' | 'post' | 'comment' | 'discussion' | 'discussion_reply' | 'story' | 'challenge' | 'contest_entry' | 'story_reply' | 'message';

/** The server puts "Harms a child" first in the team's list, see admin.ts. */
const REASONS = ['Harms a child', 'Nudity or sexual content', 'Bullying or hate', 'Violence or danger', 'Pretends to be someone else', 'Spam or fraud'];

/** Asks why, sends the report and says thank you. The same everywhere, so nothing serious ends up without a reason. */
export function ReportSheet({ visible, onClose, type, id, onDone }: { visible: boolean; onClose: () => void; type: Reportable; id: number; onDone?: () => void }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  const report = (reason: string) =>
    post('/reports', { targetType: type, targetId: id, reason }).then(
      () => {
        setState('done');
        onDone?.();
      },
      () => setState('failed'),
    );
  return (
    <>
      <Sheet
        visible={visible}
        onClose={onClose}
        title="What is wrong with it?"
        actions={REASONS.map((reason) => ({ label: reason, icon: 'flag' as const, onPress: () => report(reason) }))}
      />
      <Sheet visible={state !== 'idle'} onClose={() => setState('idle')} title={state === 'failed' ? 'The report was not sent' : 'Reported. Thank you.'}>
        <AppText color="textSecondary">
          {state === 'failed' ? 'Check your connection and try again.' : 'We’ll look at it. The other person isn’t told who reported. You can also block them on their profile.'}
        </AppText>
      </Sheet>
    </>
  );
}
