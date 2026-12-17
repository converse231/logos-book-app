import { memo, useEffect } from 'react';
import { StyleSheet, Text, View, type AccessibilityActionEvent } from 'react-native';
import { Image } from 'expo-image';
import Animated, {
  useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, type SharedValue,
} from 'react-native-reanimated';
import { FONTS } from '@/theme/tokens';
import { CURIOS, TIER_LOOK, curioTier, type CurioKey } from '@/components/curio/curios';
import { COVER_RATIO, LEAN_DEG, AIR, contrast, hashOf, inkOn, type Placed } from '@/lib/shelf/shelf';

// The things on a shelf, drawn. Geometry comes from lib/shelf; these only paint
// what they are handed. Taps, drags and pinches are handled once, by the case
// (components/shelf/Bookcase.tsx), so nothing here is a Pressable: each piece is
// an accessible element with actions instead.
//
// Spines without a photo are bound in "cloth": the cover's colour, its second
// colour for bands and type, one of five bindings picked by the title. Flat
// Paper & Ink, not a photo imitation, so drawn and photographed spines still
// read as one shelf.

const INK = '#241E19';
const GLOW = require('@/assets/jar/glow.webp');

export interface SpineArt {
  title: string;
  author: string;
  color: string;
  accent?: string;
  photo?: string | null;
  flip?: boolean;
  cover?: string | null;
  /** Tall books are bound as hardbacks: hinge grooves down the spine. */
  hard?: boolean;
}

/** Books slide to their new place when the shelf reflows. */
export type Settle = React.ComponentProps<typeof Animated.View>['layout'];

/** Lay `w`×`h` content into a box turned by `deg` (multiples of 90). */
function Turned({ w, h, deg, children }: { w: number; h: number; deg: number; children: React.ReactNode }) {
  const side = deg % 180 !== 0;
  const W = side ? h : w;
  const H = side ? w : h;
  return (
    <View style={{ width: W, height: H }}>
      <View style={{ position: 'absolute', width: w, height: h, left: (W - w) / 2, top: (H - h) / 2, transform: [{ rotate: `${deg}deg` }] }}>
        {children}
      </View>
    </View>
  );
}

const FONT = [FONTS.serifBold, FONTS.displayBold, FONTS.monoBold] as const;

