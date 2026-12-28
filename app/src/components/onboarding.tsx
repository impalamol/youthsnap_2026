import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BackHandler, Pressable, StyleSheet, View } from 'react-native';
import Animated, { interpolate, interpolateColor, useAnimatedScrollHandler, useAnimatedStyle, useReducedMotion, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, ClipPath, Defs, G, Path, Rect } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { Icon } from '@/components/icon';
import { Logo } from '@/components/logo';
import { Rise } from '@/components/motion';
import { FollowHearts, SnapStarMark } from '@/components/person-name';
import { AppText, Button } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';

const INK = '#101214';
const BLUE = '#0B76E0';

/** Drawings are made on a square of this size and scaled to the phone. */
const BOARD = 300;

const PAGES = [
  { title: 'Share your moments', text: 'Post photos, scenes, stories and poems, for your friends or for everyone.', Scene: MomentsScene },
  { title: 'Find your people', text: 'Follow friends, chat and join discussions, in the language you like.', Scene: PeopleScene },
  { title: 'Get noticed', text: 'Stay active and grow. You could be in the FameBox or become a SnapStar.', Scene: FameScene },
];
const LAST = PAGES.length - 1;

/** Three pages for someone who opens YouthSnap for the first time. */
export function Onboarding({ onDone }: { onDone: (next: 'signup' | 'login') => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const scroller = useRef<Animated.ScrollView>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [page, setPage] = useState(0);
  const at = useSharedValue(0); // 0 to 2, also in between while swiping
  const { width } = size;

  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      if (!width) return;
      const next = e.contentOffset.x / width;
      if (Math.round(next) !== Math.round(at.get())) scheduleOnRN(setPage, Math.min(LAST, Math.max(0, Math.round(next))));
      at.set(next);
    },
  });
  const go = (i: number) => scroller.current?.scrollTo({ x: i * width, animated: true });

  // The phone's back button goes one page back first.
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (page === 0) return false;
      scroller.current?.scrollTo({ x: (page - 1) * width, animated: true });
      return true;
    });
    return () => back.remove();
  }, [page, width]);

  const last = page === LAST;
  const board = Math.min(width * 0.86, size.height * 0.62, 380);
  return (
    <View style={{ flex: 1, backgroundColor: t.surface, paddingTop: insets.top, paddingBottom: insets.bottom + Spacing.two }}>
      <View style={styles.top}>
        <Logo height={26} />
        {!last && (
          <Pressable onPress={() => onDone('login')} hitSlop={12} accessibilityRole="link" accessibilityLabel="Skip the introduction" style={styles.skip}>
            <AppText style={{ color: t.textSecondary, fontWeight: '600' }}>Skip</AppText>
          </Pressable>
        )}
      </View>

      <Animated.ScrollView
        ref={scroller}
        horizontal
        pagingEnabled
        bounces={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={onScroll}
        onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
        style={{ flex: 1 }}>
        {width > 0 &&
          PAGES.map(({ title, text, Scene }, i) => (
            <View key={title} style={{ width, height: size.height }} aria-hidden={i !== page} importantForAccessibility={i === page ? 'auto' : 'no-hide-descendants'}>
              <View style={styles.scene} aria-hidden importantForAccessibility="no-hide-descendants">
                <View style={{ width: board, height: board }}>
                  <View style={[styles.board, { transform: [{ scale: board / BOARD }] }]}>
                    <Scene at={at} i={i} />
                  </View>
                </View>
              </View>
              <View style={styles.words}>
                <AppText accessibilityRole="header" style={styles.title}>{title}</AppText>
                <AppText color="textSecondary" style={styles.text}>{text}</AppText>
              </View>
            </View>
          ))}
      </Animated.ScrollView>

      <View style={styles.bottom}>
        <View style={styles.dots} accessible accessibilityLabel={`Page ${page + 1} of ${PAGES.length}`}>
          {PAGES.map((p, i) => (
            <Dot key={p.title} at={at} i={i} on={t.primary} off={t.surfaceStrong} />
          ))}
        </View>
        <Button title={last ? 'Create account' : 'Next'} onPress={() => (last ? onDone('signup') : go(page + 1))} />
        {/* Keeps its place on the first pages, so nothing jumps. */}
        <View style={{ opacity: last ? 1 : 0 }} pointerEvents={last ? 'auto' : 'none'} aria-hidden={!last} importantForAccessibility={last ? 'auto' : 'no-hide-descendants'}>
          <Button title="I already have an account" variant="ghost" onPress={() => onDone('login')} />
        </View>
      </View>
    </View>
  );
}

