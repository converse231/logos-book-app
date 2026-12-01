import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, BORDER_WIDTH, RADIUS } from '@/theme/tokens';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { DURATION, EASE, glide } from '@/theme/motion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/*
 * The header for every pushed screen: a bordered back button, a centred title,
 * and an optional action on the right that mirrors the back button's footprint so
 * the title stays optically centred.
 *
 * This replaced six hand-rolled variants — a large left-aligned serif (TBR), a
 * bare chevron over tiny uppercase mono (moderation), an uppercase display title
 * (browse), and three near-identical copies that still disagreed on border width
 * (1 vs 2). Tab ROOTS (Home, Library, Stats, More, Discover) keep their large
 * serif page titles; this is only for screens you arrive at by pushing.
 *
 * It does not add a top inset: callers render it inside different containers
 * (scroll content, list headers, fixed bars), so the inset belongs to them.
 */
interface ScreenHeaderProps {
  title: string;
  /** One quiet line under the title — a count, a date. */
  subtitle?: string;
  /** Defaults to router.back(). */
  onBack?: () => void;
  /** A 42dp action. Omit and an invisible spacer keeps the title centred. */
  right?: ReactNode;
  style?: StyleProp<ViewStyle>;
}

export const HEADER_BUTTON = 42;

export function ScreenHeader({ title, subtitle, onBack, right, style }: ScreenHeaderProps) {
  const t = useTheme();
  const router = useRouter();
  return (
    <View style={[styles.bar, style]}>
      <HeaderIconButton onPress={onBack ?? (() => router.back())} />
      <View style={styles.titleBlock} accessibilityRole="header">
        <Text style={[styles.title, { color: t.text }]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[styles.subtitle, { color: t.textSec }]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ?? <View style={styles.spacer} />}
    </View>
  );
}

/*
 * The header's round button on its own, for screens that can't take the whole bar:
 * floating over a hero image, or a modal's close in the top corner. One size,
 * border and fill everywhere; 42dp + hitSlop 12 clears the 44pt minimum target.
 */
export function HeaderIconButton({
  onPress,
  icon = 'chevron-back',
  accessibilityLabel = 'Back',
  style,
}: {
  onPress: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const reduce = useReducedMotion();
  // A small scale press, like the rest of the app. The old instant opacity swap
  // read as the button disabling itself and flickered on fast taps — on the most
  // pressed button there is. Reduced motion dims instead of scaling.
  const p = useSharedValue(0);
  const pressStyle = useAnimatedStyle(() =>
    reduce ? { opacity: 1 - p.value * 0.3 } : { transform: [{ scale: 1 - p.value * 0.05 }] }
  );
  return (
    <AnimatedPressable
      onPress={onPress}
      onPressIn={() => {
        p.value = withTiming(1, { duration: DURATION.press, easing: EASE.press });
      }}
      onPressOut={() => {
        p.value = glide(0, DURATION.release - 100);
      }}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={[styles.button, { backgroundColor: t.bgSec, borderColor: t.border }, pressStyle, style]}
    >
      <Ionicons name={icon} size={22} color={t.text} />
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: HEADER_BUTTON },
  button: {
    width: HEADER_BUTTON,
    height: HEADER_BUTTON,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBlock: { flex: 1, alignItems: 'center' },
  title: { fontFamily: FONTS.uiBold, fontSize: 18 },
  subtitle: { fontFamily: FONTS.mono, fontSize: 12, marginTop: 1 },
  spacer: { width: HEADER_BUTTON, height: HEADER_BUTTON },
});
