import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import { Icon, type IconName } from '@/components/icon';
import { Rise, useCountUp } from '@/components/motion';
import { AppText, Avatar } from '@/components/ui';
import { FeedCard, Spacing, useTheme } from '@/constants/theme';
import { displayName, rupees, timeAgo } from '@/lib/format';
import type { Wallet, WalletEntry } from '@/lib/types';

const FACE = 46;

/** The balance on a blue card, the people who sent money on its edge, the latest line and the way to take money out. */
export function EarningCard({ wallet: w }: { wallet: Wallet }) {
  const t = useTheme();
  const balance = useCountUp(w.balance);
  const canWithdraw = !w.withdrawalsOff && w.isAdult && !w.waiting && w.balance >= w.rules.min;
  return (
    <View style={[styles.card, { backgroundColor: t.surface }]}>
      <View style={[styles.panel, w.people.length > 0 && { paddingBottom: FACE / 2 + 18 }]}>
        <Light />
        <AppText variant="small" style={styles.soft}>Your balance</AppText>
        <AppText style={styles.amount} numberOfLines={1} adjustsFontSizeToFit accessibilityLabel={rupees(w.balance)}>{rupees(balance)}</AppText>
        <View style={styles.sums}>
          <Sum icon="hand-heart" label="From people" paise={w.gifts} />
          <View style={styles.line} />
          <Sum icon="gift" label="Rewards" paise={w.rewards} />
        </View>
      </View>
      {w.people.length > 0 && (
        <View style={styles.faces}>
          {w.people.map((p, i) => (
            <Rise key={p.snapname} i={i + 1}>
              <Pressable
                onPress={() => router.push({ pathname: '/user/[snapname]', params: { snapname: p.snapname } })}
                accessibilityRole="link"
                accessibilityLabel={`${displayName(p)} sent you money`}
                style={[styles.face, { backgroundColor: t.surface }]}>
                <Avatar user={p} size={FACE} />
              </Pressable>
            </Rise>
          ))}
        </View>
      )}
      {w.last && (
        <View style={[styles.last, { backgroundColor: t.surfaceSoft }]}>
          <EntryRow entry={w.last} />
        </View>
      )}
      <Pressable
        onPress={() => router.push('/withdraw')}
        disabled={!canWithdraw}
        accessibilityRole="button"
        accessibilityState={{ disabled: !canWithdraw }}
        style={({ pressed }) => [styles.button, { backgroundColor: t.text, opacity: canWithdraw ? (pressed ? 0.8 : 1) : 0.35 }]}>
        <AppText style={{ color: t.surface, fontWeight: '700' }}>Withdraw</AppText>
        <Icon name="arrow-up" size={18} weight="bold" color={t.surface} />
      </Pressable>
      <AppText variant="caption" style={{ textAlign: 'center', paddingHorizontal: Spacing.two }}>
        {w.waiting
          ? `${rupees(w.waiting.payout)} is on its way to ${w.waiting.to}`
          : !w.isAdult
            ? 'You can earn and withdraw money from the age of 18.'
            : w.withdrawalsOff
            ? 'You can withdraw after the first test of YouthSnap. Your balance is kept.'
            : w.balance < w.rules.min
              ? `You can withdraw once you have ${rupees(w.rules.min)}.`
              : `${w.rules.feePercent}% platform fee + GST is taken off when you withdraw.`}
      </AppText>
    </View>
  );
}

function Sum({ icon, label, paise }: { icon: IconName; label: string; paise: number }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <View style={styles.sumLabel}>
        <Icon name={icon} size={14} color="rgba(255,255,255,0.85)" />
        <AppText variant="caption" style={styles.soft}>{label}</AppText>
      </View>
      <AppText style={styles.sum} numberOfLines={1} adjustsFontSizeToFit>{rupees(paise)}</AppText>
    </View>
  );
}

/** Soft light and two waves on the blue. */
function Light() {
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id="earn-base" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#2F93F5" />
          <Stop offset="1" stopColor="#0957B0" />
        </LinearGradient>
        <RadialGradient id="earn-light" cx={92} cy={0} rx={70} ry={85} gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#BFE3FF" stopOpacity={0.75} />
          <Stop offset="1" stopColor="#BFE3FF" stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width={100} height={100} fill="url(#earn-base)" />
      <Rect width={100} height={100} fill="url(#earn-light)" />
      <Path d="M0 70 C 25 52, 45 88, 70 68 S 95 56, 100 62 V 100 H 0 Z" fill="#fff" fillOpacity={0.06} />
      <Path d="M0 86 C 30 70, 55 98, 100 78 V 100 H 0 Z" fill="#fff" fillOpacity={0.07} />
    </Svg>
  );
}

const KIND: Record<WalletEntry['kind'], { icon: IconName; title: string }> = {
  gift: { icon: 'hand-heart', title: 'Gift' },
  reward: { icon: 'gift', title: 'Reward' },
  withdrawal: { icon: 'arrow-up', title: 'Withdrawal' },
  returned: { icon: 'arrow-down', title: 'Withdrawal returned' },
};

/** One line of the earnings: what it was, when, and how much. */
export function EntryRow({ entry: e }: { entry: WalletEntry }) {
  const t = useTheme();
  const kind = KIND[e.kind];
  const title = e.kind === 'gift' && e.from ? displayName(e.from) : e.kind === 'reward' && e.note ? e.note : kind.title;
  return (
    <View style={styles.entry}>
      {e.from ? (
        <Avatar user={e.from} size={42} />
      ) : (
        <View style={[styles.entryIcon, { backgroundColor: t.surfaceStrong }]}>
          <Icon name={kind.icon} size={20} color={t.text} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <AppText variant="label" numberOfLines={1}>{title}</AppText>
        <AppText variant="caption" numberOfLines={1}>{[title === kind.title ? null : kind.title, timeAgo(e.createdAt)].filter(Boolean).join(' · ')}</AppText>
      </View>
      <AppText style={{ fontWeight: '700', color: e.amount > 0 ? t.success : t.text }}>{`${e.amount > 0 ? '+' : ''}${rupees(e.amount)}`}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: FeedCard.edge, paddingBottom: 16, borderRadius: FeedCard.corner + FeedCard.edge, gap: 12 },
  panel: { borderRadius: FeedCard.corner, padding: 20, gap: 4, overflow: 'hidden', backgroundColor: '#0B76E0' },
  soft: { color: 'rgba(255,255,255,0.88)' },
  amount: { color: '#fff', fontSize: 36, lineHeight: 46, fontWeight: '700' },
  sums: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 12 },
  sumLabel: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  sum: { color: '#fff', fontWeight: '700' },
  line: { width: 1, height: 32, backgroundColor: 'rgba(255,255,255,0.3)' },
  faces: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: -(FACE / 2 + 16) },
  face: { padding: 3, borderRadius: FACE * 0.34 + 3 },
  last: { marginHorizontal: 6, padding: 12, borderRadius: FeedCard.corner },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  entryIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: 25, marginHorizontal: 6 },
});
