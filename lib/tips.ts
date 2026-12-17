// First-time guidance: what each screen says the first time someone lands on it,
// and the one bit of persistence that keeps it to once.
//
// One content file so a "Guides" page can list the same words later instead of
// keeping a second copy. Every fact here is a number the app enforces somewhere:
// pouch cost / refund and tier thresholds (components/curio/curios.ts), the
// firefly cap (complete_session), the reader's tap zones (scripts/reader/page.js).
// Change one there, change it here.

import AsyncStorage from '@react-native-async-storage/async-storage';
import type { QExpression } from '@/components/shared/Q';

export type TipId = 'reader' | 'import' | 'free-books' | 'collection' | 'jar' | 'share-card' | 'whats-new-1-1' | 'shelf';

export interface Tip {
  q: QExpression;
  title: string;
  points: string[];
}

/** The reader's guide is its own overlay (components/reader/ReaderGuide.tsx). */
export const TIPS: Record<Exclude<TipId, 'reader'>, Tip> = {
  // Shown once on Home to readers who had the app before 1.1 (onboarding marks it
  // seen, so a new reader is not told what is "new"). Next release: a new id.
  shelf: { q: 'proud', title: 'Your shelf', points: [
    'Every book you own stands here. Hold one and drag it to a new spot; the others make room.',
    'Tap a book to show its cover, lean it, stack it or change its height.',
    'Curios stand anywhere. Hold one to move it, and it drops onto the shelf below. Pinch to resize it.',
    'Photograph a spine to replace the drawn one. Half of a collection unlocks its own wood.' ] },
  'whats-new-1-1': {
    q: 'proud',
    title: 'New in Quire',
    points: [
      'Read EPUBs and PDFs right in Quire, with highlights, notes and bookmarks.',
      'Free classics: thousands of public-domain books, one tap to start reading.',
      'Share a favourite passage as a quote card.',
      'A new curio shelf, Many worlds: one bookmark, thirteen art styles.',
    ],
  },
  import: {
    q: 'thinking',
    title: 'Which book is this?',
    points: [
      'Quire read the title and author from the file and looked them up.',
      'Pick the matching book. It joins your shelf, or the copy already there gets the file.',
      'The file stays on this phone. Only your place in it syncs.',
    ],
  },
  'free-books': {
    q: 'reading',
    title: 'Free to read, forever',
    points: [
      'Every book here is in the public domain, from Project Gutenberg.',
      'Tap one to download it and start reading in Quire.',
      'Newer books are not here because they are still under copyright.',
    ],
  },
  collection: {
    q: 'pointing',
    title: 'Your curio shelves',
    points: [
      'Reading earns fireflies. A pouch costs 40 and holds one curio.',
      'It comes from the shelf you are looking at. Swipe to change shelves.',
      'Doubles refund 12 fireflies and count up: 3 copies polish a curio, 6 gild it, 12 make it luminous.',
    ],
  },
  jar: {
    q: 'happy',
    title: 'Your firefly jar',
    points: [
      'Every read you finish adds fireflies. Longer reads add more, up to 25 at a time.',
      'Spend 40 on a pouch in your collection.',
    ],
  },
  'share-card': {
    q: 'proud',
    title: 'Make it yours',
    points: [
      'Swipe the card to try other layouts.',
      'Change the text colour, and what sits beside your name.',
      'Cards are see-through, made to sit on top of a story.',
    ],
  },
};

/** The reader's guide, step by step (components/reader/ReaderGuide.tsx draws it). */
export function readerSteps(isPdf: boolean): { q: QExpression; title: string; body: string }[] {
  return [
    {
      q: 'pointing',
      title: 'Turning pages',
      body: 'Tap the right edge for the next page and the left edge to go back, or swipe. Tap the middle to show the menus.',
    },
    {
      q: 'thinking',
      title: 'Highlights and quotes',
      body: 'Press and hold a word, then drag to select. Pick a colour to highlight it, add a private note, or make a quote card to share. Tap a highlight later to edit its note, share it or remove it.',
    },
    {
      q: 'reading',
      title: 'Finding your place',
      body: isPdf
        ? 'In the menus: bookmark a page, jump to contents, bookmarks and highlights, or change the theme. To make a PDF’s text bigger, pinch the page to zoom in.'
        : 'In the menus: bookmark a page, jump to contents, bookmarks and highlights, or change the theme and type size.',
    },
    {
      q: 'thumbsup',
      title: 'Reading here counts',
      body: 'Track a read and Quire times only the minutes you spend reading, and counts your pages. Close the book to save it toward your streak.',
    },
  ];
}