/** An upright spine, w×h. */
export const SpineFace = memo(function SpineFace({ w, h, art }: { w: number; h: number; art: SpineArt }) {
  const shade = (
    <>
      <View style={[styles.shine, { left: w * 0.12, width: Math.max(1, w * 0.14) }]} />
      <View style={[styles.shadeR, { width: Math.max(1, w * 0.16) }]} />
      <View style={styles.head} />
    </>
  );
  if (art.photo) {
    return (
      <View style={[styles.spine, { width: w, height: h, backgroundColor: art.color }]}>
        <Image source={{ uri: art.photo }} style={[StyleSheet.absoluteFill, art.flip && styles.turn]} contentFit="fill" transition={0} />
        <View style={[styles.shadeR, { width: Math.max(1, w * 0.12) }]} />
      </View>
    );
  }

  const seed = hashOf(art.title);
  const accent = art.accent ?? inkOn(art.color);
  const ink = contrast(accent, art.color) >= 3 ? accent : inkOn(art.color);
  const words = art.title.split(/\s+/).filter(Boolean);
  const surname = (art.author.trim().split(/\s+/).pop() ?? '').toUpperCase();

  // Wide spine, short title: set it across, the way hardbacks often are.
  let across = 0;
  if (w >= 26 && words.length <= 3 && words.every((x) => x.length <= 10)) {
    across = Math.min(14, w * 0.3, ...words.map((x) => (w * 0.84) / (x.length * 0.66)));
    if (across < 7 || words.length * across * 1.2 > h * 0.5) across = 0;
  }
  const binding = across ? 4 : seed % 4;
  const upper = binding !== 0;
  const font = FONT[binding === 0 ? 0 : binding === 3 ? 2 : 1];

  // Type sits between the bands, never across them.
  const padStart = h * (binding === 0 ? 0.15 : binding === 1 ? 0.17 : 0.08);
  const padEnd = h * (binding === 2 ? 0.3 : binding === 0 ? 0.11 : 0.08);
  const withAuthor = !!surname && h > 90 && binding !== 2;
  // Shrink a long title to fit its spine before it has to be cut: ~0.72em per
  // capital (bold grotesk runs wide), ~0.55em mixed case.
  const room = h - padStart - padEnd - (withAuthor ? surname.length * w * 0.3 + 6 : 0);
  const size = Math.min(13, w * 0.46, room / (Math.max(4, art.title.length) * (upper ? 0.72 : 0.55)));
  const showType = w >= 7 && size >= 5.8;

  return (
    <View style={[styles.spine, { width: w, height: h, backgroundColor: art.color }]}>
      {art.hard ? (
        <>
          <View style={[styles.groove, { left: Math.max(2, w * 0.1) }]} />
          <View style={[styles.groove, { right: Math.max(2, w * 0.1) }]} />
        </>
      ) : null}
      {binding === 0 ? (
        <>
          <View style={[styles.band, { top: h * 0.06, backgroundColor: accent }]} />
          <View style={[styles.band, { top: h * 0.06 + 4, backgroundColor: accent }]} />
          <View style={[styles.band, { bottom: h * 0.06, backgroundColor: accent }]} />
        </>
      ) : binding === 1 ? (
        <View style={[styles.cap, { height: h * 0.13, backgroundColor: accent }]}>
          <View style={[styles.mark, { backgroundColor: art.color, width: Math.min(8, w * 0.34), height: Math.min(8, w * 0.34) }]} />
        </View>
      ) : binding === 2 ? (
        <View style={[styles.wide, { top: h * 0.74, height: h * 0.09, backgroundColor: accent }]} />
      ) : binding === 3 ? (
        <View style={[styles.dot, { bottom: h * 0.045, backgroundColor: accent, width: Math.min(7, w * 0.4), height: Math.min(7, w * 0.4) }]} />
      ) : (
        <>
          <View style={[styles.band, { top: h * 0.05, backgroundColor: accent }]} />
          <View style={[styles.band, { top: h * 0.58, backgroundColor: accent }]} />
        </>
      )}

      {binding === 4 ? (
        <View style={[styles.across, { top: h * 0.09, height: h * 0.47 }]}>
          {words.map((x, i) => (
            <Text key={i} style={[styles.acrossText, { fontSize: across, color: ink }]} numberOfLines={1} allowFontScaling={false}>
              {x.toUpperCase()}
            </Text>
          ))}
        </View>
      ) : showType ? (
        <View style={StyleSheet.absoluteFill}>
          <Turned w={h} h={w} deg={art.flip ? 270 : 90}>
            <View style={[styles.typeRow, { paddingLeft: padStart, paddingRight: padEnd }]}>
              <Text style={[styles.title, { fontFamily: font, fontSize: size, color: ink, letterSpacing: upper ? 0.5 : 0 }]} numberOfLines={1} allowFontScaling={false}>
                {upper ? art.title.toUpperCase() : art.title}
              </Text>
              {withAuthor ? (
                <Text style={[styles.author, { fontSize: Math.max(5, size * 0.72), color: ink }]} numberOfLines={1} allowFontScaling={false}>
                  {surname}
                </Text>
              ) : null}
            </View>
          </Turned>
        </View>
      ) : null}
      {binding === 4 && surname && h > 90 ? (
        <Text style={[styles.acrossAuthor, { top: h * 0.66, fontSize: Math.max(6, across * 0.62), color: ink }]} numberOfLines={1} allowFontScaling={false}>
          {surname}
        </Text>
      ) : null}
      {shade}
    </View>
  );
});

