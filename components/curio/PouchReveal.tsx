import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  runOnJS,
  runOnUI,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { Image } from 'expo-image';
import Svg, { Circle, Defs, G, Polygon, RadialGradient, Stop } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, NO_FONT_PAD } from '@/theme/tokens';
import { glide, DURATION } from '@/theme/motion';
import { Bloom } from '@/components/shared/Bloom';
import {
  CURIOS,
  DUPLICATE_REFUND,
  curioTier,
  type CurioKey,
} from '@/components/curio/curios';
import type { PouchResult } from '@/services/types';

const POUCH = require('@/assets/curio/pouch.webp');

// Opening a pouch.
//
// An overlay rather than a route: the spend and the reveal are one moment, and
// pushing a modal between them would let the balance update land on a screen
// nobody is looking at.
//
// MOUNTED ON THE TAP, before the server has answered (`result` is null until
// open_pouch returns). The overlay used to appear only after the round trip, and
// the collection had already put the curio on the shelf by then — standing on the
// plinth, visible through the fading scrim, before the pouch had even dropped.
// The shelf now updates when this closes, and the network wait is spent inside
// the charge instead of on an "OPENING…" button.
//
// The choreography is anticipation → charge → lock → reveal:
//
//   drop    the pouch lands with weight
//   open    it bursts into light and white SILHOUETTES of everything in the set
//           start flicking past (the "charge") — every possible prize, none told.
//           There is no wind-up shake before this any more: the reel IS the
//           build-up, and a shake in front of it was the same beat twice.
//   lock    once the server has picked, the spin slows like a reel and stops on
//           the prize's silhouette, which pulses once: you can see its shape and
//           still not know what it is
//   reveal  flash, and the silhouette fills in with colour, rays, motes, the name
//
// The deceleration is ONE eased timing on a float cursor (silhouette index =
// floor(cursor) mod n), run on the UI thread, which is what makes it slow like a
// reel instead of stepping. A tick haptic rides each change of silhouette.
const T = {
  pouch: 60,
  /** Pouch gives, silhouettes begin — just after it has visibly landed. */
  open: 700,
};
/** Silhouettes per second at full spin. */
const SPIN_RATE = 14;
/** Full-speed spin before it may start slowing, even when the answer is already in. */
const MIN_SPIN = 1000;
/** The reel slowing down. */
const DECEL_MS = 1800;
/** Ease-out cubic leaves at 3·steps/duration, so this many steps over DECEL_MS
 *  leaves at exactly SPIN_RATE: 14 × 1.8 / 3 = 8.4. Derived, so retuning either
 *  number keeps the hand-off seamless. */
const DECEL_STEPS = (SPIN_RATE * (DECEL_MS / 1000)) / 3;
const DECEL_EASE = Easing.out(Easing.cubic);
/** Stopped on the prize's silhouette, before it is told. */
const HOLD_MS = 440;
/** After the reveal flash, when a tap starts meaning "close". */
const SETTLE_AFTER = 560;

const RAYS = 12;
const MOTES = 34;
/** Half-width of a spoke, in radians at the rim. At 0.052 (a 6 degree spoke)
 *  twelve rays did not resolve as rays — the whole burst read as one turning
 *  disc. 0.085 is a ~10 degree spoke. */
const RAY_W = 0.085;
const SILHOUETTE = '#FFF7E6';

/** A fixed shuffle, so the reel never runs in shelf order (which would let a
 *  regular predict the next shape) yet never reshuffles mid-spin on re-render. */
function reelOrder(keys: readonly CurioKey[]): CurioKey[] {
  const h = (s: string) => {
    let x = 2166136261;
    for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619);
    return x >>> 0;
  };
  return [...keys].sort((a, b) => h(a) - h(b));
}

