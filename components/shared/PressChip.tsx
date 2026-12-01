import { useEffect, useRef } from 'react';
import { Pressable, StyleProp, ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  useReducedMotion,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { DURATION, EASE, glide, tapPulse } from '@/theme/motion';

interface PressChipProps {
  onPress: () => void;
  children: React.ReactNode;
  /** Drives the pop. Changing false → true springs the chip up and back. */
  selected: boolean;
  style?: StyleProp<ViewStyle>;
  /** Wrapper style. Sizing that the parent's layout depends on (a flex basis, a
   *  percentage width) has to live here — the wrapper is the flex child, not the
   *  Pressable inside it. */
  containerStyle?: StyleProp<ViewStyle>;
  disabled?: boolean;
  accessibilityLabel?: string;
}

/**
 * A small toggle that confirms a CHANGE, not just a touch.
 *
 * Chips carry state — the shelf status, a genre, a filter — so the motion's job is
 * to mark the moment the value changed, which is why the pop fires on `selected`
 * becoming true rather than on press. Tapping the already-selected chip stays
 * still: nothing changed, so nothing should move.
 *
 * The overshoot is deliberate here, unlike on the progress bar. A bar that
 * overshoots briefly shows a wrong number; a chip that overshoots just feels
 * picked.
 */
export function PressChip({
  onPress,
  children,
  selected,
  style,
  containerStyle,
  disabled = false,
  accessibilityLabel,
}: PressChipProps) {
  const reduce = useReducedMotion();
  const press = useSharedValue(0);
  const pop = useSharedValue(1);

  // Pop only on the CHANGE to selected. Keyed on `selected` alone, the chip that
  // was already selected popped every time a screen mounted (book detail, the
  // Library filters, filter-sort), which confirmed nothing.
  const wasSelected = useRef(selected);
  useEffect(() => {
    const became = selected && !wasSelected.current;
    wasSelected.current = selected;
    if (reduce || !became) return;
    // A small rise and a long settle — acknowledged, not bounced.
    pop.value = tapPulse(1.05);
  }, [selected, reduce, pop]);

  const animStyle = useAnimatedStyle(() => ({
    // Reduced motion: dim instead of scale.
    transform: [{ scale: reduce ? 1 : pop.value * (1 - press.value * 0.04) }],
    opacity: reduce ? 1 - press.value * 0.3 : 1,
  }));

  return (
    <Animated.View style={[containerStyle, animStyle]}>
      <Pressable
        onPressIn={() => {
          if (!disabled) press.value = withTiming(1, { duration: DURATION.press, easing: EASE.press });
        }}
        onPressOut={() => {
          if (!disabled) press.value = glide(0, DURATION.release - 100);
        }}
        onPress={() => {
          if (disabled) return;
          Haptics.selectionAsync();
          onPress();
        }}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityState={{ selected, disabled }}
        accessibilityLabel={accessibilityLabel}
        style={style}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}
