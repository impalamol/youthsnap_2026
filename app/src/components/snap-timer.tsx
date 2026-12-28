import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { Sheet } from '@/components/sheet';
import { AppText, Button, Checkbox, Chip } from '@/components/ui';
import { MaxContentWidth, Radius, Spacing, useTheme } from '@/constants/theme';
import { useSession } from '@/lib/session';

const DURATIONS = [10, 20, 30, 45, 60];

/** Sheet for choosing a SnapTimer. `visible` defaults to "the user ticked SnapTimer at login". */
export function SnapTimerSetup({ visible, onClose }: { visible?: boolean; onClose?: () => void }) {
  const { askSnapTimer, startSnapTimer, stopSnapTimer } = useSession();
  const [minutes, setMinutes] = useState(20);
  const [logout, setLogout] = useState(true);
  const close = onClose ?? stopSnapTimer;
  return (
    <Sheet visible={visible ?? askSnapTimer} onClose={close} title="⏱️ Set your SnapTimer">
      <AppText color="textSecondary">How long do you want to use YouthSnap right now?</AppText>
      <View style={styles.chips}>
        {DURATIONS.map((m) => (
          <Chip key={m} label={`${m} min`} selected={minutes === m} onPress={() => setMinutes(m)} />
        ))}
      </View>
      <Checkbox label="Log me out when time is up" value={logout} onChange={setLogout} />
      <View style={styles.actions}>
        <Button title="Skip" variant="secondary" onPress={close} style={{ flex: 1 }} />
        <Button
          title="Start timer"
          onPress={() => {
            startSnapTimer(minutes, logout);
            onClose?.();
          }}
          style={{ flex: 1 }}
        />
      </View>
    </Sheet>
  );
}

/** Live countdown for the header of a main screen; nothing while no SnapTimer runs. Tap for +10 min or stop. */
export function SnapTimerPill({ onVideo }: { onVideo?: boolean }) {
  const t = useTheme();
  const { snapTimer, extendSnapTimer, stopSnapTimer } = useSession();
  const [open, setOpen] = useState(false);
  if (!snapTimer) return null;
  const color = onVideo ? '#fff' : t.text;
  // A new key per end time, so a new or longer timer shows its right time at once.
  const left = (style: object) => <TimeLeft key={snapTimer.endsAt} endsAt={snapTimer.endsAt} style={style} />;
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="SnapTimer is running. Open to see the time left"
        style={[styles.pill, { backgroundColor: onVideo ? 'rgba(0,0,0,0.5)' : t.surfaceStrong }]}>
        <Icon name="timer" size={14} color={color} />
        {left({ ...pillText, color })}
      </Pressable>
      <Sheet
        visible={open}
        onClose={() => setOpen(false)}
        title="SnapTimer"
        actions={[
          { label: 'Add 10 minutes', icon: 'plus', onPress: () => extendSnapTimer(10) },
          { label: 'Stop SnapTimer', icon: 'x-circle', onPress: stopSnapTimer },
        ]}>
        {left(bigText)}
        <AppText variant="small" color="textSecondary" style={{ textAlign: 'center', marginBottom: Spacing.two }}>
          {snapTimer.logoutOnTimeout ? 'You will be logged out when time is up.' : 'We will remind you when time is up.'}
        </AppText>
      </Sheet>
    </>
  );
}

function TimeLeft({ endsAt, style }: { endsAt: number; style: object }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const seconds = Math.max(0, Math.ceil((endsAt - now) / 1000));
  return (
    <AppText style={style}>
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </AppText>
  );
}

// Digits of equal width, so the numbers don't shake every second.
const pillText = { fontSize: 12, lineHeight: 16, fontWeight: '700', fontVariant: ['tabular-nums'] };
const bigText = { fontSize: 40, lineHeight: 48, fontWeight: '700', fontVariant: ['tabular-nums'], textAlign: 'center' };

/** Appears in the final minute of a SnapTimer with Extend / Stop, and logs out at zero if asked to. */
export function SnapTimerBanner() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { snapTimer, extendSnapTimer, stopSnapTimer, signOut } = useSession();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!snapTimer) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [snapTimer]);

  const remaining = snapTimer ? Math.ceil((snapTimer.endsAt - now) / 1000) : Infinity;

  useEffect(() => {
    if (snapTimer?.logoutOnTimeout && remaining <= 0) void signOut();
  }, [snapTimer, remaining, signOut]);

  if (!snapTimer || remaining > 60) return null;
  const expired = remaining <= 0;

  return (
    <View style={[styles.banner, { top: insets.top + Spacing.two, backgroundColor: t.text }]} accessibilityRole="alert">
      <Icon name="timer" size={20} color={t.background} />
      <AppText style={{ color: t.background, flex: 1, fontWeight: '600' }}>
        {expired ? "Time's up! Take a break 🌿" : `SnapTimer: ${remaining}s left`}
      </AppText>
      <Button title="+10 min" small variant="primary" onPress={() => extendSnapTimer(10)} />
      <Button title="Stop" small variant="secondary" onPress={stopSnapTimer} />
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 26, paddingHorizontal: 9, borderRadius: Radius.pill },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, marginVertical: Spacing.three },
  actions: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.three },
  banner: {
    position: 'absolute',
    left: Spacing.three,
    right: Spacing.three,
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.lg,
    zIndex: 100,
    elevation: 8,
  },
});
