import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { Image } from 'expo-image';
import { BASE_H, BASE_W, layerBox, type ClosetItem, type SlotKey } from './items';
import { ITEM } from './catalog';
import { BASE_FACES } from './art.generated';

export type Outfit = Partial<Record<SlotKey, string>>;
export type Face = keyof typeof BASE_FACES;

const FACES = Object.keys(BASE_FACES) as Face[];

/**
 * Q wearing an outfit: the dress-up base with each item composited by layerBox()
 * (components/closet/items.ts — the same maths scripts/check-closet-fit.js renders).
 *
 * Motion, all on the UI thread:
 *  - every item ARRIVES — it drops onto Q with a little squash — the moment it is
 *    put on, because it is keyed by id, so a swap is a fresh mount;
 *  - `react` (0→1→0, driven by the screen) makes the whole of Q hop and wiggle;
 *  - `face` swaps the expression. All five faces are mounted and only opacity
 *    changes, so a blink or a grin is instant: switching an Image's source would
 *    decode on the swap and flash. They are pixel-aligned edits of one image
 *    (verified), so the clothes never move when the face does.
 */
export function DressedQ({
  outfit,
  width,
  react,
  face = 'neutral',
}: {
  outfit: Outfit;
  width: number;
  /** Whole-body reaction, 0 at rest. */
  react?: SharedValue<number>;
  face?: Face;
}) {
  const k = width / BASE_W;
  const height = BASE_H * k;
  const layers = (Object.values(outfit).filter(Boolean) as string[])
    .map((id) => ITEM[id])
    .filter(Boolean)
    .map((item) => ({ item, box: layerBox(item) }));
  const front = layers.sort((a, b) => a.box.z - b.box.z);

  const zero = useSharedValue(0);
  const r = react ?? zero;
  const bodyStyle = useAnimatedStyle(() => ({
    // Hop with squash-and-stretch: up and narrow, then down. Origin at the feet
    // so he stays standing on his ground line.
    transform: [
      { translateY: height / 2 },
      { translateY: -r.value * 16 },
      { scaleY: 1 + r.value * 0.05 },
      { scaleX: 1 - r.value * 0.035 },
      { rotate: `${Math.sin(r.value * Math.PI * 2) * 3}deg` },
      { translateY: -height / 2 },
    ],
  }));

  return (
    <Animated.View style={[{ width, height }, bodyStyle]}>
      {FACES.map((f) => (
        <Image
          key={f}
          source={BASE_FACES[f]}
          style={[StyleSheet.absoluteFill, { opacity: f === face ? 1 : 0 }]}
          contentFit="contain"
          transition={0}
          accessible={false}
        />
      ))}
      {front.map((l) => (
        <Layer key={l.item.id} item={l.item} box={l.box} k={k} />
      ))}
    </Animated.View>
  );
}

function Layer({
  item,
  box,
  k,
}: {
  item: ClosetItem;
  box: ReturnType<typeof layerBox>;
  k: number;
}) {
  const reduce = useReducedMotion();
  const drop = useSharedValue(reduce ? 1 : 0);
  useEffect(() => {
    if (reduce) return;
    // Falls on from just above, lands with a squash, settles. ~360ms all in.
    drop.value = withSequence(
      withTiming(1, { duration: 200, easing: Easing.in(Easing.quad) }),
      withSpring(1, { damping: 9, stiffness: 260 })
    );
  }, [drop, reduce]);

  const style = useAnimatedStyle(() => {
    const d = drop.value;
    return {
      // A try-on is a touch translucent: it is on Q, but not yet his.
      opacity: Math.min(1, d * 2.5),
      transform: [
        { translateY: (1 - d) * -38 * k },
        { scale: 1.12 - d * 0.12 },
        { rotate: `${box.rotate}deg` },
      ],
    };
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: 'absolute', left: box.left * k, top: box.top * k, width: box.w * k, height: box.h * k }, style]}
    >
      <Image source={item.src} style={StyleSheet.absoluteFill} contentFit="contain" transition={0} />
    </Animated.View>
  );
}

/** An item's art filling its parent, kept to its own proportions. */
export function ItemPicture({ item }: { item: ClosetItem }) {
  return (
    <View style={StyleSheet.absoluteFill}>
      <Image source={item.src} style={StyleSheet.absoluteFill} contentFit="contain" transition={0} />
    </View>
  );
}
