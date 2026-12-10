import { useCallback } from 'react';
import { NativeScrollEvent, NativeSyntheticEvent, StyleSheet, Text, View } from 'react-native';
import Animated, {
  interpolate,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, RADIUS } from '@/theme/tokens';

const ITEM_HEIGHT = 48;
const VISIBLE = 5; // odd → a true centre row
const PICKER_HEIGHT = ITEM_HEIGHT * VISIBLE;
const TOP_PAD = (PICKER_HEIGHT - ITEM_HEIGHT) / 2; // padding so first/last items can centre

interface WheelPickerProps {
  values: number[];
  selectedIndex: number;
  onChange: (index: number) => void;
}

// Vertical snapping wheel. Scroll + item scale/opacity run on the UI thread
// (Reanimated scroll handler) so it stays smooth on low-end Android. Snaps to
// ITEM_HEIGHT; fires a selection haptic + onChange on settle. The centre
// highlight band is an overlay centred in the track so it always frames the
// selected row exactly.
export function WheelPicker({ values, selectedIndex, onChange }: WheelPickerProps) {
  const t = useTheme();
  const scrollY = useSharedValue(selectedIndex * ITEM_HEIGHT);
  const listRef = useAnimatedRef<Animated.FlatList<number>>();

  // Screen readers can't fling a wheel: expose it as one adjustable control
  // whose swipe up/down steps a year and moves the wheel to match.
  const step = useCallback(
    (by: number) => {
      const next = Math.max(0, Math.min(values.length - 1, selectedIndex + by));
      if (next === selectedIndex) return;
      onChange(next);
      listRef.current?.scrollToOffset({ offset: next * ITEM_HEIGHT, animated: false });
    },
    [listRef, onChange, selectedIndex, values.length]
  );

  const scrollHandler = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });

  const onMomentumEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const idx = Math.round(e.nativeEvent.contentOffset.y / ITEM_HEIGHT);
      const clamped = Math.max(0, Math.min(values.length - 1, idx));
      if (clamped !== selectedIndex) {
        Haptics.selectionAsync();
        onChange(clamped);
      }
    },
    [onChange, selectedIndex, values.length]
  );

  return (
    <View
      style={styles.wrap}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Birth year"
      accessibilityValue={{ text: String(values[selectedIndex]) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
    >
      {/* centre highlight band — sits behind the numbers, vertically centred */}
      <View pointerEvents="none" style={styles.bandOverlay}>
        <View style={[styles.band, { borderColor: t.border, backgroundColor: t.bgSec }]} />
      </View>

      <Animated.FlatList
        ref={listRef}
        data={values}
        keyExtractor={(v) => String(v)}
        getItemLayout={(_, index) => ({
          length: ITEM_HEIGHT,
          offset: TOP_PAD + ITEM_HEIGHT * index,
          index,
        })}
        contentOffset={{ x: 0, y: selectedIndex * ITEM_HEIGHT }}
        showsVerticalScrollIndicator={false}
        snapToInterval={ITEM_HEIGHT}
        decelerationRate="fast"
        bounces={false}
        scrollEventThrottle={16}
        onScroll={scrollHandler}
        onMomentumScrollEnd={onMomentumEnd}
        contentContainerStyle={{ paddingVertical: TOP_PAD }}
        renderItem={({ index }) => (
          <WheelItem index={index} value={values[index]} scrollY={scrollY} color={t.text} />
        )}
      />
    </View>
  );
}

function WheelItem({
  index,
  value,
  scrollY,
  color,
}: {
  index: number;
  value: number;
  scrollY: SharedValue<number>;
  color: string;
}) {
  const animatedStyle = useAnimatedStyle(() => {
    const distance = Math.abs(scrollY.value / ITEM_HEIGHT - index);
    return {
      opacity: interpolate(distance, [0, 1, 2.5], [1, 0.45, 0.12], 'clamp'),
      transform: [{ scale: interpolate(distance, [0, 1, 2.5], [1, 0.82, 0.66], 'clamp') }],
    };
  });
  return (
    <Animated.View style={[styles.item, animatedStyle]}>
      <Text style={[styles.itemText, { color }]}>{value}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // alignSelf stretch so the picker fills its (often centre-aligned) parent —
  // otherwise the wrap collapses to content width and the selection band shrinks
  // to a thin vertical sliver over the digits.
  wrap: { height: PICKER_HEIGHT, alignSelf: 'stretch', justifyContent: 'center' },
  bandOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'stretch',
    justifyContent: 'center',
  },
  band: {
    height: ITEM_HEIGHT,
    marginHorizontal: 24,
    borderRadius: RADIUS.md,
    borderWidth: 2,
  },
  item: { height: ITEM_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  itemText: { fontFamily: FONTS.monoBold, fontSize: 26, fontVariant: ['tabular-nums'] },
});