function Dot({ at, i, on, off }: { at: SharedValue<number>; i: number; on: string; off: string }) {
  const style = useAnimatedStyle(() => {
    const near = Math.max(0, 1 - Math.abs(at.get() - i));
    return { width: 8 + near * 18, backgroundColor: interpolateColor(near, [0, 1], [off, on]) };
  });
  return <Animated.View style={[styles.dot, style]} />;
}

interface SceneProps {
  at: SharedValue<number>;
  i: number;
}

/** One piece of a drawing. While swiping, pieces with more `depth` move further, so they seem closer. */
function Piece({ at, i, depth, x, y, turn = 0, order, children }: SceneProps & { depth: number; x: number; y: number; turn?: number; order: number; children: ReactNode }) {
  const still = useReducedMotion();
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: still ? 0 : interpolate(at.get(), [i - 1, i, i + 1], [depth, 0, -depth]) }, { rotate: `${turn}deg` }],
  }));
  return (
    <Animated.View style={[{ position: 'absolute', left: x, top: y }, style]}>
      <Rise i={i === 0 ? order : 0}>{children}</Rise>
    </Animated.View>
  );
}

/** The large shapes are the coloured insides of the letters y, o and h of the logo. */
function Letter({ d, color, box }: { d: string; color: string; box: string }) {
  return (
    <Svg width={BOARD} height={BOARD} viewBox={box} style={StyleSheet.absoluteFill}>
      <Path d={d} fill={color} stroke={color} strokeWidth={1.6} strokeLinejoin="round" />
    </Svg>
  );
}

function MomentsScene(p: SceneProps) {
  return (
    <>
      <Letter d="M27 25.95H8L17.2432 52.95H19.2973L27 25.95Z" color="#BAF4D7" box="3 24.700 29 29" />
      <Piece {...p} depth={50} x={76} y={34} turn={-5} order={1}>
        <View style={[styles.card, styles.photoCard]}>
          <View style={styles.row}>
            <View style={[styles.face, { backgroundColor: '#F4C0BD' }]}>
              <Icon name="user" size={14} color={INK} />
            </View>
            <View style={{ gap: 5 }}>
              <View style={[styles.line, { width: 58 }]} />
              <View style={[styles.line, { width: 36, opacity: 0.5 }]} />
            </View>
          </View>
          <Hills />
        </View>
      </Piece>
      <Piece {...p} depth={120} x={30} y={176} turn={8} order={2}>
        <View style={[styles.card, styles.pill]}>
          <Icon name="heart-fill" size={24} color={BLUE} />
          <AppText style={styles.pillText}>248</AppText>
        </View>
      </Piece>
      <Piece {...p} depth={150} x={212} y={66} turn={10} order={3}>
        <View style={[styles.square, { backgroundColor: BLUE }]}>
          <Icon name="film-slate" size={28} color="#fff" />
        </View>
      </Piece>
    </>
  );
}

function Hills() {
  return (
    <Svg width={138} height={126} viewBox="0 0 138 126">
      <Defs>
        <ClipPath id="photo">
          <Rect width={138} height={126} rx={14} />
        </ClipPath>
      </Defs>
      <G clipPath="url(#photo)">
        <Rect width={138} height={126} fill="#DAE0F7" />
        <Circle cx={92} cy={50} r={22} fill="#F4ECB1" />
        <Path d="M0 92 34 54l24 26 26-34 54 58v22H0z" fill="#7DB4EE" />
        <Path d="M0 104c30-16 58-12 82-2s40 6 56-2v26H0z" fill={INK} />
      </G>
    </Svg>
  );
}

function PeopleScene(p: SceneProps) {
  return (
    <>
      <Letter d="M52.0416 29H50.9583C43.7786 29 37.9583 34.8203 37.9583 42C37.9583 49.1797 43.7786 55 50.9583 55H52.0416C59.2213 55 65.0416 49.1797 65.0416 42C65.0416 34.8203 59.2213 29 52.0416 29Z" color="#EAE0F3" box="36.500 27 30 30" />
      <Piece {...p} depth={50} x={34} y={62} turn={-3} order={0}>
        <Bubble text="Hi! 👋" />
      </Piece>
      <Piece {...p} depth={110} x={138} y={118} turn={3} order={0}>
        <Bubble text="नमस्कार!" mine />
      </Piece>
      <Piece {...p} depth={70} x={48} y={178} turn={-2} order={0}>
        <Bubble text="வணக்கம்!" />
      </Piece>
      <Piece {...p} depth={150} x={196} y={36} turn={8} order={0}>
        <View style={[styles.card, styles.hearts]}>
          <FollowHearts following followed="female" follower="male" gap="#fff" size={48} />
        </View>
      </Piece>
    </>
  );
}

