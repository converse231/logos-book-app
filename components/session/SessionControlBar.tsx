import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedProps,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  useReducedMotion,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, BORDER_WIDTH, BORDER_WIDTH_THICK, SHADOW, RADIUS } from '@/theme/tokens';
import { glide, DURATION, EASE } from '@/theme/motion';

interface SessionControlBarProps {
  isPaused: boolean;
  canStop: boolean;
  /** Focus mode: the running clock and the committed length, so the locked
   *  Finish can count down on the UI thread (no per-second re-render). */
  elapsedSec?: SharedValue<number>;
  lockSec?: number;
  /** Pause is hidden in focus mode (a committed, un-pausable session). */
  showPause?: boolean;
  /** Long-press escape while a focus block is still locked — ends early and
   *  finishes (records) the session. Only wired during the focus countdown. */
  onEndEarly?: () => void;
  onTogglePause: () => void;
  onStop: () => void;
}

// Locked-finish countdown: seconds for a short wait, m:ss once it's a minute+.
function formatLock(sec: number): string {
  'worklet';
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

Animated.addWhitelistedNativeProps({ text: true });
const AnimatedTextInput = Animated.createAnimatedComponent(TextInput);

// "FINISH IN m:ss", formatted on the UI thread from the tracker's clock, like
// SessionTimer. Rounded UP so it reads 1s until the moment Finish unlocks.
function LockCountdown({ elapsedSec, lockSec, color }: { elapsedSec: SharedValue<number>; lockSec: number; color: string }) {
  const animatedProps = useAnimatedProps(() => {
    const left = Math.max(0, Math.ceil(lockSec - elapsedSec.value));
    const text = `FINISH IN ${formatLock(left)}`;
    return { text, defaultValue: text } as any;
  });
  return (
    <AnimatedTextInput
      editable={false}
      pointerEvents="none"
      animatedProps={animatedProps}
      style={[styles.lockedText, styles.lockedInput, { color }]}
      importantForAccessibility="no"
      accessibilityElementsHidden
    />
  );
}

/**
 * One control in the bar.
 *
 * These deliberately do NOT use PressBlock. PressBlock's mechanic is pressing a
 * block INTO its own hard shadow — that only reads if there's a shadow to press
 * into, and the bar already carries SHADOW.card. Nesting a second set of hard
 * shadows inside it would be heavy, so the buttons stay flat and express the same
 * hierarchy through scale instead.
 *
 * primary   squeezes further (0.95)
 * secondary squeezes less (0.97) and warms its fill
 * Both return on the house ease-out with no overshoot; this bar is used every
 * session, so the release stays quick.
 */
function BarButton({
  onPress,
  onLongPress,
  delayLongPress,
  disabled,
  emphasis = 'secondary',
  fill,
  style,
  children,
  accessibilityLabel,
  accessibilityHint,
  accessibilityState,
}: {
  onPress: () => void;
  onLongPress?: () => void;
  delayLongPress?: number;
  disabled?: boolean;
  emphasis?: 'primary' | 'secondary';
  /** Resting fill; the pressed tint is derived from it. */
  fill: string;
  pressedFill?: string;
  style?: any;
  children: React.ReactNode;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityState?: { disabled?: boolean };
}) {
  const reduce = useReducedMotion();
  const t = useTheme();
  const p = useSharedValue(0);
  const isPrimary = emphasis === 'primary';

  const anim = useAnimatedStyle(() => ({
    // Primary squeezes a little deeper than secondary: that depth is the hierarchy.
    transform: [{ scale: 1 - p.value * (isPrimary ? 0.05 : 0.03) }],
    backgroundColor: isPrimary ? fill : interpolateColor(p.value, [0, 1], [fill, t.bgTer]),
  }));

  return (
    <Animated.View style={[styles.btnWrap, anim, style]}>
      <Pressable
        onPressIn={() => {
          if (!reduce && !disabled) p.value = withTiming(1, { duration: DURATION.press, easing: EASE.press });
        }}
        onPressOut={() => {
          if (reduce || disabled) return;
          p.value = glide(0, isPrimary ? DURATION.release : DURATION.release - 100);
        }}
        onPress={onPress}
        onLongPress={onLongPress}
        delayLongPress={delayLongPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        accessibilityState={accessibilityState}
        style={styles.btnInner}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

// Control bar pinned in the bottom thumb zone (blueprint #5). Translucent fill
// instead of BlurView (cheap on Android; blueprint allows rgba).
//
// Two flows share the bar:
//   • Normal (Strava-style): while reading, a single full-width PAUSE. Pausing
//     reveals RESUME + FINISH — finishing lives in the paused state, so the two
//     never crowd the running screen.
//   • Focus mode (showPause=false): a committed block — one Finish that stays
//     locked with a countdown until the chosen duration elapses, long-pressable
//     to end early. Never hidden, so it stays reachable to screen readers.
//
// There is no cancel here any more (removed 2026-08-08). A mis-started session is
// dropped from the Review screen's Discard instead, which is the same outcome and
// keeps a destructive control off the live session bar.
export function SessionControlBar({
  isPaused,
  canStop,
  elapsedSec,
  lockSec = 0,
  showPause = true,
  onEndEarly,
  onTogglePause,
  onStop,
}: SessionControlBarProps) {
  const t = useTheme();

  // ── Focus mode: a single locked Finish (countdown + hold-to-end-early) ────────
  if (!showPause) {
    const focusLocked = !canStop && lockSec > 0;
    // Static for screen readers: a label that changes every second is noise.
    const lockedLabel = focusLocked
      ? `Finish unlocks after your ${Math.round(lockSec / 60)} minute focus session`
      : 'Resume to finish';
    return (
      <View style={[styles.bar, { backgroundColor: t.glass, borderColor: t.border }]}>
        <BarButton
          onPress={() => {
            if (!canStop) return;
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            onStop();
          }}
          onLongPress={
            focusLocked && onEndEarly
              ? () => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  onEndEarly();
                }
              : undefined
          }
          delayLongPress={600}
          disabled={!canStop && !focusLocked}
          // Only a Finish you can actually press is the primary action.
          emphasis={canStop ? 'primary' : 'secondary'}
          fill={canStop ? t.accent : t.bgTer}
          style={[{ borderColor: t.border }, !canStop && styles.locked]}
          accessibilityLabel={canStop ? 'Stop and finish session' : lockedLabel}
          accessibilityHint={focusLocked ? 'Press and hold to end your focus session early and finish' : undefined}
          accessibilityState={{ disabled: !canStop && !focusLocked }}
        >
          {canStop ? (
            <>
              <Ionicons name="stop" size={20} color={t.onAccent} />
              <Text style={[styles.btnText, { color: t.onAccent }]}>FINISH</Text>
            </>
          ) : (
            <View style={styles.lockedCol}>
              {focusLocked && elapsedSec ? (
                <LockCountdown elapsedSec={elapsedSec} lockSec={lockSec} color={t.textSec} />
              ) : (
                <Text style={[styles.lockedText, { color: t.textSec }]}>RESUME TO FINISH</Text>
              )}
              {focusLocked ? <Text style={[styles.holdHint, { color: t.textTer }]}>HOLD TO END EARLY</Text> : null}
            </View>
          )}
        </BarButton>
      </View>
    );
  }

  // ── Normal mode: PAUSE while running → RESUME + FINISH while paused ────────────
  return (
    <View style={[styles.bar, { backgroundColor: t.glass, borderColor: t.border }]}>
      {!isPaused ? (
        <BarButton
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            onTogglePause();
          }}
          // Pausing is an interruption, not the goal — it stays secondary.
          fill={t.bgSec}
          style={{ borderColor: t.border }}
          accessibilityLabel="Pause session"
        >
          <Ionicons name="pause" size={22} color={t.text} />
          <Text style={[styles.btnText, { color: t.text }]}>PAUSE</Text>
        </BarButton>
      ) : (
        <>
          <BarButton
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onTogglePause();
            }}
            // Getting back to reading is what this screen is for.
            emphasis="primary"
            fill={t.accent}
            style={{ borderColor: t.border }}
            accessibilityLabel="Resume session"
          >
            <Ionicons name="play" size={22} color={t.onAccent} />
            <Text style={[styles.btnText, { color: t.onAccent }]}>RESUME</Text>
          </BarButton>
          <BarButton
            onPress={() => {
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              onStop();
            }}
            fill={t.bgSec}
            style={{ borderColor: t.border }}
            accessibilityLabel="Stop and finish session"
          >
            <Ionicons name="stop" size={20} color={t.text} />
            <Text style={[styles.btnText, { color: t.text }]}>FINISH</Text>
          </BarButton>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH_THICK,
    ...SHADOW.card,
  },
  // The animated wrapper carries the fill, border and flex; the Pressable inside
  // it carries the row layout so the whole face stays the touch target.
  btnWrap: { flex: 1, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, overflow: 'hidden' },
  btnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 52,
  },
  btnText: { fontFamily: FONTS.uiBold, fontSize: 15, letterSpacing: 0.8 },
  locked: { opacity: 0.7 },
  lockedCol: { alignItems: 'center', justifyContent: 'center', gap: 2 },
  lockedText: { fontFamily: FONTS.monoMedium, fontSize: 13, fontVariant: ['tabular-nums'] },
  // A TextInput carries its own padding and alignment; match the Text it replaced.
  lockedInput: { padding: 0, textAlign: 'center' },
  holdHint: { fontFamily: FONTS.mono, fontSize: 11, letterSpacing: 0.8 },
});