export function PouchReveal({
  keys,
  result,
  onDone,
}: {
  /** The set being opened: the reel shows every one of these. */
  keys: readonly CurioKey[];
  /** null while open_pouch is still in flight. */
  result: PouchResult | null;
  onDone: () => void;
}) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const order = useMemo(() => reelOrder(keys), [keys]);

  // Every hook runs before any branch below. Putting a `return` above a hook is
  // what caused the "rendered fewer hooks than expected" crash on the
  // session-complete screen, so all of them live up here unconditionally.
  const scrim = useSharedValue(0);
  const drop = useSharedValue(0);
  const vanish = useSharedValue(0);
  const flash = useSharedValue(0);
  const open = useSharedValue(0);
  const cursor = useSharedValue(0);
  const charge = useSharedValue(0);
  const lock = useSharedValue(0);
  const revealed = useSharedValue(0);
  const item = useSharedValue(0);
  const burst = useSharedValue(0);
  const spin = useSharedValue(0);
  const spin2 = useSharedValue(0);
  const motes = useSharedValue(0);
  const name = useSharedValue(0);
  const blurb = useSharedValue(0);
  const hint = useSharedValue(0);
  const lastTick = useSharedValue(0);

  const [settled, setSettled] = useState(false);
  /** The prize has been shown. Gates the name block's very existence, not just
   *  its opacity — an invisible Text is still read out by a screen reader. */
  const [shown, setShown] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const mountedAt = useRef(Date.now());
  const decelStarted = useRef(false);
  const revealedRef = useRef(false);

  const ok = result?.ok === true;
  const isNew = ok && !result.duplicate;
  // A duplicate that crosses a tier threshold is a promotion, not a
  // consolation, so it gets the loud treatment: rays, gold, success haptic.
  const tierUp =
    ok && result.duplicate && curioTier(result.count).index > curioTier(result.count - 1).index;
  const loud = isNew || tierUp;
  const def = ok ? CURIOS[result.key as CurioKey] : undefined;

  const at = (ms: number, fn: () => void) => timers.current.push(setTimeout(fn, ms));

  // ── drop → open, and the full-speed spin. Runs on mount, before the
  //    answer exists. ─────────────────────────────────────────────────────────
  useEffect(() => {
    if (reduce) {
      scrim.value = 1;
      drop.value = 1;
      return;
    }
    scrim.value = withTiming(1, { duration: 240 });
    // Lands with weight: overshoot, then a squash resolved in the style below.
    drop.value = withDelay(T.pouch, glide(1, DURATION.hero));
    vanish.value = withDelay(T.open, withTiming(1, { duration: 170, easing: Easing.out(Easing.quad) }));
    flash.value = withDelay(
      T.open,
      withSequence(withTiming(0.55, { duration: 80 }), withTiming(0, { duration: 200 }))
    );
    open.value = withDelay(T.open, withTiming(1, { duration: 160 }));
    // Linear and long: the reel spins at full speed until decel() takes over.
    // Sixty seconds is far past any open_pouch round trip.
    cursor.value = withDelay(
      T.open,
      withTiming(SPIN_RATE * 60, { duration: 60000, easing: Easing.linear })
    );
    charge.value = withDelay(T.open, withTiming(0.6, { duration: 2600, easing: Easing.out(Easing.quad) }));

    at(T.pouch + 380, () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
    at(T.open, () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
    return () => {
      timers.current.forEach(clearTimeout);
      timers.current = [];
      cancelAnimation(cursor);
    };
    // Mount only: the answer arriving must not restart the drop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── the answer arrives: slow the reel onto it ──────────────────────────────
  useEffect(() => {
    if (!result || !result.ok || decelStarted.current) return;
    decelStarted.current = true;
    if (reduce) {
      showFinal();
      return;
    }
    const wait = Math.max(0, mountedAt.current + T.open + MIN_SPIN - Date.now());
    at(wait, decel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  function decel() {
    if (!result || !result.ok) return;
    const n = order.length;
    const won = order.indexOf(result.key as CurioKey);
    if (won < 0) {
      // A key this build cannot draw: nothing to land on, so tell it straight.
      reveal();
      return;
    }
    // On the UI thread: that is where the spinning cursor actually is. Read from
    // JS it can lag a frame or more, and a target computed from a stale value
    // would run the reel BACKWARDS onto the prize.
    //
    // Two legs, so the speed never jumps. An ease-out cubic starts at 3x its
    // average speed, so it must cover exactly DECEL_STEPS to leave at SPIN_RATE.
    // The reel keeps spinning at full speed until the prize is that far ahead
    // (at most one lap, under a second), then slows onto it.
    const ease = DECEL_EASE;
    runOnUI((count: number, prize: number) => {
      'worklet';
      cancelAnimation(cursor);
      const c = cursor.value;
      // +0.5 parks the cursor mid-step, so floor() can never flicker to a neighbour.
      let target = Math.ceil(c + DECEL_STEPS - 0.5);
      while (((target % count) + count) % count !== prize) target++;
      const end = target + 0.5;
      const handoff = end - DECEL_STEPS;
      cursor.value = withSequence(
        withTiming(handoff, { duration: ((handoff - c) / SPIN_RATE) * 1000, easing: Easing.linear }),
        withTiming(end, { duration: DECEL_MS, easing: ease }, (finished) => {
          if (finished) runOnJS(landed)();
        })
      );
    })(n, won);
    charge.value = withTiming(1, { duration: DECEL_MS + 900, easing: Easing.in(Easing.quad) });
  }

  /** The reel has stopped on the prize's silhouette. One pulse, a held breath, then tell. */
  function landed() {
    lock.value = withSequence(withTiming(1, { duration: 130 }), withTiming(0, { duration: 300 }));
    charge.value = withTiming(1, { duration: 200 });
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    at(HOLD_MS, reveal);
  }

  function reveal() {
    if (revealedRef.current) return;
    revealedRef.current = true;
    setShown(true);
    flash.value = withSequence(
      withTiming(1, { duration: 90, easing: Easing.out(Easing.quad) }),
      withTiming(0, { duration: 200, easing: Easing.in(Easing.quad) })
    );
    revealed.value = withTiming(1, { duration: 180 });
    item.value = glide(1, DURATION.hero);
    burst.value = withTiming(1, { duration: 560, easing: Easing.out(Easing.cubic) });
    // Slow, continuous — a still starburst reads as a decal, a turning one reads
    // as light. The inner ring turns the OTHER way, and slower.
    spin.value = withRepeat(withTiming(1, { duration: 24000, easing: Easing.linear }), -1, false);
    spin2.value = withRepeat(withTiming(1, { duration: 34000, easing: Easing.linear }), -1, false);
    motes.value = withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) });
    name.value = withDelay(300, withTiming(1, { duration: 400, easing: Easing.out(Easing.quad) }));
    blurb.value = withDelay(440, withTiming(1, { duration: 400, easing: Easing.out(Easing.quad) }));
    hint.value = withDelay(600, withTiming(1, { duration: 380 }));
    if (loud) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    else Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    announce();
    at(SETTLE_AFTER, () => setSettled(true));
  }

  /** Everything at rest, no motion: reduced motion, or a tap that skips ahead. */
  function showFinal() {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    cancelAnimation(cursor);
    scrim.value = 1;
    drop.value = 1;
    vanish.value = 1;
    flash.value = 0;
    open.value = 1;
    revealed.value = 1;
    lock.value = 0;
    item.value = reduce ? 1 : glide(1, DURATION.base);
    burst.value = reduce ? 1 : withTiming(1, { duration: 160 });
    motes.value = 1;
    name.value = reduce ? 1 : withTiming(1, { duration: 160 });
    blurb.value = reduce ? 1 : withTiming(1, { duration: 160 });
    hint.value = reduce ? 1 : withTiming(1, { duration: 160 });
    if (!revealedRef.current) {
      revealedRef.current = true;
      announce();
    }
    setShown(true);
    setSettled(true);
  }

  function announce() {
    if (!result || !result.ok) return;
    const d = CURIOS[result.key as CurioKey];
    AccessibilityInfo.announceForAccessibility(
      d ? (result.duplicate ? `Another ${d.name}.` : `You found a ${d.name}.`) : 'Something new.'
    );
  }

  /** Tapping mid-sequence jumps to the end rather than throwing the reward away —
   *  but only once there IS an end: before the server answers, a tap does nothing. */
  const skip = () => {
    if (!ok) return;
    showFinal();
  };

  // Android back: the pouch is already paid for, so back lands the reveal
  // instead of closing the collection mid-spin; once it has landed, it closes.
  const backAction = useRef(() => {});
  backAction.current = settled || (result && !result.ok) ? onDone : skip; // a failed open has nothing to land
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      backAction.current();
      return true;
    });
    return () => sub.remove();
  }, []);

  // A tick per silhouette, throttled so the full-speed spin is a purr rather than
  // a buzz. Silent until the reel is visible and after the reveal.
  const tick = () => Haptics.selectionAsync();
  useAnimatedReaction(
    () => Math.floor(cursor.value),
    (cur, prev) => {
      if (prev === null || cur === prev || open.value < 0.5 || revealed.value > 0) return;
      const now = Date.now();
      if (now - lastTick.value < 80) return;
      lastTick.value = now;
      runOnJS(tick)();
    }
  );

  const scrimStyle = useAnimatedStyle(() => ({ opacity: scrim.value }));

  const pouchStyle = useAnimatedStyle(() => {
    const land = drop.value;
    return {
      opacity: 1 - vanish.value,
      transform: [
        { translateY: (1 - land) * -150 },
        // Squash on landing, then the pop as it gives.
        { scaleX: (1 + (1 - land) * 0.18) * (1 + vanish.value * 0.4) },
        { scaleY: (1 - (1 - land) * 0.14) * (1 + vanish.value * 0.4) },
      ],
    };
  });

  // Soft and warm, and it GROWS as it fades, so it reads as light blooming out
  // rather than a disc switched on and off. It was a flat #FFF6E2 circle at 92%:
  // a hard-edged white plate that looked like a placeholder.
  const flashStyle = useAnimatedStyle(() => ({
    opacity: flash.value * 0.62,
    transform: [{ scale: 0.75 + flash.value * 0.35 }],
  }));

  // The reel: a soft white glow that brightens as it charges and kicks on the lock.
  const chargeStyle = useAnimatedStyle(() => ({
    opacity: open.value * (0.2 + charge.value * 0.55) * (1 - revealed.value),
    transform: [{ scale: 0.6 + charge.value * 0.3 + lock.value * 0.1 }],
  }));
  const reelStyle = useAnimatedStyle(() => ({
    opacity: open.value * (1 - revealed.value),
    transform: [{ scale: 0.92 + charge.value * 0.08 + lock.value * 0.12 }],
  }));

  const itemStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, item.value * 2),
    // Grows out of the silhouette's own size rather than from a dot: it is the
    // same object, now told.
    transform: [{ scale: 0.86 + item.value * 0.14 }],
  }));

  const burstStyle = useAnimatedStyle(() => ({
    opacity: burst.value * (loud ? 1 : 0.5),
    transform: [{ scale: 0.55 + burst.value * 0.45 }, { rotate: `${spin.value * 360}deg` }],
  }));
  const burstInnerStyle = useAnimatedStyle(() => ({
    opacity: burst.value * (loud ? 0.9 : 0.4),
    transform: [{ scale: 0.4 + burst.value * 0.44 }, { rotate: `${-spin2.value * 360}deg` }],
  }));

  const nameStyle = useAnimatedStyle(() => ({
    opacity: name.value,
    transform: [{ translateY: (1 - name.value) * 12 }],
  }));
  const blurbStyle = useAnimatedStyle(() => ({
    opacity: blurb.value,
    transform: [{ translateY: (1 - blurb.value) * 10 }],
  }));
  const hintStyle = useAnimatedStyle(() => ({ opacity: hint.value * 0.8 }));
  // The refund floats up and fades, so the number is read as arriving.
  const refundStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, motes.value * 3) * (1 - Math.max(0, motes.value - 0.6) / 0.4),
    transform: [{ translateY: -motes.value * 46 }],
  }));

  // ── branches: no hooks past this line ─────────────────────────────────────
  if (result && !result.ok) {
    return (
      <Pressable style={styles.scrimStatic} onPress={onDone} accessibilityRole="button">
        <View style={[styles.card, { backgroundColor: t.bgSec, borderColor: t.border }]}>
          <Text style={[styles.title, { color: t.text }]}>
            {result.reason === 'error' ? 'That did not go through' : 'Not enough yet'}
          </Text>
          <Text style={[styles.blurb, { color: t.textSec }]}>
            {result.reason === 'error'
              ? 'Nothing was spent — your fireflies are all still there. Try again in a moment.'
              : `A pouch costs ${result.cost} fireflies. Read a little more.`}
          </Text>
          <Text style={[styles.hint, { color: t.textTer }]}>TAP TO CLOSE</Text>
        </View>
      </Pressable>
    );
  }

  if (result && result.ok && !def && settled) {
    // The server rolled a key this build cannot draw — only possible if the
    // RPC's list gained an entry that curios.ts did not.
    return (
      <Pressable style={styles.scrimStatic} onPress={onDone} accessibilityRole="button">
        <View style={[styles.card, { backgroundColor: t.bgSec, borderColor: t.border }]}>
          <Text style={[styles.title, { color: t.text }]}>Something new</Text>
          <Text style={[styles.blurb, { color: t.textSec }]}>
            It is on your shelf. Update the app to see it properly.
          </Text>
          <Text style={[styles.hint, { color: t.textTer }]}>TAP TO CLOSE</Text>
        </View>
      </Pressable>
    );
  }

  const tint = loud ? '#F3C24C' : '#9AA7B4';
  // Nothing about the prize is spoken until it has been shown.
  const label =
    ok && def && settled
      ? result.duplicate
        ? `Another ${def.name}. ${result.refunded} fireflies back. Tap to close.`
        : `You found a ${def.name}. ${def.blurb} Tap to close.`
      : 'Opening a pouch';

  return (
    <Animated.View style={[styles.scrimAnim, scrimStyle]}>
      <Pressable
        style={styles.sheet}
        onPress={settled ? onDone : skip}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <View style={styles.stage}>
          {/* Burst sits behind everything on the stage. */}
          <Animated.View style={[styles.burst, burstStyle]} pointerEvents="none">
            <Burst tint={tint} rays={loud} />
          </Animated.View>
          {/* Offset half a spoke so the short rays sit BETWEEN the long ones. */}
          <Animated.View style={[styles.burstInner, burstInnerStyle]} pointerEvents="none">
            <Burst tint={tint} rays={loud} inner />
          </Animated.View>

          {/* The charge: a warm white glow behind the reel. */}
          <Animated.View style={[styles.charge, chargeStyle]} pointerEvents="none">
            <Burst tint="#FFF4D2" rays={false} />
          </Animated.View>

          {/* The reel — every curio in the set as a white silhouette, one shown at
              a time by the cursor. All mounted up front so a step is an opacity
              flip on the UI thread, never an image load. */}
          <Animated.View style={[styles.slot, reelStyle]} pointerEvents="none">
            {order.map((k, i) => (
              <ReelFrame key={k} curioKey={k} index={i} count={order.length} cursor={cursor} />
            ))}
          </Animated.View>

          {def ? (
            <Animated.View style={[styles.slot, itemStyle]} pointerEvents="none">
              <Image source={def.art} style={styles.fill} contentFit="contain" transition={0} />
            </Animated.View>
          ) : null}

          {/* Drawn after the reel so the pouch is in front while it still exists;
              it has burst by the time the silhouettes appear. */}
          <Animated.View style={[styles.slot, pouchStyle]} pointerEvents="none">
            <Image source={POUCH} style={styles.fill} contentFit="contain" transition={0} />
          </Animated.View>

          <Motes progress={motes} tint={tint} />

          {ok && result.duplicate ? (
            <Animated.View style={[styles.refund, refundStyle]} pointerEvents="none">
              <Text style={styles.refundText}>{`+${DUPLICATE_REFUND}`}</Text>
            </Animated.View>
          ) : null}

          {/* A full-stage white wash at the moment the pouch gives, and again at the reveal. */}
          <Animated.View style={[styles.flash, flashStyle]} pointerEvents="none">
            <Bloom />
          </Animated.View>
        </View>

        {/* Nothing below the stage exists until there is something to say — the
            name must not be in the tree (or the accessibility tree) before the
            reveal. */}
        {ok && def && shown ? (
          <>
            <Animated.View style={nameStyle}>
              <Text style={[styles.kicker, { color: loud ? '#F3C24C' : 'rgba(247,239,224,0.6)' }]}>
                {isNew
                  ? 'NEW FIND'
                  : tierUp
                  ? (curioTier(result.count).name ?? '').toUpperCase()
                  : 'ANOTHER ONE'}
              </Text>
              <Text style={styles.name}>{def.name}</Text>
            </Animated.View>

            <Animated.View style={blurbStyle}>
              <Text style={styles.blurbLight}>{revealCopy(result, def.blurb)}</Text>
            </Animated.View>

            <Animated.View style={hintStyle}>
              <Text style={styles.hintLight}>TAP TO CLOSE</Text>
            </Animated.View>
          </>
        ) : (
          // Holds the height the name block will take, so the stage does not jump
          // up when it arrives.
          <View style={styles.placeholder} />
        )}
      </Pressable>
    </Animated.View>
  );
}

