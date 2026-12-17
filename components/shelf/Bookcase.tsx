import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import * as Haptics from 'expo-haptics';
import Animated, {
  Easing, LinearTransition, runOnJS, scrollTo, useAnimatedStyle, useFrameCallback, useReducedMotion,
  useSharedValue, withSequence, withSpring, withTiming, type AnimatedRef, type SharedValue,
} from 'react-native-reanimated';
import type { CurioKey } from '@/components/curio/curios';
import { CURIOS } from '@/components/curio/curios';
import { BookBody, BookPiece, CurioArt, CurioPiece, LyingBook, PilePiece } from './ShelfPieces';
import { backById, finishById } from './finishes';
import type { ShelfData } from './useShelf';
import {
  SCALE_MAX, SCALE_MIN, decorSize, gapsFor, landingRow, layoutRows, moveEntry, type Placed, type Row,
} from '@/lib/shelf/shelf';

// A standing bookcase: crown, sides, a back panel, boards, a plinth on feet.
// Books flow shelf by shelf; curios stand where they were put down.
//
// Every touch goes through ONE gesture detector on the whole case, hit-tested on
// the UI thread against the rectangles the layout produced:
//   tap        select (or clear)
//   hold+drag  a book: the shelf reflows live around where it would go, and on
//              release it settles into the gap that opened. A curio: moves
//              freely, and on release falls onto the shelf below it.
//   pinch      resize the selected curio.
// Near the top or bottom of the screen a drag scrolls the page.

const INK = '#241E19';
export const CASE = { over: 6, side: 14, crown: 22, base: 30, board: 12, pad: 8 } as const;

export interface CaseGeo {
  rows: Row[];
  shelves: number;
  /** y of each shelf's top surface, in case coordinates. */
  boards: number[];
  /** Air above the tallest books. */
  air: number;
  roomW: number;
  /** x of the books' room. */
  left: number;
  height: number;
}

export function computeCase(shelf: Pick<ShelfData, 'measure' | 'doc' | 'owned'>, width: number, H: number, seq?: string[]): CaseGeo {
  const { over, side, crown, base, board, pad } = CASE;
  const roomW = width - 2 * (over + side + pad);
  const air = Math.round(H * 0.18);
  const decor = shelf.doc.decor.filter((d) => shelf.owned.has(d.key));
  const blocked = (row: number): [number, number][] =>
    decor
      .filter((d) => d.row === row)
      .map((d) => {
        const s = decorSize(d.scale, H);
        const x = Math.min(d.x * roomW, roomW - s);
        return [x - 3, x + s + 3];
      });
  let measured = shelf.measure(H);
  if (seq) {
    const at = new Map(measured.map((m) => [m.key, m]));
    measured = seq.map((k) => at.get(k)!).filter(Boolean);
  }
  const rows = layoutRows(measured, roomW, H * 0.9, blocked);
  const shelves = Math.max(rows.length + shelf.doc.extra, ...decor.map((d) => d.row + 1), 3);
  const CH = air + H + board;
  const boards = Array.from({ length: shelves }, (_, i) => crown + i * CH + air + H);
  return { rows, shelves, boards, air, roomW, left: over + side + pad, height: crown + shelves * CH + base };
}

/** Hit-testing rectangles. t: 0 book, 1 curio, 2 a book in a pile. */
type Rect = { k: string; t: 0 | 1 | 2; x: number; y: number; w: number; h: number };
type GapPt = { r: number; x: number; b: string };

