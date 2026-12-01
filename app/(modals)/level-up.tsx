import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
  useReducedMotion,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, PALETTE, INK, BORDER_WIDTH, BORDER_WIDTH_THICK, RADIUS } from '@/theme/tokens';
import { CENTER_COLUMN } from '@/theme/layout';
import { glide, DURATION, HERO_FROM } from '@/theme/motion';
import { Confetti } from '@/components/shared/Confetti';
import { PressBlock } from '@/components/shared/PressBlock';
import { Q } from '@/components/shared/Q';

// Level-up celebration (blueprint Section 5).
//
// Pushed by session-complete when complete_session reports a crossed boundary,
// and by Home (lib/levelCelebration) for every level-up that happened anywhere
// else: a check-in, an offline sync.
//
// It used to open on its payoff: confetti on mount, Q springing in, the title
// fading up. With nothing building toward it, it read as a screen, not a moment.
// Now it is a charge and a release:
//
//   0      the XP bar is shown nearly full and FILLS, accelerating
//   650    it tops out: flash, heavy haptic, the level number rolls over
//          (from -> to), confetti fires
//   760    Q springs in holding the scroll
//   1000   the new title is STAMPED in, oversized and settling, success haptic
//
// A tap before the stamp jumps to the end instead of closing, so an eager thumb
// never throws the moment away; after it, a tap closes.
const T = { fill: 650, roll: 650, q: 760, stamp: 1000, blurb: 1240, settled: 1300 };

export default function LevelUp() {
  const params = useLocalSearchParams<{ level?: string; name?: string; from?: string }>();
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();

  const level = params.level ? parseInt(params.level, 10) || 0 : 0;
  const fromRaw = params.from ? parseInt(params.from, 10) : NaN;
  const from = Number.isFinite(fromRaw) && fromRaw < level ? fromRaw : Math.max(0, level - 1);
  const name = params.name ?? 'New level';

  const fill = useSharedValue(reduce ? 1 : 0.72);
  const flash = useSharedValue(0);
  const roll = useSharedValue(reduce ? 1 : 0);
  const q = useSharedValue(reduce ? 1 : HERO_FROM);
  const stamp = useSharedValue(reduce ? 1 : 0);
  const blurb = useSharedValue(reduce ? 1 : 0);
  const [confetti, setConfetti] = useState(false);
  const [settled, setSettled] = useState(reduce);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    if (reduce) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      AccessibilityInfo.announceForAccessibility(`Level ${level}. You are now ${name}.`);
      return;
    }
    // Accelerating, not easing out: a bar that slows as it fills reads as
    // struggling, one that speeds up reads as charging.
    fill.value = withTiming(1, { duration: T.fill, easing: Easing.in(Easing.cubic) });
    flash.value = withDelay(
      T.roll,
      withSequence(withTiming(1, { duration: 80 }), withTiming(0, { duration: 340, easing: Easing.out(Easing.quad) }))
    );
    roll.value = withDelay(T.roll, glide(1, DURATION.base));
    q.value = withDelay(T.q, glide(1, DURATION.hero));
    stamp.value = withDelay(T.stamp, glide(1, DURATION.base));
    blurb.value = withDelay(T.blurb, withTiming(1, { duration: 380 }));

    const at = (ms: number, fn: () => void) => timers.current.push(setTimeout(fn, ms));
    at(T.roll, () => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      setConfetti(true);
    });
    at(T.stamp + 180, () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      AccessibilityInfo.announceForAccessibility(`Level ${level}. You are now ${name}.`);
    });
    at(T.settled, () => setSettled(true));
    return () => {
      timers.current.forEach(clearTimeout);
      timers.current = [];
    };
  }, [reduce, level, name, fill, flash, roll, q, stamp, blurb]);

  const skip = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    fill.value = 1;
    flash.value = 0;
    roll.value = 1;
    q.value = withTiming(1, { duration: 160 });
    stamp.value = withTiming(1, { duration: 160 });
    blurb.value = withTiming(1, { duration: 160 });
    setConfetti(true);
    setSettled(true);
  };

  const close = () => router.back();

  // scaleX from the left edge, not width: transform skips layout every frame, and a
  // percentage string in an animated style is a Fabric precision-crash risk.
  const fillStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: fill.value }] }));
  const flashStyle = useAnimatedStyle(() => ({ opacity: flash.value }));
  // The old number leaves upward as the new one rises into its place.
  const oldNumStyle = useAnimatedStyle(() => ({
    opacity: 1 - roll.value,
    transform: [{ translateY: -roll.value * 30 }],
  }));
  const newNumStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, roll.value * 1.6),
    transform: [{ translateY: (1 - roll.value) * 30 }, { scale: 0.8 + roll.value * 0.2 }],
  }));
  const qStyle = useAnimatedStyle(() => ({
    opacity: Math.max(0, Math.min(1, (q.value - HERO_FROM) / (1 - HERO_FROM))),
    transform: [{ scale: q.value }],
  }));
  // Stamped: lands from oversized, the way ink hits paper.
  const stampStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, stamp.value * 2),
    transform: [{ scale: 1.4 - stamp.value * 0.4 }, { rotate: `${(1 - stamp.value) * -4}deg` }],
  }));
  const blurbStyle = useAnimatedStyle(() => ({
    opacity: blurb.value,
    transform: [{ translateY: (1 - blurb.value) * 8 }],
  }));

  return (
    // Tap anywhere — but NOT an accessibility element. As a labelled button it
    // replaced its children's text, so VoiceOver announced only "Continue,
    // button" and never read the celebration. The CTA is the reachable way out.
    <Pressable style={[styles.root, { backgroundColor: t.bg }]} onPress={settled ? close : skip} accessible={false}>
      <Confetti fire={confetti && !reduce} particleCount={160} />

      <View style={[styles.center, { paddingTop: insets.top, paddingBottom: insets.bottom }]} pointerEvents="box-none">
        <View style={styles.levelRow} accessible accessibilityLabel={`Level ${level}`}>
          <Text style={[styles.kicker, { color: t.level }]}>LEVEL</Text>
          <View style={styles.numWindow}>
            {from > 0 ? (
              <Animated.Text style={[styles.num, { color: t.textTer }, oldNumStyle]}>{from}</Animated.Text>
            ) : null}
            <Animated.Text style={[styles.num, { color: t.level }, newNumStyle]}>{level}</Animated.Text>
          </View>
        </View>

        <View style={[styles.bar, { backgroundColor: t.bgTer, borderColor: t.border }]}>
          <Animated.View style={[styles.barFill, fillStyle]} />
          <Animated.View style={[styles.barFlash, flashStyle]} />
        </View>

        <Animated.View style={[styles.hero, qStyle]}>
          <Q expression="levelup" size={216} sparkle={!reduce} />
        </Animated.View>

        <Animated.View style={stampStyle}>
          <Text style={[styles.name, { color: t.level }]}>{name}</Text>
        </Animated.View>

        <Animated.View style={blurbStyle}>
          <Text style={[styles.blurb, { color: t.textSec }]}>
            A new title is yours. It goes on your profile, your cards and every review you write.
          </Text>
        </Animated.View>
      </View>

      <Animated.View
        entering={reduce ? undefined : FadeIn.delay(T.settled + 150)}
        // Invisible until settled: a tap here before then falls through to skip.
        pointerEvents={settled ? 'auto' : 'none'}
        style={[styles.footer, { paddingBottom: insets.bottom + 20 }]}
      >
        {/* PressBlock rather than PrimaryButton only for the lilac fill — lilac is the
            level-up colour. Height, border and radius match PrimaryButton. */}
        <PressBlock
          onPress={close}
          emphasis="primary"
          radius={RADIUS.lg}
          accessibilityLabel="Onward"
          style={[styles.cta, { backgroundColor: PALETTE.level, borderColor: t.border }]}
        >
          <Text style={styles.ctaText}>ONWARD</Text>
        </PressBlock>
      </Animated.View>
    </Pressable>
  );
}

