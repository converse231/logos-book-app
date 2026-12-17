// The bookshelf: what a reader's bookcase looks like, and where everything in it goes.
//
// Pure functions only, so `node lib/shelf/shelf.test.mjs` can pin them. Rendering
// lives in components/shelf/, persistence in lib/shelf/store.ts.
//
// One document per reader (users.shelf, jsonb) holds every choice: wood, back,
// wall, order, decor, and per-book size/pose. Spine PHOTOS stay on the phone like
// EPUB files do (lib/shelf/store.ts); on another phone those books fall back to a
// drawn spine in the cover's colours, which is why the colours live in the doc.
//
// Books flow left to right, shelf by shelf, in the reader's order. Decor does not
// flow: it sits where it was dropped (a shelf, a spot along it, a size), and the
// books make room around it.

import type { ReadingStatus, UserBook } from '@/services/types';

export type Pose = 'spine' | 'face' | 'lean' | 'stack';
export type SortMode = 'mine' | 'rainbow' | 'author' | 'title' | 'recent' | 'size';
/** 0 short … 3 tall. */
export type Size = 0 | 1 | 2 | 3;

export interface BookLook {
  size?: Size;
  pose?: Pose;
  /** Spine turned 180° (European spines read bottom-to-top). */
  flip?: boolean;
  hidden?: boolean;
  /** Cover colours, #rrggbb: the cloth, and the bands and type. Synced so other
   *  phones draw the same shelf. */
  color?: string;
  accent?: string;
}

/** A curio standing on a shelf. */
export interface Decor {
  key: string;
  /** Which shelf, from the top. */
  row: number;
  /** Left edge along the shelf, 0–1 of the room books have. */
  x: number;
  /** 1 = half a shelf tall. */
  scale: number;
}

export interface ShelfDoc {
  v: 1;
  /** ms; the newer of the local and synced copies wins. */
  updatedAt: number;
  /** The bookcase's wood (components/shelf/finishes.ts). */
  finish: string;
  /** Inside the case, behind the books. */
  back: string;
  /** The room the case stands in. */
  wall: string;
  sort: SortMode;
  show: ReadingStatus[];
  /** Bookmark peeking out of books in progress: 'ribbon' or an owned mark-* curio. */
  ribbon: string;
  /** Close-up (bigger books) instead of the whole case. */
  zoom: boolean;
  /** Empty shelves kept below the books, for decor and for books to come. */
  extra: number;
  /** The reader's own order: 'b:<userBookId>'. */
  order: string[];
  decor: Decor[];
  books: Record<string, BookLook>;
}

export const SHOW_DEFAULT: ReadingStatus[] = ['reading', 'finished', 'tbr'];
export const SCALE_MIN = 0.6;
export const SCALE_MAX = 1.8;
export const MAX_EXTRA = 6;

export function emptyShelf(): ShelfDoc {
  return {
    v: 1, updatedAt: 0, finish: 'oak', back: 'ink', wall: 'paper', sort: 'mine', show: [...SHOW_DEFAULT],
    ribbon: 'ribbon', zoom: false, extra: 1, order: [], decor: [], books: {},
  };
}

const SORTS: SortMode[] = ['mine', 'rainbow', 'author', 'title', 'recent', 'size'];
const POSES: Pose[] = ['spine', 'face', 'lean', 'stack'];
const STATUSES: ReadingStatus[] = ['reading', 'finished', 'tbr', 'want', 'dnf'];
const HEX = /^#[0-9a-f]{6}$/i;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** A doc from storage or the server, made safe to render. Anything odd is dropped
 *  rather than trusted: this is the reader's own data, but an old build or a
 *  hand-edited row must not be able to crash the shelf. */
