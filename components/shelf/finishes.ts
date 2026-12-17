// What a bookcase can look like: its wood, the panel behind the books, the wall
// it stands against, and how the collection opens the special woods.
//
// The collection connection: finding half a curio set (7 of 13) unlocks that
// set's wood. Nothing here is bought — fireflies still buy only pouches, and the
// woods are a reason to open them. Unlocks are derived from user_curios on the
// client like tiers are; there is no column and there should not be one.
//
// Drawn in flat Paper & Ink blocks (ink outlines, hard shadows), like the rest
// of the app: no painted wood grain.

import type { CurioSetId, OwnedCurio } from '@/services/types';
import { setOf } from '@/components/curio/curios';

export interface Finish {
  id: string;
  name: string;
  /** Sides, top and base. */
  frame: string;
  /** The frame's shaded faces: the inside edges and the plinth's kick. */
  edge: string;
  /** Shelf boards: front face and the sliver of top surface above it. */
  board: string;
  boardTop: string;
  /** A line along the crown and every board. */
  trim?: string;
  unlock?: { set: CurioSetId; need: number; label: string };
}

export const UNLOCK_AT = 7;

export const FINISHES: readonly Finish[] = [
  { id: 'oak', name: 'Oak', frame: '#B57D47', edge: '#8A5A2F', board: '#A9723F', boardTop: '#CF9C63' },
  { id: 'walnut', name: 'Walnut', frame: '#5E3E28', edge: '#40291A', board: '#583924', boardTop: '#7A543A' },
  { id: 'ink', name: 'Black lacquer', frame: '#2E2722', edge: '#181310', board: '#2A231E', boardTop: '#43392F' },
  { id: 'paper', name: 'Painted cream', frame: '#F2E8D5', edge: '#D6C7AC', board: '#EEE3CD', boardTop: '#FCF8ED' },
  { id: 'coral', name: 'Coral', frame: '#F0764F', edge: '#C65834', board: '#EC6C44', boardTop: '#F59C7D' },
  {
    id: 'moss', name: 'Mossy branch', frame: '#6E7B4E', edge: '#4E5835', board: '#66733F', boardTop: '#8D9C5E', trim: '#B9C27A',
    unlock: { set: 'found', need: UNLOCK_AT, label: 'The forest floor' },
  },
  {
    id: 'mahogany', name: 'Library mahogany', frame: '#6A2E22', edge: '#481E16', board: '#62291F', boardTop: '#874332', trim: '#D6AE5C',
    unlock: { set: 'lit', need: UNLOCK_AT, label: 'Out of the books' },
  },
  {
    id: 'hearth', name: 'Hearthstone', frame: '#8C8378', edge: '#635B53', board: '#857B70', boardTop: '#A69D92', trim: '#F2913F',
    unlock: { set: 'epic', need: UNLOCK_AT, label: 'Told by firelight' },
  },
  {
    id: 'prism', name: 'Many worlds', frame: '#9A7BD6', edge: '#7155AE', board: '#F3C24C', boardTop: '#F8DA85', trim: '#F0764F',
    unlock: { set: 'mark', need: UNLOCK_AT, label: 'Many worlds' },
  },
];

export interface Swatch {
  id: string;
  name: string;
  color: string;
}

/** Behind the books, inside the case. Dark by default: spines read best on it. */
export const BACKS: readonly Swatch[] = [
  { id: 'ink', name: 'Shadow', color: '#1C1714' },
  { id: 'walnut', name: 'Walnut', color: '#3B2A1F' },
  { id: 'navy', name: 'Night blue', color: '#1F2A3F' },
  { id: 'plum', name: 'Plum', color: '#3E2A3B' },
  { id: 'sage', name: 'Sage', color: '#5F6B52' },
  { id: 'clay', name: 'Clay', color: '#A85B3C' },
  { id: 'butter', name: 'Butter', color: '#E9D69A' },
  { id: 'paper', name: 'Paper', color: '#EDE3CF' },
];

/** The room the case stands in. */
export const WALLS: readonly Swatch[] = [
  { id: 'paper', name: 'Oat paper', color: '#F6EEDF' },
  { id: 'butter', name: 'Butter', color: '#F3E1A6' },
  { id: 'sage', name: 'Sage', color: '#A9B596' },
  { id: 'clay', name: 'Clay', color: '#C9734F' },
  { id: 'plum', name: 'Plum', color: '#4A3346' },
  { id: 'navy', name: 'Night blue', color: '#22304A' },
  { id: 'ink', name: 'Ink', color: '#1E1915' },
];

export const finishById = (id: string) => FINISHES.find((f) => f.id === id) ?? FINISHES[0];
export const backById = (id: string) => BACKS.find((w) => w.id === id) ?? BACKS[0];
export const wallById = (id: string) => WALLS.find((w) => w.id === id) ?? WALLS[0];

/** Distinct curios found per set. */
export function foundPerSet(curios: OwnedCurio[]): Record<CurioSetId, number> {
  const n: Record<CurioSetId, number> = { mark: 0, found: 0, lit: 0, epic: 0 };
  for (const c of curios) if (c.count > 0) n[setOf(c.key)]++;
  return n;
}

export function isUnlocked(f: Finish, found: Record<CurioSetId, number>): boolean {
  return !f.unlock || found[f.unlock.set] >= f.unlock.need;
}