/** One silhouette on the reel: visible only while the cursor is on it. */
function ReelFrame({
  curioKey,
  index,
  count,
  cursor,
}: {
  curioKey: CurioKey;
  index: number;
  count: number;
  cursor: SharedValue<number>;
}) {
  const style = useAnimatedStyle(() => ({
    opacity: ((Math.floor(cursor.value) % count) + count) % count === index ? 1 : 0,
  }));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]}>
      <Image
        source={CURIOS[curioKey].art}
        style={styles.fill}
        contentFit="contain"
        transition={0}
        tintColor={SILHOUETTE}
      />
    </Animated.View>
  );
}

/**
 * What the reveal says.
 *
 * A duplicate is framed three different ways depending on what it did: promoted
 * this curio a tier, moved it closer to one, or topped it out. "You had one
 * already" is only right the first few times — past completion every pouch is a
 * duplicate, and that framing would turn the whole late game into an apology.
 */
function revealCopy(result: Extract<PouchResult, { ok: true }>, blurb: string) {
  if (!result.duplicate) return blurb;
  const now = curioTier(result.count);
  const before = curioTier(result.count - 1);
  if (now.index > before.index) {
    return `Copy ${result.count}. This one is ${(now.name ?? '').toLowerCase()} now — and ${DUPLICATE_REFUND} fireflies back.`;
  }
  if (now.toNext === null) {
    return `Copy ${result.count}. Nothing left to reach on this one. ${DUPLICATE_REFUND} fireflies back.`;
  }
  return `Copy ${result.count} — ${now.toNext} more to ${(now.nextName ?? '').toLowerCase()}. ${DUPLICATE_REFUND} fireflies back.`;
}