function Bubble({ text, mine }: { text: string; mine?: boolean }) {
  return (
    <View style={[styles.card, styles.bubble, mine ? { backgroundColor: BLUE, borderBottomRightRadius: 6 } : { borderBottomLeftRadius: 6 }]}>
      <AppText style={[styles.bubbleText, { color: mine ? '#fff' : INK }]}>{text}</AppText>
    </View>
  );
}

function FameScene(p: SceneProps) {
  return (
    <>
      <Letter d="M128 38.5C128 33.8056 131.806 30 136.5 30C141.194 30 145 33.8056 145 38.5V58H128V38.5Z" color="#F4ECB1" box="121.500 29 30 30" />
      <Piece {...p} depth={50} x={92} y={66} order={0}>
        <View style={styles.frame}>
          <Svg width={104} height={150} viewBox="0 0 104 150">
            <Defs>
              <ClipPath id="portrait">
                <Rect width={104} height={150} rx={16} />
              </ClipPath>
            </Defs>
            <G clipPath="url(#portrait)">
              <Rect width={104} height={150} fill="#DAE0F7" />
              <Path d="M24 76c-4-36 8-54 28-54s32 18 28 54c-1 14 2 26 6 36H18c4-10 7-22 6-36z" fill={INK} />
              <Path d="M6 156c0-32 18-44 46-44s46 12 46 44z" fill={BLUE} />
              <Path d="M43 92h18v20c0 6-4 10-9 10s-9-4-9-10z" fill="#E3A988" />
              <Rect x={34} y={42} width={36} height={56} rx={18} fill="#F3CDAD" />
              <Path d="M32 66c2-20 12-26 22-30 8 6 16 14 18 30 6-20-2-38-20-38S26 46 32 66z" fill={INK} />
            </G>
          </Svg>
        </View>
      </Piece>
      <Piece {...p} depth={130} x={178} y={46} turn={10} order={0}>
        <SnapStarMark size={52} />
      </Piece>
      <Piece {...p} depth={150} x={38} y={196} turn={-7} order={0}>
        <View style={[styles.card, styles.pill]}>
          <Icon name="user-plus" size={22} color={BLUE} />
          <AppText style={styles.pillText}>+120</AppText>
        </View>
      </Piece>
    </>
  );
}

const styles = StyleSheet.create({
  top: { height: 52, paddingHorizontal: Spacing.four, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  skip: { minHeight: 44, justifyContent: 'center' },
  scene: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  board: { width: BOARD, height: BOARD, transformOrigin: 'top left' },
  words: { paddingHorizontal: Spacing.four, paddingTop: Spacing.three, gap: Spacing.two, minHeight: 116, width: '100%', maxWidth: 440, alignSelf: 'center' },
  title: { fontSize: 26, lineHeight: 32, fontWeight: '700' },
  text: { fontSize: 15, lineHeight: 22 },
  bottom: { paddingHorizontal: Spacing.four, gap: Spacing.two, width: '100%', maxWidth: 440, alignSelf: 'center' },
  dots: { flexDirection: 'row', gap: 6, marginBottom: Spacing.three, alignSelf: 'flex-start' },
  dot: { height: 8, borderRadius: 4 },
  // The drawings look the same in dark mode, so their colours are fixed.
  card: { backgroundColor: '#fff', boxShadow: '0 6px 18px rgba(16,18,20,0.14)' },
  photoCard: { padding: 9, gap: 9, borderRadius: 22 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  face: { width: 28, height: 28, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  line: { height: 6, borderRadius: 3, backgroundColor: '#C9D0D8' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 46, paddingHorizontal: 15, borderRadius: 23 },
  pillText: { color: INK, fontSize: 17, lineHeight: 22, fontWeight: '700' },
  square: { width: 54, height: 54, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  bubble: { paddingHorizontal: 18, paddingVertical: 12, borderRadius: 24 },
  bubbleText: { fontSize: 20, lineHeight: 28, fontWeight: '600' },
  hearts: { width: 72, height: 72, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  frame: { padding: 7, borderRadius: 23, backgroundColor: '#fff', boxShadow: '0 6px 18px rgba(16,18,20,0.18)' },
});
