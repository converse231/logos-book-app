import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  FadeIn,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, INK, PALETTE, BORDER_WIDTH, BORDER_WIDTH_THICK, RADIUS } from '@/theme/tokens';
import { CENTER_COLUMN } from '@/theme/layout';
import { glide } from '@/theme/motion';
import { Confetti } from '@/components/shared/Confetti';
import { PressBlock } from '@/components/shared/PressBlock';
import { AppIcon } from '@/components/shared/AppIcon';
import { Bloom } from '@/components/shared/Bloom';
import { badgeLook, TIER_NAME, TIER_TINT } from '@/components/badges/badgeArt';
import { takePendingBadges } from '@/lib/badgeCelebration';
import type { Badge } from '@/services/types';

// Achievement unlocked.
//
// Pushed by session-complete for the badges a session earned, and by Home
// (lib/badgeCelebration) for any unlocked another way. Badges used to get one
// line at the foot of the session ticket, naming only the first of several.
//
// Each badge is ASSEMBLED rather than shown: the tier frame spins in, the
// painted subject drops into it, and as it lands there is a bloom of warm light,
// confetti in the tier's colour and a success haptic; then the number is stamped
// on and the name arrives. Several earned at once play one after another, the
// count in the kicker, NEXT between them.
//
//   0     frame turns in from -160deg, growing
//   380   subject falls into the frame from above, oversized
//   800   it lands: bloom, confetti, haptic
//   820   the numeral is stamped on
//   900   name, description, XP
//
// A tap before the landing skips to it; after, a tap moves on.
const T = { frame: 0, subject: 380, land: 800, stamp: 820, name: 900, desc: 990, xp: 1070, settled: 1150 };

export default function BadgeUnlocked() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();

  // Read once: the queue is handed over in memory and emptied as it is taken.
  const [queue] = useState<Badge[]>(() => takePendingBadges());
  const [index, setIndex] = useState(0);
  const [settled, setSettled] = useState(false);
  const [skipSignal, setSkipSignal] = useState(0);
  // Bumped on each landing; keys the Confetti so every badge gets its own burst.
  const [bursts, setBursts] = useState(0);

  useEffect(() => {
    // Opened with nothing to show (a cold deep link, a double push): leave.
    if (queue.length === 0) router.back();
  }, [queue, router]);

  if (queue.length === 0) return <View style={{ flex: 1 }} />;

  const badge = queue[index];
  const last = index >= queue.length - 1;
  const tier = badgeLook(badge).tier;

  const next = () => {
    if (last) {
      router.back();
      return;
    }
    Haptics.selectionAsync();
    setSettled(false);
    setIndex((i) => i + 1);
  };

  return (
    // Tap anywhere — but NOT an accessibility element, or its label would
    // replace the celebration it wraps. The CTA is the reachable way on.
    <Pressable
      style={[styles.root, { backgroundColor: t.bg }]}
      onPress={settled ? next : () => setSkipSignal((n) => n + 1)}
      accessible={false}
    >
      <Confetti
        key={bursts}
        fire={bursts > 0 && !reduce}
        particleCount={110}
        colors={[TIER_TINT[tier], PALETTE.gold, '#FFF7EC']}
      />

      <View style={[styles.center, { paddingTop: insets.top, paddingBottom: insets.bottom }]} pointerEvents="box-none">
        <Text style={[styles.kicker, { color: TIER_TINT[tier] }]}>
          {queue.length > 1 ? `ACHIEVEMENT ${index + 1} OF ${queue.length}` : 'ACHIEVEMENT UNLOCKED'}
        </Text>
        {/* Keyed by badge, so every value below starts fresh for the next one. */}
        <BadgeReveal
          key={badge.id}
          badge={badge}
          reduce={reduce}
          skipSignal={skipSignal}
          onLand={() => setBursts((n) => n + 1)}
          onSettled={() => setSettled(true)}
        />
      </View>

      {settled ? (
        <Animated.View
          entering={reduce ? undefined : FadeIn.duration(220)}
          style={[styles.footer, { paddingBottom: insets.bottom + 20 }]}
        >
          {/* PressBlock rather than PrimaryButton for the marigold fill: gold is
              the achievement colour, as lilac is the level's. */}
          <PressBlock
            onPress={next}
            emphasis="primary"
            radius={RADIUS.lg}
            accessibilityLabel={last ? 'Done' : 'Next achievement'}
            style={[styles.cta, { backgroundColor: PALETTE.gold, borderColor: t.border }]}
          >
            <Text style={styles.ctaText}>{last ? 'ONWARD' : 'NEXT'}</Text>
          </PressBlock>
        </Animated.View>
      ) : (
        <View style={[styles.footer, styles.footerHold, { paddingBottom: insets.bottom + 20 }]} />
      )}
    </Pressable>
  );
}