const NUM = 34;

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  levelRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  kicker: { fontFamily: FONTS.monoBold, fontSize: 13, letterSpacing: 3 },
  // A fixed window, so the rolling digits travel through it without moving the row.
  numWindow: { height: NUM + 6, minWidth: NUM * 1.4, justifyContent: 'center', overflow: 'hidden' },
  num: {
    position: 'absolute', left: 0, right: 0, textAlign: 'center',
    fontFamily: FONTS.monoBold, fontSize: NUM, lineHeight: NUM + 6, fontVariant: ['tabular-nums'],
  },
  bar: {
    width: '78%', maxWidth: 300, height: 14, marginTop: 10, borderRadius: RADIUS.full,
    borderWidth: BORDER_WIDTH, overflow: 'hidden',
  },
  barFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, transformOrigin: 'left', backgroundColor: PALETTE.level },
  barFlash: { ...StyleSheet.absoluteFill, backgroundColor: '#FFFFFF' },
  hero: { alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  name: { fontFamily: FONTS.serifBold, fontSize: 40, lineHeight: 44, textAlign: 'center', marginTop: 6 },
  blurb: { fontFamily: FONTS.serifMedium, fontSize: 18, lineHeight: 25, textAlign: 'center', marginTop: 18, maxWidth: 320 },
  footer: { ...CENTER_COLUMN, paddingHorizontal: 24 },
  cta: { minHeight: 52, borderRadius: RADIUS.lg, borderWidth: BORDER_WIDTH_THICK, alignItems: 'center', justifyContent: 'center' },
  ctaText: { fontFamily: FONTS.uiBold, fontSize: 15, letterSpacing: 1, color: INK },
});