export function cleanShelf(raw: unknown): ShelfDoc {
  const d = emptyShelf();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown, max = 40) => (typeof v === 'string' && v.length <= max ? v : null);
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  if (typeof r.updatedAt === 'number') d.updatedAt = r.updatedAt;
  d.finish = str(r.finish) ?? d.finish;
  d.back = str(r.back) ?? d.back;
  d.wall = str(r.wall) ?? d.wall;
  d.ribbon = str(r.ribbon) ?? d.ribbon;
  if (SORTS.includes(r.sort as SortMode)) d.sort = r.sort as SortMode;
  if (Array.isArray(r.show)) d.show = r.show.filter((s): s is ReadingStatus => STATUSES.includes(s));
  d.zoom = r.zoom === true;
  if (num(r.extra) != null) d.extra = clamp(Math.round(num(r.extra)!), 0, MAX_EXTRA);
  if (Array.isArray(r.order)) {
    const entries = r.order.filter((e): e is string => typeof e === 'string' && /^[bc]:.{1,80}$/.test(e));
    d.order = [...new Set(entries.filter((e) => e.startsWith('b:')))];
    // The first shelf build kept decor in the order; stand those curios on the
    // top shelf rather than lose them.
    entries.filter((e) => e.startsWith('c:')).forEach((e, i) => d.decor.push({ key: e.slice(2), row: 0, x: Math.min(0.85, i * 0.2), scale: 1 }));
  }
  if (Array.isArray(r.decor)) {
    for (const v of r.decor) {
      if (!v || typeof v !== 'object') continue;
      const o = v as Record<string, unknown>;
      const key = str(o.key);
      const row = num(o.row), x = num(o.x), scale = num(o.scale);
      if (!key || row == null || x == null || d.decor.some((e) => e.key === key)) continue;
      d.decor.push({ key, row: clamp(Math.round(row), 0, 60), x: clamp(x, 0, 1), scale: clamp(scale ?? 1, SCALE_MIN, SCALE_MAX) });
    }
  }
  if (r.books && typeof r.books === 'object') {
    for (const [id, v] of Object.entries(r.books as Record<string, unknown>)) {
      if (!v || typeof v !== 'object' || id.length > 80) continue;
      const b = v as Record<string, unknown>;
      const look: BookLook = {};
      if ([0, 1, 2, 3].includes(b.size as number)) look.size = b.size as Size;
      if (POSES.includes(b.pose as Pose)) look.pose = b.pose as Pose;
      if (b.flip === true) look.flip = true;
      if (b.hidden === true) look.hidden = true;
      if (typeof b.color === 'string' && HEX.test(b.color)) look.color = b.color;
      if (typeof b.accent === 'string' && HEX.test(b.accent)) look.accent = b.accent;
      if (Object.keys(look).length) d.books[id] = look;
    }
  }
  return d;
}

// ── Colour ────────────────────────────────────────────────────────────────────

/** Cloth-and-board colours for books we have no colour for yet, each with the
 *  colour its type is set in. Picked by title hash, so a book is the same on
 *  every phone and every visit. */
const BINDINGS: [string, string][] = [
  ['#7A2E2A', '#E8C987'], ['#2D3E5C', '#E9DFC8'], ['#3F5A3A', '#E8C987'], ['#C99A2E', '#241E19'],
  ['#2F6B6B', '#F2E8D5'], ['#5B3A5E', '#E8C987'], ['#E9DFC8', '#7A2E2A'], ['#4A4F57', '#F0764F'],
  ['#D9683F', '#241E19'], ['#2A2522', '#D6AE5C'], ['#8A6A4A', '#F2E8D5'], ['#A33B4B', '#F2E8D5'],
];

export function hashOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export const bindingFor = (title: string) => BINDINGS[hashOf(title) % BINDINGS.length];

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const toHex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('');

/** WCAG relative luminance, 0–1. */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** Ink or cream type, whichever reads on this colour. */
export const inkOn = (hex: string) => (luminance(hex) > 0.28 ? '#241E19' : '#F7EFE0');