/** A cover facing out. Falls back to a bound cover in the book's colour. */
function CoverFace({ w, h, art }: { w: number; h: number; art: SpineArt }) {
  return (
    <View style={[styles.cover, { width: w, height: h, backgroundColor: art.color }]}>
      {art.cover ? (
        <Image source={{ uri: art.cover }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" transition={150} />
      ) : (
        <View style={styles.coverText}>
          <Text style={[styles.coverTitle, { color: art.accent ?? inkOn(art.color), fontSize: Math.max(9, w * 0.13) }]} numberOfLines={4} allowFontScaling={false}>
            {art.title}
          </Text>
        </View>
      )}
      <View style={styles.coverSpine} />
    </View>
  );
}

/** A bookmark poking out of the top of a book in progress. */
function Ribbon({ bw, bh, ribbon }: { bw: number; bh: number; ribbon: number | 'ribbon' }) {
  if (ribbon === 'ribbon') {
    const rw = Math.max(3, Math.min(7, bw * 0.3));
    return <View style={[styles.ribbon, { width: rw, height: bh * 0.26, left: bw * 0.58 - rw / 2, top: -bh * 0.12 }]} />;
  }
  const s = Math.max(26, Math.min(54, bh * 0.36));
  return (
    <Image source={ribbon} style={{ position: 'absolute', width: s, height: s, left: bw / 2 - s * 0.42, top: -s * 0.5 }} contentFit="contain" transition={0} />
  );
}

/** The selected thing slides up out of the row. One animated instance at a time. */
function Lift({ children }: { children: React.ReactNode }) {
  const reduce = useReducedMotion();
  const y = useSharedValue(0);
  useEffect(() => {
    y.value = reduce ? -10 : withSpring(-12, { damping: 14, stiffness: 240 });
  }, [reduce, y]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return <Animated.View style={[StyleSheet.absoluteFill, style]}>{children}</Animated.View>;
}

/** What a book looks like in its pose, inside its slot. Also used for the drag ghost. */
export function BookBody({ slot, art, ribbon }: { slot: Placed; art: SpineArt; ribbon: number | 'ribbon' | null }) {
  const bw = slot.bw!;
  const bh = slot.bh!;
  if (slot.pose === 'face') {
    const cw = bh * COVER_RATIO;
    return (
      <View style={{ position: 'absolute', left: AIR, bottom: 0, width: cw, height: bh }}>
        {ribbon != null ? <Ribbon bw={cw} bh={bh} ribbon={ribbon} /> : null}
        <CoverFace w={cw} h={bh} art={art} />
      </View>
    );
  }
  if (slot.pose === 'lean') {
    const t = (LEAN_DEG * Math.PI) / 180;
    const left = slot.leanLeft ? bh * Math.sin(t) : slot.w - bh * Math.sin(t) - bw - 1;
    return (
      <View
        style={{
          position: 'absolute', left, bottom: 0, width: bw, height: bh,
          transformOrigin: slot.leanLeft ? 'left bottom' : 'right bottom',
          transform: [{ rotate: `${slot.leanLeft ? -LEAN_DEG : LEAN_DEG}deg` }],
        }}
      >
        {ribbon != null ? <Ribbon bw={bw} bh={bh} ribbon={ribbon} /> : null}
        <SpineFace w={bw} h={bh} art={art} />
      </View>
    );
  }
  return (
    <View style={{ position: 'absolute', left: 0, bottom: 0, width: bw, height: bh }}>
      {ribbon != null ? <Ribbon bw={bw} bh={bh} ribbon={ribbon} /> : null}
      <SpineFace w={bw} h={bh} art={art} />
    </View>
  );
}

const BOOK_ACTIONS = [
  { name: 'activate' },
  { name: 'earlier', label: 'Move earlier' },
  { name: 'later', label: 'Move later' },
];

export interface BookPieceProps {
  slot: Placed;
  /** Where the slot's shelf surface is, within the case. */
  floor: number;
  left: number;
  art: SpineArt;
  ribbon: number | 'ribbon' | null;
  selected: boolean;
  /** Being dragged: a faint outline stays behind. */
  lifted: boolean;
  label: string;
  onAction: (key: string, action: string) => void;
  layout?: Settle;
}

/** One book in its slot: upright, leaning or face out. */
export const BookPiece = memo(function BookPiece({ slot, floor, left, art, ribbon, selected, lifted, label, onAction, layout }: BookPieceProps) {
  const body = <BookBody slot={slot} art={art} ribbon={ribbon} />;
  return (
    <Animated.View
      layout={layout}
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      accessibilityActions={BOOK_ACTIONS}
      onAccessibilityAction={(e: AccessibilityActionEvent) => onAction(slot.key, e.nativeEvent.actionName)}
      style={{ position: 'absolute', left: left + slot.x, top: floor - slot.h, width: slot.w, height: slot.h, opacity: lifted ? 0.22 : 1 }}
    >
      {selected ? <Lift>{body}</Lift> : body}
    </Animated.View>
  );
});

/** A book lying on its side, spine type reading left to right. */
export function LyingBook({ len, thick, art }: { len: number; thick: number; art: SpineArt }) {
  return (
    <Turned w={thick} h={len} deg={-90}>
      <SpineFace w={thick} h={len} art={art} />
    </Turned>
  );
}

/** Books lying flat, one on another. Each is its own element. */
export const PilePiece = memo(function PilePiece({
  slot, floor, left, artOf, selectedId, liftedId, labelOf, onAction, layout,
}: {
  slot: Placed;
  floor: number;
  left: number;
  artOf: (id: string) => SpineArt;
  selectedId: string | null;
  liftedId: string | null;
  labelOf: (id: string) => string;
  onAction: (key: string, action: string) => void;
  layout?: Settle;
}) {
  let y = 0;
  return (
    <Animated.View layout={layout} style={{ position: 'absolute', left: left + slot.x, top: floor - slot.h, width: slot.w, height: slot.h }}>
      {slot.pile!.map((p) => {
        const bottom = y;
        y += p.thick;
        const sel = selectedId === p.id;
        return (
          <View
            key={p.id}
            accessible
            accessibilityRole="button"
            accessibilityLabel={labelOf(p.id)}
            accessibilityState={{ selected: sel }}
            accessibilityActions={BOOK_ACTIONS}
            onAccessibilityAction={(e) => onAction(p.id, e.nativeEvent.actionName)}
            style={{
              position: 'absolute', bottom, height: p.thick, width: p.len,
              left: (slot.w - p.len) / 2 + p.dx + (sel ? 10 : 0),
              opacity: liftedId === p.id ? 0.22 : 1,
            }}
          >
            <LyingBook len={p.len} thick={p.thick} art={artOf(p.id)} />
          </View>
        );
      })}
    </Animated.View>
  );
});

const DECOR_ACTIONS = [{ name: 'activate' }, { name: 'bigger', label: 'Bigger' }, { name: 'smaller', label: 'Smaller' }];

/** A curio's art with its tier glow. Also the drag ghost. */
export function CurioArt({ curioKey, count, size }: { curioKey: CurioKey; count: number; size: number }) {
  const look = TIER_LOOK[Math.max(0, curioTier(count).index)];
  return (
    <View style={{ width: size, height: size }}>
      {look.glow > 0 ? (
        <Image
          source={GLOW}
          style={[StyleSheet.absoluteFill, { opacity: look.glow, transform: [{ scale: look.scale }] }]}
          contentFit="contain"
          tintColor={look.tint}
          transition={0}
        />
      ) : null}
      <Image source={CURIOS[curioKey].art} style={StyleSheet.absoluteFill} contentFit="contain" transition={0} />
    </View>
  );
}

/** A curio standing on a shelf. While selected, a pinch scales it live. */
export const CurioPiece = memo(function CurioPiece({
  curioKey, count, x, floor, size, selected, lifted, live, onAction,
}: {
  curioKey: CurioKey;
  count: number;
  x: number;
  floor: number;
  size: number;
  selected: boolean;
  lifted: boolean;
  /** Live pinch factor while selected. */
  live: SharedValue<number>;
  onAction: (key: string, action: string) => void;
}) {
  const pinch = useAnimatedStyle(() => ({ transform: [{ scale: selected ? live.value : 1 }] }));
  const art = (
    <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: 'left bottom' }, pinch]}>
      <CurioArt curioKey={curioKey} count={count} size={size} />
    </Animated.View>
  );
  return (
    <View
      accessible
      accessibilityRole="button"
      accessibilityLabel={`${CURIOS[curioKey].name}, decoration`}
      accessibilityState={{ selected }}
      accessibilityActions={DECOR_ACTIONS}
      onAccessibilityAction={(e) => onAction(`c:${curioKey}`, e.nativeEvent.actionName)}
      style={{ position: 'absolute', left: x, top: floor - size, width: size, height: size, opacity: lifted ? 0 : 1 }}
    >
      {selected ? <Lift>{art}</Lift> : art}
    </View>
  );
});

