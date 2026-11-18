import { useEffect } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import Animated, { useAnimatedStyle, useFrameCallback, useReducedMotion, useSharedValue } from 'react-native-reanimated';
import type { FlameTier } from '@/lib/streakCelebration';

// expo-image, not RN Image: the flames ship as WebP (95% smaller) and RN's iOS
// Image cannot decode WebP.

/**
 * A streak flame painting at `width`×`height` (the painting's whole canvas, as
 * flameLayout sizes it). A tier with `anim` is a still book plus a strip of flame
 * frames stepped on the UI thread (scripts/gen-streak-flames.js makes both);
 * reduced motion holds the first frame. Any other tier is its still painting.
 *
 * Over the flipbook the whole flame sways and stretches from its base, so it is
 * alive between frames too. Each motion is two sines at unrelated rates, so the
 * sum never visibly repeats. The transform is on the CLIP view, so a stretched
 * tip moves the window with it instead of being cut off by it.
 */
export function FlameArt({ tier, width, height, style }: { tier: FlameTier; width: number; height: number; style?: object }) {
  const reduce = useReducedMotion();
  const anim = tier.anim;
  const clock = useSharedValue(0); // ms since start
  const frame = useSharedValue(0);
  const nextAt = useSharedValue(0);
  const frames = anim?.frames ?? 1;
  // The flipbook is not a metronome: each frame holds a random 80-170ms, and the
  // next one is a neighbour, usually forward and sometimes back, so the order
  // never loops the same way twice. Neighbours only, because the sheet is drawn
  // in sequence and a jump across it would pop.
  const cb = useFrameCallback((f) => {
    const now = f.timeSinceFirstFrame;
    clock.value = now;
    if (now < nextAt.value) return;
    frame.value = (frame.value + (Math.random() < 0.75 ? 1 : frames - 1)) % frames;
    nextAt.value = now + 80 + Math.random() * 90;
  }, false);
  useEffect(() => {
    cb.setActive(!!anim && !reduce);
    return () => cb.setActive(false);
  }, [anim, reduce, cb]);

  const k = width / tier.art.w;
  const fw = anim ? anim.box.w * k : 0;
  const strip = useAnimatedStyle(() => ({
    transform: [{ translateX: -frame.value * fw }],
  }));
  const body = useAnimatedStyle(() => {
    const s = clock.value / 1000;
    const stretch = 0.04 * Math.sin(s * 2.9) + 0.02 * Math.sin(s * 7.1);
    return {
      transform: [
        { rotate: `${1.8 * Math.sin(s * 1.7) + 0.9 * Math.sin(s * 4.3)}deg` },
        { scaleY: 1 + stretch },
        { scaleX: 1 - stretch * 0.5 }, // taller is thinner, like a real flame
      ],
    };
  });

  if (!anim) {
    return <Image source={tier.source} style={[{ width, height }, style]} contentFit="contain" transition={0} accessibilityIgnoresInvertColors />;
  }
  return (
    <View style={[{ width, height }, style]}>
      <Image source={anim.book} style={{ width, height }} contentFit="fill" transition={0} accessibilityIgnoresInvertColors />
      <Animated.View
        style={[
          { position: 'absolute', left: anim.box.x * k, top: anim.box.y * k, width: fw, height: anim.box.h * k, overflow: 'hidden', transformOrigin: 'bottom' },
          body,
        ]}
      >
        <Animated.View style={[{ width: fw * anim.frames, height: '100%' }, strip]}>
          <Image source={anim.flame} style={{ width: '100%', height: '100%' }} contentFit="fill" transition={0} accessibilityIgnoresInvertColors />
        </Animated.View>
      </Animated.View>
    </View>
  );
}
