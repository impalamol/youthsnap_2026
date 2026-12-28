import { useState } from 'react';
import { Pressable } from 'react-native';

import { ReportSheet, type Reportable } from '@/components/report-sheet';
import { AppText } from '@/components/ui';

/** Small "Report" link for comments, discussions and replies. */
export function ReportLink({ type, id }: { type: Reportable; id: number }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  return (
    <>
      <Pressable onPress={() => setOpen(true)} disabled={done} hitSlop={6} accessibilityRole="button">
        <AppText variant="caption">{done ? 'Reported' : 'Report'}</AppText>
      </Pressable>
      <ReportSheet visible={open} onClose={() => setOpen(false)} type={type} id={id} onDone={() => setDone(true)} />
    </>
  );
}