const styles = StyleSheet.create({
  spine: {
    borderWidth: 1,
    borderColor: 'rgba(36,30,25,0.9)',
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
    overflow: 'hidden',
  },
  turn: { transform: [{ rotate: '180deg' }] },
  band: { position: 'absolute', left: 0, right: 0, height: 1.5 },
  cap: { position: 'absolute', left: 0, right: 0, top: 0, alignItems: 'center', justifyContent: 'center' },
  mark: { borderRadius: 99 },
  wide: { position: 'absolute', left: 0, right: 0 },
  dot: { position: 'absolute', alignSelf: 'center', borderRadius: 99 },
  groove: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(0,0,0,0.22)' },
  typeRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { flexShrink: 1 },
  author: { marginLeft: 'auto', fontFamily: FONTS.uiSemiBold, letterSpacing: 0.6, opacity: 0.9 },
  across: { position: 'absolute', left: 2, right: 2, alignItems: 'center', justifyContent: 'center' },
  acrossText: { fontFamily: FONTS.displayBold, letterSpacing: 0.3, textAlign: 'center' },
  acrossAuthor: { position: 'absolute', left: 2, right: 2, textAlign: 'center', fontFamily: FONTS.uiSemiBold, letterSpacing: 0.6 },
  shine: { position: 'absolute', top: 0, bottom: 0, backgroundColor: 'rgba(255,255,255,0.16)' },
  shadeR: { position: 'absolute', top: 0, bottom: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.2)' },
  head: { position: 'absolute', top: 0, left: 0, right: 0, height: 1.5, backgroundColor: 'rgba(0,0,0,0.25)' },
  cover: {
    borderWidth: 1.5,
    borderColor: INK,
    borderRadius: 3,
    overflow: 'hidden',
    boxShadow: '3px 3px 0px rgba(0,0,0,0.45)',
  },
  coverSpine: { position: 'absolute', left: 3, top: 0, bottom: 0, width: 1.5, backgroundColor: 'rgba(0,0,0,0.18)' },
  coverText: { flex: 1, padding: 6, justifyContent: 'center' },
  coverTitle: { fontFamily: FONTS.serifBold, textAlign: 'center' },
  ribbon: {
    position: 'absolute',
    backgroundColor: '#F0764F',
    borderWidth: 1,
    borderColor: INK,
    borderTopLeftRadius: 1,
    borderTopRightRadius: 1,
  },
});