function hitAt(rects: Rect[], x: number, y: number): number {
  'worklet';
  let best = -1;
  let bestD = 1e9;
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    const cx = r.x + r.w / 2;
    // Thin spines get a finger-wide target.
    const half = Math.max(r.w, 22) / 2 + 4;
    if (x < cx - half || x > cx + half || y < r.y - 10 || y > r.y + r.h + 6) continue;
    const d = Math.abs(x - cx) - (r.t === 1 ? 1000 : 0);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function nearestGap(gaps: GapPt[], boards: number[], H: number, x: number, y: number): number {
  'worklet';
  let row = 0;
  let rowD = 1e9;
  for (let r = 0; r < boards.length; r++) {
    const d = Math.abs(y - (boards[r] - H / 2));
    if (d < rowD) {
      rowD = d;
      row = r;
    }
  }
  let best = -1;
  let bestD = 1e9;
  for (let i = 0; i < gaps.length; i++) {
    if (gaps[i].r !== row) continue;
    const d = Math.abs(gaps[i].x - x);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

export interface ScrollLink {
  ref: AnimatedRef<Animated.ScrollView>;
  offset: SharedValue<number>;
  max: SharedValue<number>;
  /** 1 while a drag or pinch owns the touch; the page stops scrolling. */
  locked: SharedValue<number>;
  /** Window y of the scroller's visible top and bottom (minus the dock). */
  top: number;
  bottom: number;
}

interface Props {
  shelf: ShelfData;
  width: number;
  /** Book room per shelf. */
  H: number;
  interactive?: boolean;
  sel?: string | null;
  onSelect?: (key: string | null) => void;
  /** A book was dropped: the new order. */
  onOrder?: (order: string[]) => void;
  onPlaceDecor?: (key: string, row: number, x: number) => void;
  onScaleDecor?: (key: string, scale: number) => void;
  /** Screen-reader actions on a piece. */
  onAction?: (key: string, action: string) => void;
  scroll?: ScrollLink;
  /** Show only these shelves (the share card's "one shelf"). */
  only?: number;
}

export const Bookcase = memo(function Bookcase({
  shelf, width, H, interactive = false, sel = null, onSelect, onOrder, onPlaceDecor, onScaleDecor, onAction, scroll, only,
}: Props) {
  const reduce = useReducedMotion();
  const finish = finishById(shelf.doc.finish);
  const back = backById(shelf.doc.back);

  // While a book is dragged the shelf is laid out in its preview order.
  const [preview, setPreview] = useState<string[] | null>(null);
  const [drag, setDrag] = useState<Rect | null>(null);
  const seq = preview ?? shelf.seq;
  const full = useMemo(() => computeCase(shelf, width, H, seq), [shelf, width, H, seq]);

  // One shelf only: lay out the whole case, then draw a one-shelf case of it.
  const geo: CaseGeo = useMemo(() => {
    if (only == null) return full;
    const r = Math.min(only, full.shelves - 1);
    return { ...full, rows: [full.rows[r] ?? { items: [] }], shelves: 1, boards: [full.boards[0]], height: CASE.crown + full.air + H + CASE.board + CASE.base };
  }, [full, only, H]);
  const onlyRow = only == null ? null : Math.min(only, full.shelves - 1);

  const { over, side, crown, base, board } = CASE;
  const CH = geo.air + H + board;
  const bottomBoard = geo.boards[geo.shelves - 1];
  const caseH = crown + geo.shelves * CH + base;

  // ── Everything a finger can hit ─────────────────────────────────────────────
  const decorShown = useMemo(
    () =>
      shelf.doc.decor
        .filter((d) => shelf.owned.has(d.key) && d.key in CURIOS && (onlyRow == null || d.row === onlyRow))
        .map((d) => {
          const s = decorSize(d.scale, H);
          const row = onlyRow == null ? d.row : 0;
          return { ...d, row, size: s, px: geo.left + Math.min(d.x * geo.roomW, geo.roomW - s) };
        }),
    [shelf.doc.decor, shelf.owned, H, geo, onlyRow]
  );

  const rects = useMemo(() => {
    const out: Rect[] = [];
    geo.rows.forEach((row, r) => {
      const floor = geo.boards[r];
      for (const it of row.items) {
        if (it.kind === 'pile') {
          let y = 0;
          for (const p of it.pile!) {
            out.push({ k: p.id, t: 2, x: geo.left + it.x + (it.w - p.len) / 2 + p.dx, y: floor - y - p.thick, w: p.len, h: p.thick });
            y += p.thick;
          }
        } else out.push({ k: it.key, t: 0, x: geo.left + it.x, y: floor - it.h, w: it.w, h: it.h });
      }
    });
    for (const d of decorShown) out.push({ k: `c:${d.key}`, t: 1, x: d.px, y: geo.boards[d.row] - d.size, w: d.size, h: d.size });
    return out;
  }, [geo, decorShown]);

  const gaps = useMemo(
    () => gapsFor(geo.rows, geo.shelves).map((g) => ({ r: g.row, x: geo.left + g.x, b: g.before ?? '' })),
    [geo]
  );
  const slotByKey = useMemo(() => {
    const m = new Map<string, Placed>();
    for (const row of geo.rows) for (const it of row.items) if (it.kind === 'book') m.set(it.key, it);
    return m;
  }, [geo]);

  const gapAt = useSharedValue(-1);
  /** What was picked up, as it was then: the layout reflows under a dragged book. */
  const held = useSharedValue<Rect | null>(null);
  const rectsSV = useSharedValue<Rect[]>([]);
  const gapsSV = useSharedValue<GapPt[]>([]);
  const boardsSV = useSharedValue<number[]>([]);
  useEffect(() => {
    rectsSV.value = rects;
    gapsSV.value = gaps;
    boardsSV.value = geo.boards;
    // Gap indices refer to the old layout; let the next move find its gap again.
    gapAt.value = -1;
  }, [rects, gaps, geo.boards, rectsSV, gapsSV, boardsSV, gapAt]);

  // ── Drag state on the UI thread ─────────────────────────────────────────────
  const active = useSharedValue(-1);
  const kind = useSharedValue(0);
  const sx = useSharedValue(0);
  const sy = useSharedValue(0);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const absY = useSharedValue(0);
  const scroll0 = useSharedValue(0);
  const lift = useSharedValue(0);
  const squash = useSharedValue(0);
  const settling = useSharedValue(0);
  const live = useSharedValue(1);
  const pinchKey = useSharedValue('');
  const pinching = useSharedValue(0);
  const selDecor = sel?.startsWith('c:') ? sel : '';
  useEffect(() => {
    pinchKey.value = selDecor;
  }, [selDecor, pinchKey]);

  const dragKey = useRef<string | null>(null);
  const seqRef = useRef(shelf.seq);
  seqRef.current = preview ?? shelf.seq;

  const begin = useCallback(
    (r: Rect) => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      dragKey.current = r.k;
      setDrag(r);
      if (r.t !== 1) setPreview(shelf.seq);
    },
    [shelf.seq]
  );
  const hover = useCallback((before: string) => {
    const key = dragKey.current;
    if (!key) return;
    const next = moveEntry(seqRef.current, key, before || null);
    if (next.join() === seqRef.current.join()) return;
    Haptics.selectionAsync();
    setPreview(next);
  }, []);
  const endBook = useCallback(() => {
    const order = seqRef.current;
    if (order.join() !== shelf.seq.join()) onOrder?.(order);
    dragKey.current = null;
    setDrag(null);
    setPreview(null);
  }, [onOrder, shelf.seq]);
  const land = useCallback(
    (row: number, x: number) => {
      const key = dragKey.current;
      dragKey.current = null;
      if (key && row >= 0) onPlaceDecor?.(key.slice(2), onlyRow ?? row, x);
      setDrag(null);
    },
    [onPlaceDecor, onlyRow]
  );
  const thud = useCallback(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light), []);
  const tapKey = useCallback((k: string) => onSelect?.(k || null), [onSelect]);
  const commitScale = useCallback(
    (key: string, f: number) => {
      const d = shelf.doc.decor.find((e) => `c:${e.key}` === key);
      const next = d ? Math.min(SCALE_MAX, Math.max(SCALE_MIN, d.scale * f)) : null;
      // The live pinch is dropped when the new scale arrives (the selScale
      // effect), not now, or the curio snaps to its old size for a frame.
      if (d && next !== d.scale) onScaleDecor?.(d.key, next!);
      else live.value = 1;
    },
    [shelf.doc.decor, onScaleDecor, live]
  );

  // After a book drop the preview layout is in place: glide the ghost onto the
  // gap it opened, then hand over to the real book.
  const settleBook = useCallback(() => {
    const k = dragKey.current;
    const r = drag;
    const to = k ? rects.find((e) => e.k === k) : null;
    if (!r || !to) return endBook();
    const dy = to.y - r.y - ((scroll?.offset.value ?? 0) - scroll0.value);
    const done = () => {
      'worklet';
      settling.value = 0;
      runOnJS(endBook)();
    };
    if (reduce) {
      tx.value = to.x - r.x;
      ty.value = dy;
      return endBook();
    }
    // Set only on the animated path: the spring's callback is what clears it,
    // and a flag left set ignores every later tap and drag.
    settling.value = 1;
    tx.value = withSpring(to.x - r.x, { damping: 22, stiffness: 320 });
    ty.value = withSpring(dy, { damping: 22, stiffness: 320 }, (f) => f && done());
    lift.value = withTiming(0, { duration: 180 });
  }, [drag, rects, endBook, reduce, scroll, scroll0, tx, ty, lift, settling]);

  // The gesture is built once; it reaches the latest JS state through this ref,
  // so a re-render mid-drag never swaps the handler under the finger.
  const js = useRef({ begin, hover, settleBook, land, thud, tapKey, commitScale });
  js.current = { begin, hover, settleBook, land, thud, tapKey, commitScale };
  const fire = useCallback((name: keyof typeof js.current, a?: unknown, b?: unknown) => {
    (js.current[name] as (a?: unknown, b?: unknown) => void)(a, b);
  }, []);

  const H_ = H;
  const left = geo.left;
  const roomW = geo.roomW;
  // Pinch limits for the selected curio, so the live preview never promises a
  // size the drop will not keep.
  const pinchBase = useSharedValue(1);
  const selScale = shelf.doc.decor.find((d) => `c:${d.key}` === selDecor)?.scale ?? 1;
  useEffect(() => {
    pinchBase.value = selScale;
    live.value = 1;
  }, [selScale, pinchBase, live]);

  const track = () => {
    'worklet';
    if (kind.value === 1 || active.value < 0) return;
    const dy = (scroll ? scroll.offset.value : 0) - scroll0.value;
    const i = nearestGap(gapsSV.value, boardsSV.value, H_, sx.value + tx.value, sy.value + ty.value + dy);
    if (i >= 0 && i !== gapAt.value) {
      gapAt.value = i;
      runOnJS(fire)('hover', gapsSV.value[i].b);
    }
  };

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .enabled(interactive)
      .maxPointers(1)
      .activateAfterLongPress(230)
      .onStart((e) => {
        if (settling.value) return;
        const i = hitAt(rectsSV.value, e.x, e.y);
        if (i < 0) {
          active.value = -1;
          return;
        }
        const r = rectsSV.value[i];
        active.value = i;
        held.value = r;
        kind.value = r.t;
        sx.value = e.x;
        sy.value = e.y;
        tx.value = 0;
        ty.value = 0;
        absY.value = e.absoluteY;
        gapAt.value = -1;
        squash.value = 0;
        scroll0.value = scroll ? scroll.offset.value : 0;
        if (scroll) scroll.locked.value = 1;
        lift.value = withSpring(1, { damping: 16, stiffness: 300 });
        runOnJS(fire)('begin', r);
      })
      .onUpdate((e) => {
        if (active.value < 0) return;
        tx.value = e.translationX;
        ty.value = e.translationY;
        absY.value = e.absoluteY;
        track();
      })
      .onEnd(() => {
        if (active.value < 0) return;
        const r = held.value;
        active.value = -1;
        if (scroll) scroll.locked.value = 0;
        if (!r) return;
        if (r.t !== 1) {
          runOnJS(fire)('settleBook');
          return;
        }
        // A curio falls onto the shelf below where it was let go.
        const dy = (scroll ? scroll.offset.value : 0) - scroll0.value;
        const x = Math.min(Math.max(r.x + tx.value, left), left + roomW - r.w);
        const bottom = r.y + r.h + ty.value + dy;
        const row = landingRow(bottom, boardsSV.value);
        const toY = boardsSV.value[row] - (r.y + r.h) - dy;
        const xFrac = roomW > 0 ? (x - left) / roomW : 0;
        settling.value = 1;
        const after = () => {
          'worklet';
          runOnJS(fire)('thud');
          squash.value = withSequence(
            withTiming(1, { duration: 70 }),
            withTiming(0, { duration: 220, easing: Easing.out(Easing.back(2.4)) }, (f) => {
              settling.value = 0;
              if (f) runOnJS(fire)('land', row, xFrac);
            })
          );
        };
        tx.value = withTiming(x - r.x, { duration: 120 });
        lift.value = withTiming(0, { duration: 160 });
        const fall = toY - ty.value;
        if (fall > 4) {
          const ms = Math.min(460, Math.max(140, Math.sqrt(fall) * 26));
          ty.value = withTiming(toY, { duration: ms, easing: Easing.in(Easing.quad) }, (f) => f && after());
        } else {
          ty.value = withSpring(toY, { damping: 20, stiffness: 300 }, (f) => f && after());
        }
      })
      .onFinalize((_e, ok) => {
        // Cancelled mid-drag (a call came in, the system took the touch).
        if (active.value >= 0 && !ok) {
          const r = held.value;
          active.value = -1;
          if (scroll) scroll.locked.value = 0;
          if (r && r.t !== 1) runOnJS(fire)('settleBook');
          else if (r) {
            tx.value = withSpring(0);
            ty.value = withSpring(0, undefined, (f) => f && runOnJS(fire)('land', -1, -1));
          }
        }
      });

    const tap = Gesture.Tap()
      .enabled(interactive)
      .maxDuration(260)
      .maxDistance(10)
      .onEnd((e, ok) => {
        if (!ok || settling.value) return;
        const i = hitAt(rectsSV.value, e.x, e.y);
        runOnJS(fire)('tapKey', i < 0 ? '' : rectsSV.value[i].k);
      });

    const pinch = Gesture.Pinch()
      .enabled(interactive)
      .onStart(() => {
        if (!pinchKey.value || active.value >= 0) return;
        pinching.value = 1;
        if (scroll) scroll.locked.value = 1;
      })
      .onUpdate((e) => {
        if (!pinching.value) return;
        live.value = Math.min(SCALE_MAX / pinchBase.value, Math.max(SCALE_MIN / pinchBase.value, e.scale));
      })
      .onFinalize(() => {
        if (!pinching.value) return;
        pinching.value = 0;
        if (scroll) scroll.locked.value = 0;
        runOnJS(fire)('commitScale', pinchKey.value, live.value);
      });

    return Gesture.Simultaneous(Gesture.Exclusive(pan, tap), pinch);
    // Shared values are stable and JS goes through `fire`; only geometry the
    // worklets close over rebuilds it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interactive, fire, scroll, left, roomW, H_]);

  // Auto-scroll while a drag is near the top or bottom of the screen. Runs only
  // while something is carried.
  const edgeScroll = useFrameCallback(() => {
    if (!scroll || active.value < 0) return;
    const y = absY.value;
    const zone = 80;
    let v = 0;
    if (y < scroll.top + zone) v = -((scroll.top + zone - y) / zone) * 14;
    else if (y > scroll.bottom - zone) v = ((y - (scroll.bottom - zone)) / zone) * 14;
    if (!v) return;
    const next = Math.min(scroll.max.value, Math.max(0, scroll.offset.value + v));
    if (Math.abs(next - scroll.offset.value) < 0.5) return;
    scrollTo(scroll.ref, 0, next, false);
    track();
  }, false);
  useEffect(() => {
    edgeScroll.setActive(!!drag && !!scroll);
  }, [drag, scroll, edgeScroll]);

  const ghostStyle = useAnimatedStyle(() => {
    const dy = (scroll ? scroll.offset.value : 0) - scroll0.value;
    return {
      transform: [
        { translateX: tx.value },
        { translateY: ty.value + dy },
        { scale: 1 + lift.value * 0.07 },
        { scaleY: 1 - squash.value * 0.14 },
        { scaleX: 1 + squash.value * 0.1 },
      ],
    };
  });

  const settle = interactive && !reduce ? LinearTransition.duration(200).easing(Easing.out(Easing.quad)) : undefined;
  const liftedId = drag && drag.t !== 1 ? drag.k : null;
  const labelOf = useCallback(
    (entry: string) => {
      const b = shelf.byId.get(entry.slice(2));
      if (!b) return 'Book';
      const by = b.book.authors[0] ? ` by ${b.book.authors[0]}` : '';
      const state = b.status === 'reading' ? ', reading now' : b.isFavorite ? ', a favourite' : '';
      return `${b.book.title}${by}${state}`;
    },
    [shelf.byId]
  );
  const ribbonOf = (entry: string) => (shelf.byId.get(entry.slice(2))?.status === 'reading' ? shelf.ribbon : null);
  const act = useCallback((key: string, action: string) => onAction?.(key, action), [onAction]);

  const body = (
    <View style={{ width, height: caseH }} collapsable={false}>
      {/* Carcass: sides and the plinth, one block with a hard shadow. */}
      <View
        style={[
          styles.carcass,
          { left: over, width: width - over * 2, top: crown - 2, height: caseH - crown - 6, backgroundColor: finish.frame },
        ]}
      />
      {/* Kick and feet */}
      <View style={[styles.kick, { left: over + side, right: over + side, top: bottomBoard + board, height: base - 14, backgroundColor: finish.edge }]} />
      <View style={[styles.foot, { left: over + 4, top: caseH - 10, backgroundColor: finish.edge }]} />
      <View style={[styles.foot, { right: over + 4, top: caseH - 10, backgroundColor: finish.edge }]} />

      {/* Compartments: back panel, the shade the board above throws, side faces. */}
      {geo.boards.map((b, r) => {
        const top = b - H - geo.air;
        return (
          <View key={`c${r}`} style={[styles.bay, { left: over + side, width: width - 2 * (over + side), top, height: H + geo.air, backgroundColor: back.color }]}>
            <View style={[styles.shadeTop, { height: Math.round(geo.air * 0.7) }]} />
            <View style={[styles.faceL, { backgroundColor: finish.edge }]} />
            <View style={[styles.faceR, { backgroundColor: finish.edge }]} />
          </View>
        );
      })}

      {/* Boards: a sliver of top surface, then the front edge. */}
      {geo.boards.map((b, r) => (
        <View key={`b${r}`} style={[styles.board, { left: over + side - 2, width: width - 2 * (over + side) + 4, top: b, height: board, backgroundColor: finish.board }]}>
          <View style={[styles.boardTop, { backgroundColor: finish.boardTop }]} />
          {finish.trim ? <View style={[styles.trim, { backgroundColor: finish.trim }]} /> : null}
        </View>
      ))}

      {/* Crown */}
      <View style={[styles.crown, { width, height: crown, backgroundColor: finish.frame }]}>
        <View style={[styles.crownLip, { backgroundColor: finish.boardTop }]} />
        {finish.trim ? <View style={[styles.crownTrim, { backgroundColor: finish.trim }]} /> : null}
      </View>

      {/* Books */}
      {geo.rows.map((row, r) =>
        row.items.map((it) =>
          it.kind === 'pile' ? (
            <PilePiece
              key={it.key}
              slot={it}
              floor={geo.boards[r]}
              left={geo.left}
              artOf={(id) => shelf.artOf(id)}
              selectedId={sel}
              liftedId={liftedId}
              labelOf={labelOf}
              onAction={act}
              layout={settle}
            />
          ) : (
            <BookPiece
              key={it.key}
              slot={it}
              floor={geo.boards[r]}
              left={geo.left}
              art={shelf.artOf(it.key)}
              ribbon={ribbonOf(it.key)}
              selected={sel === it.key}
              lifted={liftedId === it.key}
              label={labelOf(it.key)}
              onAction={act}
              layout={settle}
            />
          )
        )
      )}

      {/* Curios */}
      {decorShown.map((d) => (
        <CurioPiece
          key={d.key}
          curioKey={d.key as CurioKey}
          count={shelf.owned.get(d.key) ?? 1}
          x={d.px}
          floor={geo.boards[d.row]}
          size={d.size}
          selected={sel === `c:${d.key}`}
          lifted={drag?.k === `c:${d.key}`}
          live={live}
          onAction={act}
        />
      ))}

      {/* What the finger is carrying */}
      {drag ? (
        <Animated.View
          pointerEvents="none"
          style={[
            { position: 'absolute', left: drag.x, top: drag.y, width: drag.w, height: drag.h, transformOrigin: 'center bottom' },
            ghostStyle,
          ]}
        >
          {drag.t === 1 ? (
            <CurioArt curioKey={drag.k.slice(2) as CurioKey} count={shelf.owned.get(drag.k.slice(2)) ?? 1} size={drag.w} />
          ) : drag.t === 2 ? (
            <LyingBook len={drag.w} thick={drag.h} art={shelf.artOf(drag.k)} />
          ) : slotByKey.get(drag.k) ? (
            <BookBody slot={{ ...slotByKey.get(drag.k)!, x: 0 }} art={shelf.artOf(drag.k)} ribbon={ribbonOf(drag.k)} />
          ) : null}
        </Animated.View>
      ) : null}
    </View>
  );

  return interactive ? <GestureDetector gesture={gesture}>{body}</GestureDetector> : body;
});

const styles = StyleSheet.create({
  carcass: { position: 'absolute', borderWidth: 2, borderColor: INK, borderRadius: 4, boxShadow: `5px 5px 0px ${INK}` },
  kick: { position: 'absolute', borderWidth: 2, borderColor: INK, borderRadius: 2 },
  foot: { position: 'absolute', width: 22, height: 10, borderWidth: 2, borderColor: INK, borderBottomLeftRadius: 4, borderBottomRightRadius: 4 },
  bay: { position: 'absolute', borderWidth: 2, borderBottomWidth: 0, borderColor: INK, overflow: 'hidden' },
  shadeTop: { position: 'absolute', left: 0, right: 0, top: 0, backgroundColor: 'rgba(0,0,0,0.26)' },
  faceL: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 5, opacity: 0.9, borderRightWidth: 1, borderColor: 'rgba(0,0,0,0.35)' },
  faceR: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 5, opacity: 0.9, borderLeftWidth: 1, borderColor: 'rgba(0,0,0,0.35)' },
  board: { position: 'absolute', borderWidth: 2, borderColor: INK, borderRadius: 2 },
  boardTop: { height: 3, borderBottomWidth: 1, borderColor: 'rgba(36,30,25,0.5)' },
  trim: { position: 'absolute', left: 0, right: 0, bottom: 2, height: 1.5 },
  crown: { position: 'absolute', left: 0, top: 0, borderWidth: 2, borderColor: INK, borderRadius: 5, boxShadow: `3px 3px 0px ${INK}`, overflow: 'hidden' },
  crownLip: { height: 5, borderBottomWidth: 1.5, borderColor: INK },
  crownTrim: { position: 'absolute', left: 0, right: 0, bottom: 5, height: 2 },
});
