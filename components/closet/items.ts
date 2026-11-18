// Q's Closet — slots, geometry and item types. PROTOTYPE (dev-only).
//
// How an outfit is drawn — the way dress-up games do it: one base Q
// (assets/closet/base-*.webp) and, on top, each item as its own front-only
// picture that already fits him. Nothing of Q is in an item, so nothing draws a
// second outline over him.
//
// Most items are LAYERS: cut from a picture of Q wearing them
// (scripts/extract-closet-layer.js) and placed back at their `box` on his
// 440×660 canvas. The rest (older art) are fitted into their slot's box at the
// slot's anchor, with a per-item nudge (dx/dy/scale/rotate).
//
// That geometry lives in fit.json, which is ALSO read by
// scripts/check-closet-fit.js: it renders every item on Q with the same maths, so
// a fit is tuned by looking at a picture, not by guessing on a phone. Change a fit
// there, re-run the script, look.

import FIT from './fit.json';

export const BASE_W = 440;
export const BASE_H = 660;

export type SlotKey = 'hat' | 'glasses' | 'neck' | 'body';
export type Align = 'center' | 'bottom' | 'top';

export interface SlotDef {
  key: SlotKey;
  label: string;
  /** Ionicon for the tab strip and the empty slot tile. */
  icon: string;
  /** Anchor in base px. */
  x: number;
  y: number;
  /** The box an item is fitted into (contain), in base px. */
  w: number;
  h: number;
  /** 'bottom': the anchor is the box's bottom edge (a hat sits ON the head);
   *  'top': its top edge (a scarf hangs FROM the chin); 'center': its centre. */
  align: Align;
  /** Paint order (low first). */
  z: number;
}

export interface ItemFit {
  dx?: number;
  dy?: number;
  scale?: number;
  rotate?: number;
}

const META: Record<SlotKey, { label: string; icon: string }> = {
  hat: { label: 'Hat', icon: 'school-outline' },
  glasses: { label: 'Eyes', icon: 'glasses-outline' },
  neck: { label: 'Neck', icon: 'ribbon-outline' },
  body: { label: 'Body', icon: 'shirt-outline' },
};

/** Tab / slot-tile order: top of Q to bottom. */
const ORDER: SlotKey[] = ['hat', 'glasses', 'neck', 'body'];

export const SLOTS: SlotDef[] = ORDER.map((key) => {
  const g = FIT.slots[key] as { x: number; y: number; w: number; h: number; align: Align; z: number };
  return { key, ...META[key], ...g };
});

export const SLOT: Record<SlotKey, SlotDef> = Object.fromEntries(SLOTS.map((s) => [s.key, s])) as Record<
  SlotKey,
  SlotDef
>;

export const FITS = FIT.items as Record<string, ItemFit>;

export type Rarity = 'common' | 'rare' | 'fabled';

export interface ClosetItem {
  id: string;
  slot: SlotKey;
  name: string;
  /** One line, shown when selected. */
  blurb: string;
  rarity: Rarity;
  price: number;
  folio?: boolean;
  /** Prototype: owned without a purchase. */
  owned?: boolean;
  isNew?: boolean;
  /** Trimmed painting + its width/height. */
  src: number;
  aspect: number;
  /** A layer cut from Q wearing it (extract-closet-layer.js): where it sits on
   *  his 440×660 canvas, [x, y, w, h]. No anchor, no fit. */
  box?: readonly [number, number, number, number];
  fit: ItemFit;
  /** What Q says about it, now and then. Optional; the slot has defaults. */
  line?: string;
}

export const RARITY: Record<Rarity, { label: string; tint: string }> = {
  common: { label: 'Common', tint: '#8A7F70' },
  rare: { label: 'Rare', tint: '#5C88C8' },
  fabled: { label: 'Fabled', tint: '#9A7BD6' },
};

/**
 * Where an item lands on Q, in base px. Mirrored line for line by layerBox() in
 * scripts/check-closet-fit.js — change both or the review renders lie.
 */
export function layerBox(item: Pick<ClosetItem, 'slot' | 'aspect' | 'fit' | 'box'>) {
  const s = SLOT[item.slot];
  // Already shaped to Q: back where it was cut from, ordered among the other
  // items by slot.
  const b = item.box;
  if (b) return { left: b[0], top: b[1], w: b[2], h: b[3], rotate: 0, z: s.z };
  const f = item.fit;
  const sc = f.scale ?? 1;
  const bw = s.w * sc;
  const bh = s.h * sc;
  let w: number;
  let h: number;
  if (item.aspect > bw / bh) {
    w = bw;
    h = bw / item.aspect;
  } else {
    h = bh;
    w = bh * item.aspect;
  }
  const cx = s.x + (f.dx ?? 0);
  const ay = s.y + (f.dy ?? 0);
  const top = s.align === 'bottom' ? ay - h : s.align === 'top' ? ay : ay - h / 2;
  return { left: cx - w / 2, top, w, h, rotate: f.rotate ?? 0, z: s.z };
}