/** Hue (0–360), saturation and lightness. */
function hsl(hex: string): [number, number, number] {
  const [r, g, b] = rgb(hex).map((c) => c / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  const l = (max + min) / 2;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  return [h < 0 ? h + 360 : h, s, l];
}

/**
 * A book's two colours from a small RGB sample (flat [r,g,b,…], as the image lab
 * returns it): the cloth, and an accent for bands and type.
 *
 * Coarse buckets, scored by area AND colourfulness, so a red cover with white
 * type comes out red with cream type, while a cover that really is mostly white
 * stays white. The accent is the best bucket that differs enough to be seen; if
 * none does, plain ink or cream.
 */
export function palette(px: number[]): { color: string; accent: string } | null {
  const buckets = new Map<number, [number, number, number, number]>();
  for (let i = 0; i + 2 < px.length; i += 3) {
    const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const acc = buckets.get(key) ?? [0, 0, 0, 0];
    acc[0] += r; acc[1] += g; acc[2] += b; acc[3]++;
    buckets.set(key, acc);
  }
  const all = [...buckets.values()].map(([r, g, b, n]) => {
    const hex = toHex(r / n, g / n, b / n);
    const [, s, l] = hsl(hex);
    const flat = l < 0.1 || l > 0.92 ? 0.55 : 1;
    return { hex, n, score: n * (0.35 + s) * flat };
  });
  if (!all.length) return null;
  all.sort((a, b) => b.score - a.score);
  const color = all[0].hex;
  const accent = all.find((c) => c.n >= 3 && contrast(c.hex, color) >= 2.2)?.hex ?? inkOn(color);
  return { color, accent };
}

/** Rainbow order: hues from red round to violet, then the greys light to dark.
 *  The classic colour-sorted shelf. */
export function rainbowKey(hex: string): number {
  const [h, s, l] = hsl(hex);
  if (s < 0.18 || l < 0.12 || l > 0.92) return 1000 + (1 - l) * 100;
  return h < 345 ? h : h - 360; // deep pinks wrap round to sit beside the reds
}

// ── Geometry ──────────────────────────────────────────────────────────────────

/** Book height as a share of the shelf, by size. */
export const SIZE_H = [0.7, 0.79, 0.88, 0.97] as const;
export const SIZE_NAMES = ['S', 'M', 'L', 'XL'] as const;
/** Face-out books show the cover: roughly a trade paperback. */
export const COVER_RATIO = 0.67;
export const LEAN_DEG = 13;
/** A curio at scale 1 is half a shelf tall. */
export const DECOR_BASE = 0.5;

/** Spine width ÷ height when we have no photo: thicker for longer books. */
export const spineRatio = (pages: number | null) =>
  Math.min(0.2, Math.max(0.05, 0.025 + (pages && pages > 0 ? pages : 300) * 0.00022));

/** A natural default so a fresh shelf is not a row of identical heights:
 *  long books run tall, the rest vary by title. */
export function defaultSize(title: string, pages: number | null): Size {
  if ((pages ?? 0) >= 650) return 3;
  if ((pages ?? 0) >= 420) return 2;
  return hashOf(title) % 3 === 0 ? 2 : 1;
}

/** A curio's side length on a shelf `h` tall. Never taller than the shelf. */
export const decorSize = (scale: number, h: number) => Math.min(h * 0.96, h * DECOR_BASE * scale);

export interface Placed {
  key: string;
  kind: 'book' | 'pile';
  /** Slot width, height (px) and left edge within the shelf. */
  w: number;
  h: number;
  x: number;
  /** For books: the upright book's own width/height (before any lean). */
  bw?: number;
  bh?: number;
  pose?: Exclude<Pose, 'stack'>;
  /** Lean direction: true = top rests on whatever is to its left. */
  leanLeft?: boolean;
  /** For piles: the lying books, bottom first. */
  pile?: { id: string; len: number; thick: number; dx: number }[];
}

export interface Row {
  items: Placed[];
}

/** A book as the layout needs it. */
export interface Measured {
  key: string;
  pose: Pose;
  bw: number;
  bh: number;
}

const rad = (d: number) => (d * Math.PI) / 180;
/** Breathing room either side of a cover or a pile. */
export const AIR = 5;

function slotOf(m: Measured): Placed {
  if (m.pose === 'face') return { key: m.key, kind: 'book', pose: 'face', w: m.bh * COVER_RATIO + AIR * 2, h: m.bh, x: 0, bw: m.bw, bh: m.bh };
  if (m.pose === 'lean') {
    const t = rad(LEAN_DEG);
    return {
      key: m.key, kind: 'book', pose: 'lean', x: 0, bw: m.bw, bh: m.bh,
      w: m.bh * Math.sin(t) + m.bw * Math.cos(t) + 1,
      h: m.bh * Math.cos(t) + m.bw * Math.sin(t),
    };
  }
  return { key: m.key, kind: 'book', pose: 'spine', w: m.bw + 1, h: m.bh, x: 0, bw: m.bw, bh: m.bh };
}

/**
 * Lay books onto shelves `width` wide. Consecutive stacked books become one pile
 * (capped at `maxPile` high, then a new pile starts); everything else takes a
 * slot left to right, wrapping when the next will not fit.
 *
 * `blocked(row)` gives the spans decor occupies on a shelf; books skip over them.
 * A shelf that decor fills entirely is left to the decor.
 */
export function layoutRows(
  seq: Measured[],
  width: number,
  maxPile: number,
  blocked: (row: number) => [number, number][] = () => []
): Row[] {
  const slots: Placed[] = [];
  let pile: Placed | null = null;
  for (const m of seq) {
    if (m.pose === 'stack') {
      if (!pile || pile.h + m.bw > maxPile) {
        pile = { key: `pile:${m.key}`, kind: 'pile', w: 0, h: 0, x: 0, pile: [] };
        slots.push(pile);
      }
      // A small, stable sideways offset per book: a pile squared off like a brick
      // reads as one object, not as books.
      const dx = ((hashOf(m.key) % 7) - 3) * 1.2;
      pile.pile!.push({ id: m.key, len: m.bh, thick: m.bw, dx });
      pile.h += m.bw;
      pile.w = Math.max(pile.w, m.bh + Math.abs(dx) * 2 + AIR * 2);
      continue;
    }
    pile = null;
    slots.push(slotOf(m));
  }

  const rows: Row[] = [];
  let items: Placed[] = [];
  let x = 0;
  let obs = [...blocked(0)].sort((a, b) => a[0] - b[0]);
  const hit = (at: number, w: number) => {
    for (const [a, b] of obs) if (at < b && at + w > a) return b;
    return -1;
  };
  const nextRow = () => {
    rows.push({ items });
    items = [];
    x = 0;
    obs = [...blocked(rows.length)].sort((a, b) => a[0] - b[0]);
  };

  for (const s of slots) {
    for (let guard = 0; ; guard++) {
      for (let end = hit(x, s.w); end >= 0; end = hit(x, s.w)) x = end;
      if (x + s.w <= width) break;
      // Nothing fits on an empty, decor-free shelf: it is wider than the shelf.
      // Stand it there anyway rather than loop forever.
      if (!items.length && (!obs.length || guard > 200)) {
        x = 0;
        break;
      }
      nextRow();
    }
    if (s.pose === 'lean') s.leanLeft = x > 0;
    items.push({ ...s, x });
    x += s.w;
  }
  if (items.length) rows.push({ items });
  return rows;
}

/** Where a dragged book can go: the gaps between books, shelf by shelf. `before`
 *  is the book it would stand in front of, null for the very end. */
export interface Gap {
  row: number;
  x: number;
  before: string | null;
}

const firstKey = (p: Placed) => (p.kind === 'pile' ? p.pile![0].id : p.key);

export function gapsFor(rows: Row[], shelves: number): Gap[] {
  const out: Gap[] = [];
  const nextFirst = (r: number) => {
    for (let k = r + 1; k < rows.length; k++) if (rows[k].items.length) return firstKey(rows[k].items[0]);
    return null;
  };
  for (let r = 0; r < shelves; r++) {
    const items = rows[r]?.items ?? [];
    for (const it of items) out.push({ row: r, x: it.x, before: firstKey(it) });
    const last = items.at(-1);
    out.push({ row: r, x: last ? last.x + last.w : 0, before: nextFirst(r) });
  }
  return out;
}

/** Gravity: the shelf a thing lands on when let go with its bottom at `bottom`.
 *  `boards` are the y of each shelf's top surface. It falls onto the first one
 *  at or below it; a little slack lets it land on a shelf it was dropped just
 *  into, instead of falling through to the next. */
export function landingRow(bottom: number, boards: number[], slack = 14): number {
  'worklet';
  for (let i = 0; i < boards.length; i++) if (boards[i] >= bottom - slack) return i;
  return boards.length - 1;
}

// ── Order ─────────────────────────────────────────────────────────────────────

const surname = (b: UserBook) => (b.book.authors[0] ?? '').trim().split(/\s+/).pop()?.toLowerCase() ?? '';
const titleKey = (b: UserBook) => b.book.title.toLowerCase().replace(/^(the|a|an)\s+/, '');
const recentKey = (b: UserBook) => b.finishedAt ?? b.startedAt ?? '';

/**
 * The books in shelf order, as 'b:' entries. 'mine' keeps the reader's own order
 * and appends books it has not seen yet; the auto sorts are stable, so ties keep
 * the reader's order.
 */
export function arrange(
  doc: ShelfDoc,
  books: UserBook[],
  colorOf: (b: UserBook) => string,
  sizeOf: (b: UserBook) => Size
): string[] {
  const present = new Set(books.map((b) => `b:${b.id}`));
  const seq = doc.order.filter((e) => present.has(e));
  const seen = new Set(seq);
  for (const b of books) if (!seen.has(`b:${b.id}`)) seq.push(`b:${b.id}`);
  if (doc.sort === 'mine') return seq;

  const byId = new Map(books.map((b) => [`b:${b.id}`, b]));
  const ordered = seq.map((e) => byId.get(e)!);
  const cmp: Record<Exclude<SortMode, 'mine'>, (a: UserBook, b: UserBook) => number> = {
    rainbow: (a, b) => rainbowKey(colorOf(a)) - rainbowKey(colorOf(b)),
    author: (a, b) => surname(a).localeCompare(surname(b)) || titleKey(a).localeCompare(titleKey(b)),
    title: (a, b) => titleKey(a).localeCompare(titleKey(b)),
    recent: (a, b) => recentKey(b).localeCompare(recentKey(a)),
    size: (a, b) => sizeOf(b) - sizeOf(a),
  };
  ordered.sort(cmp[doc.sort]);
  return ordered.map((b) => `b:${b.id}`);
}

/** Move `entry` to stand just before `before` (or at the end when null). Dropping
 *  a book in front of itself leaves the order alone. */
export function moveEntry(order: string[], entry: string, before: string | null): string[] {
  if (before === entry) return order;
  const out = order.filter((e) => e !== entry);
  const at = before ? out.indexOf(before) : -1;
  out.splice(at < 0 ? out.length : at, 0, entry);
  return out;
}

// ── Straightening a spine photo ───────────────────────────────────────────────

export type Pt = { x: number; y: number };
/** Corners in image coordinates, clockwise from the TOP-LEFT of the book. */
export type Quad = [Pt, Pt, Pt, Pt];

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Put the corners in book order. A spine photographed lying down (wider than
 * tall) is stood up with its LEFT end as the top — the way an English spine
 * reads left-to-right when the book lies flat. "Turn" fixes the other case.
 */
export function uprightQuad(q: Quad, imgW: number, imgH: number): Quad {
  const px = q.map((p) => ({ x: p.x * imgW, y: p.y * imgH })) as Quad;
  const w = (dist(px[0], px[1]) + dist(px[3], px[2])) / 2;
  const h = (dist(px[0], px[3]) + dist(px[1], px[2])) / 2;
  return w > h ? [q[3], q[0], q[1], q[2]] : q;
}

export const turnQuad = (q: Quad): Quad => [q[2], q[3], q[0], q[1]];

/** Width ÷ height of the straightened spine, measured in pixels. */
export function quadRatio(q: Quad, imgW: number, imgH: number): number {
  const px = q.map((p) => ({ x: p.x * imgW, y: p.y * imgH })) as Quad;
  const w = (dist(px[0], px[1]) + dist(px[3], px[2])) / 2;
  const h = (dist(px[0], px[3]) + dist(px[1], px[2])) / 2;
  return w / Math.max(1, h);
}

/**
 * The projective map from the unit square onto the quad (Heckbert's
 * square-to-quad): for u,v in 0..1, the source point is
 *   x = (a·u + b·v + c) / (g·u + h·v + 1),  y = (d·u + e·v + f) / (same).
 * A true perspective map, so a spine shot at an angle comes out with straight
 * type, which two affine triangles would kink.
 */
export function squareToQuad(q: Quad): [number, number, number, number, number, number, number, number] {
  const [p0, p1, p2, p3] = q;
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
  let g = 0, h = 0;
  if (Math.abs(dx3) > 1e-12 || Math.abs(dy3) > 1e-12) {
    const den = dx1 * dy2 - dx2 * dy1;
    g = (dx3 * dy2 - dx2 * dy3) / den;
    h = (dx1 * dy3 - dx3 * dy1) / den;
  }
  return [
    p1.x - p0.x + g * p1.x, p3.x - p0.x + h * p3.x, p0.x,
    p1.y - p0.y + g * p1.y, p3.y - p0.y + h * p3.y, p0.y,
    g, h,
  ];
}

export function applyMap(m: number[], u: number, v: number): Pt {
  const w = m[6] * u + m[7] * v + 1;
  return { x: (m[0] * u + m[1] * v + m[2]) / w, y: (m[3] * u + m[4] * v + m[5]) / w };
}
