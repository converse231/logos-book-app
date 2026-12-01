import { Pressable, StyleSheet, Text } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  useReducedMotion,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, RADIUS } from '@/theme/tokens';
import { DURATION, EASE, glide } from '@/theme/motion';

interface GenreChipProps {
  label: string;
  selected: boolean;
  onToggle: () => void;
}

// Toggle chip. Selected = accent fill + border (a strong light/dark change, not
// just a hue) and an accessibilityState.selected flag. One font weight for both
// states: switching to bold widened the chip and reflowed the whole wrap grid
// on every tap. The press dips on press-IN (feedback lands with the finger,
// not after it lifts) and settles back on release.
export function GenreChip({ label, selected, onToggle }: GenreChipProps) {
  const t = useTheme();
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const handlePress = () => {
    Haptics.selectionAsync();
    onToggle();
  };

  return (
    <Animated.View style={animatedStyle}>
      <Pressable
        onPress={handlePress}
        onPressIn={() => {
          if (!reduceMotion) scale.value = withTiming(0.97, { duration: DURATION.press, easing: EASE.press });
        }}
        onPressOut={() => {
          if (!reduceMotion) scale.value = glide(1, DURATION.release - 100);
        }}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={label}
        style={[
          styles.chip,
          {
            backgroundColor: selected ? t.accent : t.bgSec,
            borderColor: selected ? t.accent : t.border,
          },
        ]}
      >
        <Text
          style={[
            styles.label,
            { color: selected ? t.onAccent : t.text, fontFamily: FONTS.uiSemiBold },
          ]}
        >
          {label.toUpperCase()}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: RADIUS.md,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: 13, letterSpacing: 0.5 },
});
