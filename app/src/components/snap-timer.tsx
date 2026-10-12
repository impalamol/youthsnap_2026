import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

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
      <Ionicons name="timer-outline" size={22} color={t.background} />
      <AppText style={{ color: t.background, flex: 1, fontWeight: '600' }}>
        {expired ? "Time's up! Take a break 🌿" : `SnapTimer: ${remaining}s left`}
      </AppText>
      <Button title="+10 min" small variant="primary" onPress={() => extendSnapTimer(10)} />
      <Button title="Stop" small variant="secondary" onPress={stopSnapTimer} />
    </View>
  );
}

const styles = StyleSheet.create({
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