/**
 * The light behind a find.
 *
 * SVG rather than Views because a View cannot have a soft radial falloff — the
 * halo needs a real gradient, and the rays need to fade out toward their tips or
 * they read as a paper windmill. Both fills are radial gradients centred on the
 * burst, which is what tapers each ray along its own length.
 */
function Burst({ tint, rays, inner }: { tint: string; rays: boolean; inner?: boolean }) {
  const spokes = [];
  if (rays) {
    for (let i = 0; i < RAYS; i++) {
      // The inner ring is rotated half a step so its spokes fall in the gaps.
      const a = ((i + (inner ? 0.5 : 0)) / RAYS) * Math.PI * 2;
      const w = inner ? RAY_W * 0.62 : RAY_W;
      const p1 = [50 + 49 * Math.cos(a - w), 50 + 49 * Math.sin(a - w)];
      const p2 = [50 + 49 * Math.cos(a + w), 50 + 49 * Math.sin(a + w)];
      // Alternating length, so it reads as light rather than a gear.
      const k = (i % 2 ? 0.66 : 1) * (inner ? 0.8 : 1);
      spokes.push(
        <Polygon
          key={i}
          points={`50,50 ${50 + (p1[0] - 50) * k},${50 + (p1[1] - 50) * k} ${
            50 + (p2[0] - 50) * k
          },${50 + (p2[1] - 50) * k}`}
          fill="url(#rayFade)"
        />
      );
    }
  }
  return (
    <Svg width="100%" height="100%" viewBox="0 0 100 100">
      <Defs>
        <RadialGradient id="halo" cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={tint} stopOpacity="0.5" />
          <Stop offset="0.45" stopColor={tint} stopOpacity="0.16" />
          <Stop offset="1" stopColor={tint} stopOpacity="0" />
        </RadialGradient>
        <RadialGradient id="rayFade" cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor="#FFF4D2" stopOpacity="0.5" />
          <Stop offset="0.5" stopColor="#FFF4D2" stopOpacity="0.2" />
          <Stop offset="1" stopColor="#FFF4D2" stopOpacity="0" />
        </RadialGradient>
      </Defs>
      <Circle cx="50" cy="50" r="50" fill="url(#halo)" />
      <G>{spokes}</G>
    </Svg>
  );
}

