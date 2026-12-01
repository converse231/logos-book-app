import { useCallback } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { POUCH_COST } from '@/components/curio/curios';
import { DURATION, EASE, glide } from '@/theme/motion';

const ICON = require('@/assets/jar/jar-icon.webp');

interface Props {
  balance: number;
  /** Fireflies banked since the reader last opened the jar. Drives the shake. */
  unseen: number;
  onPress: () => void;
}

/**
 * The jar, in the Home header.
 *
 * Two states, and they mean different things on purpose:
 *
 *   unseen > 0  — something arrived. Two slow leans each time Home comes into
 *                 view, then still; the coral dot carries "new" after that.
 *   full        — the jar is at a pouch. Just the coral dot (no glow): a
 *                 standing state, not news. The label says which.
 *
 * Both used to loop forever (a shake every 4.6s, a pulsing glow halo). Home is
 * the most-opened screen, so a loop there is seen all day; once is enough to
 * catch the eye, and the house style has no glow halos.
 */
export function JarButton({ balance, unseen, onPress }: Props) {
  const reduce = useReducedMotion();
  const shake = useSharedValue(0);
  const press = useSharedValue(0);

  const full = balance >= POUCH_COST;
  const hasNew = unseen > 0;

  useFocusEffect(
    useCallback(() => {
      if (reduce || !hasNew) {
        shake.value = 0;
        return;
      }
      // One slow lean and back, twice, after a beat so it isn't lost in the
      // screen's own arrival.
      shake.value = withDelay(
        600,
        withRepeat(
          withSequence(
            withTiming(1, { duration: 700, easing: EASE.breathe }),
            withTiming(0, { duration: 900, easing: EASE.breathe }),
            withDelay(500, withTiming(0, { duration: 0 }))
          ),
          2,
          false
        )
      );
      return () => cancelAnimation(shake);
    }, [hasNew, reduce, shake])
  );

  const iconStyle = useAnimatedStyle(() => ({
    transform: [
      { rotate: `${shake.value * 5}deg` },
      { scale: (1 + shake.value * 0.04) * (1 - press.value * 0.05) },
    ],
  }));

  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      onPressIn={() => {
        if (!reduce) press.value = withTiming(1, { duration: DURATION.press, easing: EASE.press });
      }}
      onPressOut={() => {
        if (!reduce) press.value = glide(0, DURATION.release - 100);
      }}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={
        full
          ? `Your jar is full, ${balance} fireflies`
          : hasNew
          ? `Your jar, ${balance} fireflies, ${unseen} new`
          : `Your jar, ${balance} fireflies`
      }
      style={styles.wrap}
    >
      <Animated.View style={iconStyle}>
        <Image source={ICON} style={styles.icon} contentFit="contain" transition={0} />
      </Animated.View>
      {hasNew || full ? <View style={styles.dot} pointerEvents="none" /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  icon: { width: 30, height: 41 },
  // A dot, not a count. The number is one tap away and a badge of "37" on a jar
  // invites reading it as a task list rather than a nice surprise.
  dot: {
    position: 'absolute',
    top: 2,
    right: 3,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: '#F0764F',
    borderWidth: 1.5,
    borderColor: '#FCF8ED',
  },
});
