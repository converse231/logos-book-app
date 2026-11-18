// The closet's 24 items — the same list, names and files as docs/art-prompts.md §3.
//
// Art comes from art.generated.ts (written by scripts/gen-closet-art.js) and each
// item's fit from fit.json. New item: add its PNG, run the script, add a row here,
// tune its fit with scripts/check-closet-fit.js.

import { ITEM_ART } from './art.generated';
import { FITS, type ClosetItem } from './items';

type Row = Omit<ClosetItem, 'src' | 'aspect' | 'fit' | 'box'>;

function art(id: string): Pick<ClosetItem, 'src' | 'aspect' | 'fit' | 'box'> {
  const a = ITEM_ART[id];
  if (!a) throw new Error(`closet: no art for ${id} — run node scripts/gen-closet-art.js`);
  return { src: a.src, aspect: a.aspect, box: a.box, fit: FITS[id] ?? {} };
}

const ROWS: Row[] = [
  // Hats
  { id: 'hat-beret', slot: 'hat', name: 'Poet’s Beret', blurb: 'For the reader who annotates in verse.', rarity: 'common', price: 30, owned: true },
  { id: 'hat-beanie', slot: 'hat', name: 'Bobble Beanie', blurb: 'Rainy-day reading, sorted.', rarity: 'common', price: 30, owned: true },
  { id: 'hat-teacup', slot: 'hat', name: 'Teacup Hat', blurb: 'Steeped for four minutes. Worn for hours.', rarity: 'rare', price: 60, owned: true, isNew: true },
  { id: 'hat-midnight', slot: 'hat', name: 'Midnight Reading Hat', blurb: 'Just one more chapter. Probably.', rarity: 'rare', price: 60 },
  { id: 'hat-bookstack', slot: 'hat', name: 'Book Stack Hat', blurb: 'The TBR pile, finally put to use.', rarity: 'fabled', price: 120, folio: true },
  { id: 'hat-laurel', slot: 'hat', name: 'Laurel Crown', blurb: 'For finishing the one everyone gave up on.', rarity: 'fabled', price: 120, folio: true },
  // Eyes
  { id: 'glasses-round', slot: 'glasses', name: 'Round Reading Specs', blurb: 'Small print, no problem.', rarity: 'common', price: 25, owned: true },
  { id: 'glasses-stars', slot: 'glasses', name: 'Star Shades', blurb: 'Reading by the pool, like a star.', rarity: 'rare', price: 55, isNew: true },
  { id: 'glasses-monocle', slot: 'glasses', name: 'Scholar’s Monocle', blurb: 'One eye on the footnotes.', rarity: 'rare', price: 55 },
  // Neck
  { id: 'neck-bowtie', slot: 'neck', name: 'Crimson Bow Tie', blurb: 'Dressed for the book club.', rarity: 'common', price: 25, owned: true },
  { id: 'neck-scarf', slot: 'neck', name: 'Library Scarf', blurb: 'The reading room is always cold.', rarity: 'common', price: 25, owned: true },
  { id: 'neck-pendant', slot: 'neck', name: 'Bookmark Pendant', blurb: 'Never lose your place again.', rarity: 'rare', price: 50 },
  // Body
  { id: 'body-vest', slot: 'body', name: 'Librarian Vest', blurb: 'Comes with a pencil. Obviously.', rarity: 'common', price: 40, owned: true },
  { id: 'body-apron', slot: 'body', name: 'Bookbinder’s Apron', blurb: 'Ink on it means it’s working.', rarity: 'rare', price: 70 },
  { id: 'body-overalls', slot: 'body', name: 'Denim Overalls', blurb: 'Pockets for three paperbacks.', rarity: 'common', price: 40, isNew: true },
  // Paw
  // Back
  // Feet
];

export const CATALOG: ClosetItem[] = ROWS.map((r) => ({ ...r, ...art(r.id) }));

export const ITEM: Record<string, ClosetItem> = Object.fromEntries(CATALOG.map((i) => [i.id, i]));