/**
 * Sparks thrown out at the reveal.
 *
 * Deterministic angles and distances, so a re-render never reshuffles them
 * mid-flight. They decelerate and fade rather than travelling at constant speed,
 * which is the difference between debris and a burst.
 */
function Motes({ progress, tint }: { progress: SharedValue<number>; tint: string }) {
  return (
    <View style={styles.moteLayer} pointerEvents="none">
      {Array.from({ length: MOTES }, (_, i) => (
        <Mote key={i} i={i} progress={progress} tint={tint} />
      ))}
    </View>
  );
}

function Mote({
  i,
  progress,
  tint,
}: {
  i: number;
  progress: SharedValue<number>;
  tint: string;
}) {
  const h = (n: number) => {
    const s = Math.sin((i + 1) * 12.9898 + n * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };
  // Two rings at different radii. With every spark on one circle the burst
  // reads as a ring expanding rather than as a spray.
  const ring = i % 2;
  const angle = (i / MOTES) * Math.PI * 2 + h(1) * 0.5;
  const dist = (ring ? 58 : 98) + h(2) * 62;
  const size = 2.5 + h(3) * 5;
  const lag = h(4) * 0.22;

  const style = useAnimatedStyle(() => {
    const p = Math.max(0, Math.min(1, (progress.value - lag) / (1 - lag)));
    return {
      opacity: p < 0.12 ? p / 0.12 : 1 - (p - 0.12) / 0.88,
      transform: [
        { translateX: Math.cos(angle) * dist * p },
        { translateY: Math.sin(angle) * dist * p - p * p * 12 },
        { scale: 1 - p * 0.45 },
      ],
    };
  });

  return (
    <Animated.View
      style={[
        styles.mote,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: tint },
        style,
      ]}
    />
  );
}

