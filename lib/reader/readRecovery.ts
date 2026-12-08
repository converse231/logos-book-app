import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert } from 'react-native';
import type { Href } from 'expo-router';
import type { QuireApi } from '@/services/api';
import type { BookFormat, QueuedSession } from '@/services/types';
import { localDateString, useSessionStore, uuidv4 } from '@/stores/sessionStore';
import { sendOrQueue } from '@/lib/sessionQueue';
import { track } from '@/lib/analytics';
import { summarize, type ReadState, type ReadSummary } from '@/lib/reader/readSession';

// A tracked read survives the app being killed mid-book.
//
// While the reader tracks, it keeps ONE snapshot here (book + ReadState), saved
// after each page turn and every time the app goes to the background, which is
// when iOS kills apps. Closing the book normally deletes it. If the app dies
// first, Home finds the leftover on its next focus and offers to save the read.
//
// The recovered read ends at the snapshot's save time (the last page turn or
// the moment the app was backgrounded), never at "now", so the hours the phone
// sat with the app dead don't count, and its local date is the day it was read.

const KEY = 'quire.readerSession.v1';
/** complete_session refuses sessions that ended more than 14 days ago. */
const MAX_AGE_MS = 13 * 24 * 60 * 60 * 1000;

export interface ReaderBook {
  userBookId: string;
  bookId: string;
  format: BookFormat;
  title: string;
  coverUrl: string | null;
  author: string | null;
  /** The reader's length for the book, or null when unknown. */
  pageLength: number | null;
  currentPage: number;
}

export interface PendingRead {
  book: ReaderBook;
  state: ReadState;
  savedAt: number;
}

export async function saveReadSnapshot(book: ReaderBook, state: ReadState) {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify({ book, state, savedAt: Date.now() } satisfies PendingRead));
  } catch (e) {
    console.warn('[readRecovery] snapshot not saved', e);
  }
}

export async function clearReadSnapshot() {
  try {
    await AsyncStorage.removeItem(KEY);
  } catch (e) {
    console.warn('[readRecovery] snapshot not cleared', e);
  }
}

/**
 * The read a killed app left behind, if it is still worth offering. A snapshot
 * that is too old for the server or too short to be a session is dropped here.
 */
export async function takeUnfinishedRead(): Promise<{ pending: PendingRead; summary: ReadSummary } | null> {
  let pending: PendingRead | null = null;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    pending = raw ? (JSON.parse(raw) as PendingRead) : null;
  } catch (e) {
    console.warn('[readRecovery] snapshot unreadable', e);
  }
  if (!pending) return null;
  const summary = summarize(pending.state, pending.savedAt, pending.book.pageLength, pending.book.currentPage);
  if (!summary.qualifies || Date.now() - pending.savedAt > MAX_AGE_MS) {
    await clearReadSnapshot();
    return null;
  }
  return { pending, summary };
}

/** The session complete_session receives for a reader read (live or recovered). */
export function readerSession(book: ReaderBook, sum: ReadSummary, endMs: number): QueuedSession {
  return {
    clientUuid: uuidv4(),
    userBookId: book.userBookId,
    bookId: book.bookId,
    format: book.format,
    // The session's length is ACTIVE time, so pace stays honest.
    startedAt: new Date(endMs - sum.activeMs).toISOString(),
    endedAt: new Date(endMs).toISOString(),
    startPage: sum.startPage,
    endPage: sum.endPage,
    minutesListened: null,
    endPositionMin: null,
    // The day it was read, frozen at the read's end, not when it syncs.
    localDate: localDateString(new Date(endMs)),
    source: 'live',
    enqueuedAt: Date.now(),
    attempts: 0,
  };
}

const dayWord = (ms: number) => {
  const d = new Date(ms);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'earlier today';
  if (d.toDateString() === yesterday.toDateString()) return 'yesterday';
  return `on ${d.toLocaleDateString(undefined, { weekday: 'long' })}`;
};

/**
 * Home's claim (on focus, after the offline queue drains): offers the read a
 * killed app left behind. Save sends it like any session and shows the usual
 * celebration; Discard drops it. Either way the snapshot is gone afterwards.
 */
let offering = false;

export async function offerUnfinishedRead(api: QuireApi, go: (href: Href) => void, onSaved: () => void) {
  // Home can refocus while the question is still up; ask once.
  if (offering) return;
  const left = await takeUnfinishedRead();
  if (!left || offering) return;
  offering = true;
  const done = () => { offering = false; };
  const { pending, summary } = left;
  const mins = Math.max(1, Math.round(summary.activeMs / 60_000));
  const pages = summary.pages ? ` (${summary.pages} ${summary.pages === 1 ? 'page' : 'pages'})` : '';
  Alert.alert(
    'Save your last read?',
    `You read ${pending.book.title} for ${mins} min${pages} ${dayWord(pending.savedAt)}, but Quire closed before it was saved.`,
    [
      { text: 'Discard', style: 'destructive', onPress: () => { done(); clearReadSnapshot(); } },
      {
        text: 'Save it',
        onPress: async () => {
          done();
          await clearReadSnapshot();
          try {
            const result = await sendOrQueue(api, readerSession(pending.book, summary, pending.savedAt));
            onSaved();
            if (!result) {
              Alert.alert('Saved offline', "It'll sync, with your streak and XP, once you're back online.");
              return;
            }
            track('session_completed', {
              format: pending.book.format,
              pagesRead: result.pagesRead,
              durationSeconds: result.durationSeconds,
              isPersonalBest: result.isPersonalBest,
              xpGained: result.xpGained,
              source: 'reader_recovered',
            });
            const store = useSessionStore.getState();
            store.startSession({
              userBookId: pending.book.userBookId,
              bookId: pending.book.bookId,
              bookTitle: pending.book.title,
              coverUrl: pending.book.coverUrl,
              format: pending.book.format,
              startedAtMs: pending.savedAt - summary.activeMs,
              startPage: summary.startPage,
              pageCount: pending.book.pageLength,
              author: pending.book.author,
            });
            store.setResult(result);
            go('/(modals)/session-complete?finished=0' as Href);
          } catch (e: any) {
            // A server verdict (e.g. too old): nothing to retry.
            console.warn('[readRecovery] recovered read rejected', e);
            Alert.alert("Couldn't save that read", e?.message ?? 'Please try again later.');
          }
        },
      },
    ],
  );
}
