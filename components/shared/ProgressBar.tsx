import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  useReducedMotion,
} from 'react-native-reanimated';
import { useTheme } from '@/theme/ThemeContext';
import { glide, DURATION } from '@/theme/motion';

interface ProgressBarProps {
  value: number;
  max: number;
  accent?: string;
  /** Track fill and border. Defaults to the theme, which is right everywhere the
   *  substrate is paper — override only on the painted dark surfaces (the jar,
   *  the collection), where a cream pill would read as a hole in the picture. */
  track?: string;
  border?: string;
  height?: number;
  animateOnMount?: boolean;
}

// Fabric-safe progress bar. Reanimated's useAnimatedStyle must not contain
// percentage strings — New Architecture (Fabric) normalises "80%" to the float
// 0.8 when converting to native, causing a "loss of precision" hard crash.
// Solution: measure the container with onLayout and animate with pixel values.
export function ProgressBar({
  value,
  max,
  accent,
  track,
  border,
  height = 8,
  animateOnMount = true,
}: ProgressBarProps) {
  const t = useTheme();
  const reduceMotion = useReducedMotion();
  const pct = Math.max(0, Math.min(1, max > 0 ? value / max : 0));
  const radius = height / 2; // soft-brutalism — fully-rounded pill track

  const [trackWidth, setTrackWidth] = useState(0);
  const fillPx = useSharedValue(0);
  const placed = useRef(false);

  useEffect(() => {
    if (trackWidth === 0) return;
    const target = pct * trackWidth;
    // animateOnMount only governs the FIRST placement; a real change in value
    // always animates (that is information). It used to skip both.
    const first = !placed.current;
    placed.current = true;
    if (reduceMotion || (first && !animateOnMount)) {
      fillPx.value = target;
    } else {
      // A timing, not a spring: a bar that overshoots briefly displays a value
      // that is WRONG. The house ease-out gives the same soft landing with none.
      fillPx.value = glide(target, DURATION.base);
    }
  }, [pct, trackWidth, reduceMotion, animateOnMount, fillPx]);

  // The fill is a full-width bar slid in from the left (translateX), not a bar
  // whose width grows: transform skips layout, width re-lays-out every frame.
  // The track's overflow:hidden clips the off-screen part. Pixels only — no
  // percentage strings in animated styles (Fabric precision crash).
  const fillStyle = useAnimatedStyle(() => ({ transform: [{ translateX: fillPx.value - trackWidth }] }));

  return (
    <View
      style={[
        styles.track,
        { height, borderRadius: radius, backgroundColor: track ?? t.bgTer, borderColor: border ?? t.border },
      ]}
      onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
      accessibilityRole="progressbar"
      // Fabric types accessibilityValue.now/min/max as integers (long long).
      // Passing a fractional value (e.g. 0.8 from a 12/15 progress) crashes on
      // native node creation. Report integer percent instead — correct for any
      // value/max (fractions or page counts) and always an integer.
      accessibilityValue={{ min: 0, max: 100, now: Math.round(pct * 100), text: `${Math.round(pct * 100)} percent` }}
    >
      <Animated.View
        style={[
          styles.fill,
          fillStyle,
          { width: trackWidth, height, borderRadius: radius, backgroundColor: accent ?? t.accent },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { width: '100%', overflow: 'hidden', borderWidth: 1 },
  fill: { position: 'absolute', left: 0, top: 0 },
});