function BadgeReveal({
  badge,
  reduce,
  skipSignal,
  onLand,
  onSettled,
}: {
  badge: Badge;
  reduce: boolean;
  skipSignal: number;
  onLand: () => void;
  onSettled: () => void;
}) {
  const t = useTheme();
  const look = badgeLook(badge);
  const tint = TIER_TINT[look.tier];
  const SIZE = 220;

  const frame = useSharedValue(reduce ? 1 : 0);
  const subject = useSharedValue(reduce ? 1 : 0);
  const bloom = useSharedValue(0);
  const stamp = useSharedValue(reduce ? 1 : 0);
  const nameIn = useSharedValue(reduce ? 1 : 0);
  const descIn = useSharedValue(reduce ? 1 : 0);
  const xpIn = useSharedValue(reduce ? 1 : 0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const landedRef = useRef(false);
  const firstSkip = useRef(skipSignal);

  const announce = () =>
    AccessibilityInfo.announceForAccessibility(`Achievement unlocked: ${badge.name}. ${badge.description}`);

  const land = () => {
    if (landedRef.current) return;
    landedRef.current = true;
    bloom.value = withSequence(
      withTiming(1, { duration: 110, easing: Easing.out(Easing.quad) }),
      withTiming(0, { duration: 620, easing: Easing.in(Easing.quad) })
    );
    onLand();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    announce();
  };

  useEffect(() => {
    if (reduce) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      announce();
      onSettled();
      return;
    }
    frame.value = withDelay(T.frame, glide(1, 560));
    subject.value = withDelay(T.subject, withTiming(1, { duration: 420, easing: Easing.in(Easing.quad) }));
    stamp.value = withDelay(T.stamp, glide(1, 260));
    nameIn.value = withDelay(T.name, withTiming(1, { duration: 360 }));
    descIn.value = withDelay(T.desc, withTiming(1, { duration: 360 }));
    xpIn.value = withDelay(T.xp, withTiming(1, { duration: 360 }));
    const at = (ms: number, fn: () => void) => timers.current.push(setTimeout(fn, ms));
    at(T.land, land);
    at(T.settled, onSettled);
    return () => {
      timers.current.forEach(clearTimeout);
      timers.current = [];
    };
    // Per badge (this component is keyed by it), so mount-only is the intent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A tap before the landing: jump to it rather than throwing the moment away.
  useEffect(() => {
    if (skipSignal === firstSkip.current || reduce) return;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    frame.value = withTiming(1, { duration: 140 });
    subject.value = withTiming(1, { duration: 140 });
    stamp.value = withTiming(1, { duration: 140 });
    nameIn.value = withTiming(1, { duration: 140 });
    descIn.value = withTiming(1, { duration: 140 });
    xpIn.value = withTiming(1, { duration: 140 });
    land();
    onSettled();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skipSignal]);

  const frameStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, frame.value * 1.6),
    transform: [{ rotate: `${(1 - frame.value) * -160}deg` }, { scale: 0.45 + frame.value * 0.55 }],
  }));
  // Falls from above, oversized, and accelerates in: it is dropped into the frame.
  const subjectStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, subject.value * 3),
    transform: [{ translateY: (1 - subject.value) * -110 }, { scale: 1.35 - subject.value * 0.35 }],
  }));
  const bloomStyle = useAnimatedStyle(() => ({
    opacity: bloom.value * 0.7,
    transform: [{ scale: 0.7 + bloom.value * 0.45 }],
  }));
  // Stamped: lands from oversized, the way ink hits paper.
  const stampStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, stamp.value * 2),
    transform: [{ scale: 1.8 - stamp.value * 0.8 }],
  }));
  const rise = (v: { value: number }) => {
    'worklet';
    return { opacity: v.value, transform: [{ translateY: (1 - v.value) * 10 }] };
  };
  const nameStyle = useAnimatedStyle(() => rise(nameIn));
  const descStyle = useAnimatedStyle(() => rise(descIn));
  const xpStyle = useAnimatedStyle(() => rise(xpIn));

  const inner = SIZE * 0.6;

  return (
    <View style={styles.reveal}>
      <View style={{ width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' }} accessible={false}>
        <Animated.View style={[styles.bloom, bloomStyle]} pointerEvents="none">
          <Bloom tint={tint} />
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, frameStyle]}>
          <Image source={look.frame} style={StyleSheet.absoluteFill} contentFit="contain" transition={0} />
        </Animated.View>
        <Animated.View style={subjectStyle}>
          {look.subject ? (
            <Image source={look.subject} style={{ width: inner, height: inner }} contentFit="contain" transition={0} />
          ) : (
            <View style={[styles.fallback, { width: inner, height: inner, borderRadius: inner / 2, backgroundColor: t.bgSec }]}>
              <AppIcon name={badge.iconName as keyof typeof Ionicons.glyphMap} tint="ink" size={inner * 0.5} color={t.text} />
            </View>
          )}
        </Animated.View>
        {look.numeral ? (
          <Animated.View style={[styles.stamp, { backgroundColor: t.bgSec, borderColor: t.border }, stampStyle]}>
            <Text style={[styles.stampText, { color: t.text }]} allowFontScaling={false}>
              {look.numeral}
            </Text>
          </Animated.View>
        ) : null}
      </View>

      <Animated.View style={nameStyle}>
        <Text style={[styles.name, { color: t.text }]} accessibilityRole="header">
          {badge.name}
        </Text>
      </Animated.View>
      <Animated.View style={descStyle}>
        <Text style={[styles.desc, { color: t.textSec }]}>{badge.description}</Text>
      </Animated.View>
      <Animated.View style={[styles.xpRow, xpStyle]}>
        <Text style={[styles.tierName, { color: tint }]}>{TIER_NAME[look.tier].toUpperCase()}</Text>
        {badge.xpReward > 0 ? <Text style={[styles.xp, { color: t.gold }]}>+{badge.xpReward} XP</Text> : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  kicker: { fontFamily: FONTS.monoBold, fontSize: 12, letterSpacing: 3, textAlign: 'center', marginBottom: 14 },
  reveal: { alignItems: 'center' },
  // Larger than the medallion so the light fades out before any edge.
  bloom: { position: 'absolute', width: 360, height: 360 },
  fallback: { alignItems: 'center', justifyContent: 'center' },
  stamp: {
    position: 'absolute',
    bottom: 2,
    minWidth: 64,
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderWidth: BORDER_WIDTH,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
  },
  stampText: { fontFamily: FONTS.monoBold, fontSize: 22, fontVariant: ['tabular-nums'], includeFontPadding: false },
  name: { fontFamily: FONTS.serifBold, fontSize: 34, lineHeight: 40, textAlign: 'center', marginTop: 18 },
  desc: { fontFamily: FONTS.serifMedium, fontSize: 17, lineHeight: 24, textAlign: 'center', marginTop: 8, maxWidth: 320 },
  xpRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14 },
  tierName: { fontFamily: FONTS.monoBold, fontSize: 12, letterSpacing: 2.4 },
  xp: { fontFamily: FONTS.monoBold, fontSize: 15, fontVariant: ['tabular-nums'] },
  footer: { ...CENTER_COLUMN, paddingHorizontal: 24 },
  // Holds the button's height before it appears, so nothing above moves.
  footerHold: { height: 52 + 20 },
  cta: { minHeight: 52, borderRadius: RADIUS.lg, borderWidth: BORDER_WIDTH_THICK, alignItems: 'center', justifyContent: 'center' },
  ctaText: { fontFamily: FONTS.uiBold, fontSize: 15, letterSpacing: 1, color: INK },
});