const INK = '#F7EFE0';

const styles = StyleSheet.create({
  // Scrim, never a blur — house rule.
  scrimAnim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(3,4,6,0.78)',
  },
  scrimStatic: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(3,4,6,0.62)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 26,
  },
  fill: { ...StyleSheet.absoluteFill },
  sheet: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  stage: { width: 260, height: 260, alignItems: 'center', justifyContent: 'center' },
  burst: { position: 'absolute', width: 300, height: 300 },
  burstInner: { position: 'absolute', width: 198, height: 198 },
  charge: { position: 'absolute', width: 250, height: 250 },
  // ABSOLUTE, or the pouch, the reel and the curio become flex siblings and stack
  // vertically. They have to occupy the same square.
  slot: { position: 'absolute', width: 152, height: 152 },
  moteLayer: { position: 'absolute', width: 1, height: 1, alignItems: 'center', justifyContent: 'center' },
  mote: { position: 'absolute' },
  // Bigger than the stage so the falloff fades to nothing before any edge.
  flash: { position: 'absolute', width: 340, height: 340 },
  refund: { position: 'absolute', bottom: 34 },
  refundText: {
    fontFamily: FONTS.monoBold, fontSize: 22, color: '#F3C24C',
    fontVariant: ['tabular-nums'], ...NO_FONT_PAD,
  },
  // kicker 11 + name 34 + blurb ~42 + hint ~40, so the stage holds still when
  // the name block replaces this.
  placeholder: { height: 132 },
  kicker: {
    fontFamily: FONTS.monoBold, fontSize: 11, letterSpacing: 2.6, textAlign: 'center',
  },
  name: {
    fontFamily: FONTS.serifBold, fontSize: 28, lineHeight: 34,
    color: INK, textAlign: 'center', marginTop: 4,
  },
  blurbLight: {
    fontFamily: FONTS.uiRegular, fontSize: 15, lineHeight: 21,
    color: 'rgba(247,239,224,0.86)', textAlign: 'center',
    paddingHorizontal: 34, marginTop: 8, maxWidth: 360,
  },
  hintLight: {
    fontFamily: FONTS.mono, fontSize: 11, letterSpacing: 2,
    color: 'rgba(247,239,224,0.72)', textAlign: 'center', marginTop: 26,
  },
  // the refusal / unknown-key cards keep the plain themed look
  card: {
    width: '100%', maxWidth: 340, borderRadius: 24, borderWidth: 2,
    padding: 24, alignItems: 'center', gap: 8,
  },
  title: { fontFamily: FONTS.serifBold, fontSize: 24, textAlign: 'center' },
  blurb: { fontFamily: FONTS.uiRegular, fontSize: 14.5, lineHeight: 20, textAlign: 'center' },
  hint: { fontFamily: FONTS.mono, fontSize: 11, letterSpacing: 2, marginTop: 10 },
});