/**
 * The Guides page (app/guides.tsx): every tip in one place, plus two topics no
 * single screen owns. Built from TIPS and readerSteps, so there is one copy of
 * each sentence.
 */
export interface Guide {
  id: string;
  q: QExpression;
  title: string;
  summary: string;
  points: { head?: string; text: string }[];
}

const plain = (points: string[]) => points.map((text) => ({ text }));

export function guides(): Guide[] {
  return [
    {
      id: 'sessions',
      q: 'reading',
      title: 'Timing your reading',
      summary: 'Sessions, logging a read you forgot to time',
      points: plain([
        'Tap the record button to time a session while you read a paper book or listen to an audiobook.',
        'Forgot to time one? Tap Log on the streak card at Home and enter the pages and minutes.',
        'Every session earns XP and fireflies, and keeps your streak going.',
      ]),
    },
    {
      // Numbers from restore_streak() (20260804000000_streak_restores.sql).
      id: 'streaks',
      q: 'confident',
      title: 'Streaks and restores',
      summary: 'What keeps a streak, and how to get one back',
      points: plain([
        'Read on any day to keep your streak. A day with no reading breaks it.',
        'You have 5 restores. For 48 hours after a break you can spend one to bring the streak back.',
        'Restores work on streaks of 3 days or more.',
      ]),
    },
    {
      id: 'reader',
      q: 'thinking',
      title: 'Reading in Quire',
      summary: 'Pages, highlights, notes, bookmarks, tracking',
      points: readerSteps(false).map((x) => ({ head: x.title, text: x.body })),
    },
    {
      id: 'files',
      q: TIPS.import.q,
      title: 'EPUBs, PDFs and free books',
      summary: 'Adding a file, free classics, what can be opened',
      points: [
        ...plain(TIPS.import.points),
        ...plain(TIPS['free-books'].points),
        { text: 'Quire opens DRM-free EPUBs and PDFs. Books bought on Kindle, Apple Books or Kobo only open in their own apps.' },
      ],
    },
    {
      id: 'collection',
      q: TIPS.collection.q,
      title: 'Fireflies and curios',
      summary: 'Your jar, pouches, shelves and tiers',
      points: plain([...TIPS.jar.points, ...TIPS.collection.points]),
    },
    {
      id: 'sharing',
      q: TIPS['share-card'].q,
      title: 'Sharing your reading',
      summary: 'Story cards for sessions, streaks and quotes',
      points: plain(TIPS['share-card'].points),
    },
  ];
}

const KEY = 'quire.tipsSeen.v1';

async function seen(): Promise<string[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]') as string[];
  } catch (e) {
    console.warn('[tips] read failed', e);
    return [];
  }
}

export async function hasSeenTip(id: TipId): Promise<boolean> {
  try {
    return (await seen()).includes(id);
  } catch (e) {
    console.warn('[tips] check failed', e);
    // A storage failure must not pop the tip on every visit.
    return true;
  }
}

/** Settings → "Show tips again": every screen's tip shows once more. */
export async function resetTips(): Promise<void> {
  try {
    await AsyncStorage.removeItem(KEY);
  } catch (e) {
    console.warn('[tips] reset failed', e);
  }
}

export async function markTipSeen(id: TipId): Promise<void> {
  try {
    const ids = await seen();
    if (!ids.includes(id)) await AsyncStorage.setItem(KEY, JSON.stringify([...ids, id]));
  } catch (e) {
    console.warn('[tips] save failed', e); // seeing a tip twice is a small enough cost
  }
}
