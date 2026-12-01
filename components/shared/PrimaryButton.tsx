import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import type { ComponentProps } from 'react';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  useReducedMotion,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, BORDER_WIDTH_THICK, RADIUS, NO_FONT_PAD } from '@/theme/tokens';
import { glide, DURATION, EASE } from '@/theme/motion';
import { AppIcon } from '@/components/shared/AppIcon';

interface PrimaryButtonProps {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  /** `secondary` is the bordered cream block that sits under a primary CTA.
   *  `ghost` is the old name for it, kept so existing callers don't break. */
  variant?: 'primary' | 'secondary' | 'ghost';
  /** lg (52) is the screen's main action; md (48) for a secondary beside it. */
  size?: 'md' | 'lg';
  /** Leading glyph. On the coral fill it asks AppIcon for the ink-painted art. */
  icon?: ComponentProps<typeof AppIcon>['name'];
  /** Defaults to `label`. */
  accessibilityLabel?: string;
}

const OFFSET = 4; // hard-shadow depth (px) the button presses into
const HEIGHT = { md: 48, lg: 52 } as const;

// The hard shadow sits OUTSIDE the face (down-right by `offset`), so the block's
// visual extent is bigger than the face. If that extra lives outside the
// component's layout box it gets sliced off by any clipping ancestor — a vertical
// ScrollView clips horizontal overflow, which is why the review sheet's POST
// REVIEW button had a flat right edge. Reserving the overhang as padding on an
// outer wrapper keeps the whole block inside its own box, so no scroller can cut
// it, here or anywhere else it's used.
//
// Paper & Ink CTA. Flat coral fill, thick ink border, softly rounded corners
// (RADIUS.lg), and a hard offset ink shadow behind it. On press the button
// translates into its shadow (the shadow fades) for a tactile "stamp" feel.
// The secondary variant is the same block in cream with ink text.
export function PrimaryButton({
  label,
  onPress,
  loading = false,
  disabled = false,
  variant = 'primary',
  size = 'lg',
  icon,
  accessibilityLabel,
}: PrimaryButtonProps) {
  const t = useTheme();
  const reduceMotion = useReducedMotion();
  const pressed = useSharedValue(0);

  const isDisabled = disabled || loading;
  const isPrimary = variant === 'primary';
  const showShadow = !isDisabled;
  const fg = isPrimary ? t.onAccent : t.text;

  // Reduced motion: no movement, but the shadow still dims (see PressBlock).
  const moveStyle = useAnimatedStyle(() => {
    const d = reduceMotion ? 0 : pressed.value * OFFSET;
    return { transform: [{ translateX: d }, { translateY: d }] };
  });
  const shadowStyle = useAnimatedStyle(() => ({ opacity: 1 - pressed.value * (reduceMotion ? 0.65 : 1) }));

  const onPressIn = () => {
    pressed.value = withTiming(1, { duration: DURATION.press, easing: EASE.press });
  };
  const onPressOut = () => {
    // PrimaryButton IS the primary action, so it gets the long primary release —
    // matching PressBlock's emphasis="primary". Kept in sync by hand because this
    // component predates PressBlock and re-implements the mechanic.
    pressed.value = reduceMotion ? withTiming(0, { duration: DURATION.quick }) : glide(0, DURATION.release + 120);
  };
  const handlePress = () => {
    if (isDisabled) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onPress();
  };

  return (
    // Outer box reserves the shadow's overhang so no scroller can clip it; the
    // inner stack is what the absolutely-placed shadow positions against.
    <View style={styles.outer}>
      <View style={styles.stack}>
      {showShadow ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.shadowBlock, { backgroundColor: t.shadow }, shadowStyle]}
        />
      ) : null}
      <Animated.View style={moveStyle}>
        <Pressable
          onPress={handlePress}
          onPressIn={onPressIn}
          onPressOut={onPressOut}
          disabled={isDisabled}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel ?? label}
          accessibilityState={{ disabled: isDisabled, busy: loading }}
          style={[
            styles.button,
            { minHeight: HEIGHT[size], borderColor: t.border },
            isPrimary
              ? { backgroundColor: t.accent }
              : { backgroundColor: t.bgSec },
            isDisabled && styles.disabled,
          ]}
        >
          <View style={styles.content}>
            {loading ? (
              <ActivityIndicator size="small" color={fg} />
            ) : icon ? (
              // onAccent is ink in both themes, so the ink-painted art is safe on
              // coral; the cream block's ink flips in dark mode, so it stays a glyph.
              <AppIcon name={icon} tint={isPrimary ? 'ink' : undefined} size={18} color={fg} />
            ) : null}
            <Text style={[styles.label, { color: fg }]}>
              {label.toUpperCase()}
            </Text>
          </View>
        </Pressable>
      </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { paddingRight: OFFSET, paddingBottom: OFFSET },
  stack: { position: 'relative' },
  shadowBlock: { position: 'absolute', top: OFFSET, left: OFFSET, right: -OFFSET, bottom: -OFFSET, borderRadius: RADIUS.lg },
  button: {
    borderRadius: RADIUS.lg,
    borderWidth: BORDER_WIDTH_THICK,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  content: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { fontFamily: FONTS.uiBold, fontSize: 15, letterSpacing: 1, ...NO_FONT_PAD },
  disabled: { opacity: 0.45 },
});
