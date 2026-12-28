import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Sheet } from '@/components/sheet';
import { SnapTimerSetup } from '@/components/snap-timer';
import { AppText } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { get } from '@/lib/api';
import { CLIPS, clips } from '@/lib/names';
import { useSession } from '@/lib/session';

interface Seen {
  today: number;
  week: number;
}

/** How many reels you watched today, live on the Reels screen. `seen` counts the ones since the screen opened. */
export function ReelCounter({ seen }: { seen: number }) {
  const { snapTimer } = useSession();
  // What the server had counted when the screen opened.
  const [before, setBefore] = useState<Seen | null>(null);
  const [open, setOpen] = useState(false);
  const [timer, setTimer] = useState(false);

  useEffect(() => {
    get<Seen>('/insights/reels-seen').then(setBefore).catch(() => {});
  }, []);

  if (!before) return null;
  const today = before.today + seen;
  const week = before.week + seen;
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`${today} ${clips} watched today`}
        style={styles.pill}>
        <Icon name="eye" size={14} color="#fff" />
        <AppText style={styles.text}>{today} today</AppText>
      </Pressable>
      <Sheet
        visible={open}
        onClose={() => setOpen(false)}
        title={`${CLIPS} you watched`}
        actions={snapTimer ? [] : [{ label: 'Start a SnapTimer', icon: 'timer', onPress: () => setTimer(true) }]}>
        <View style={styles.numbers}>
          <Total value={today} label="Today" />
          <Total value={week} label="Last 7 days" />
        </View>
        <AppText variant="small" color="textSecondary" style={{ textAlign: 'center', marginBottom: Spacing.two }}>
          Only you can see this.
        </AppText>
      </Sheet>
      <SnapTimerSetup visible={timer} onClose={() => setTimer(false)} />
    </>
  );
}

function Total({ value, label }: { value: number; label: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <AppText style={styles.big}>{value}</AppText>
      <AppText variant="caption">{label}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 26, paddingHorizontal: 9, borderRadius: Radius.pill, backgroundColor: 'rgba(0,0,0,0.5)' },
  text: { color: '#fff', fontSize: 12, lineHeight: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  numbers: { flexDirection: 'row', marginVertical: Spacing.three },
  big: { fontSize: 36, lineHeight: 44, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
