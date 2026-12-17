import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { cleanShelf, type ShelfDoc } from './shelf';

// Where the shelf lives on this phone.
//
// The layout doc is cached here and synced to users.shelf (newer wins, like the
// reader's position). Spine photos are files in Documents/spines and never leave
// the phone: same decision as EPUBs (no upload, no storage bill, nothing new in
// the privacy policy). Another phone draws those books as cloth spines in their
// cover colour, which the synced doc carries.

const DOC_KEY = 'quire.shelf.v1';
const SPINES_KEY = 'quire.spines.v1';

export async function loadLocalShelf(): Promise<ShelfDoc | null> {
  try {
    const raw = await AsyncStorage.getItem(DOC_KEY);
    return raw ? cleanShelf(JSON.parse(raw)) : null;
  } catch (e) {
    console.warn('[shelf] local doc unreadable', e);
    return null;
  }
}

export const saveLocalShelf = (doc: ShelfDoc) =>
  AsyncStorage.setItem(DOC_KEY, JSON.stringify(doc)).catch((e) => console.warn('[shelf] local save failed', e));

export interface SpinePhoto {
  uri: string;
  /** Width ÷ height of the straightened spine. */
  ratio: number;
  color: string | null;
}

export async function getSpines(): Promise<Record<string, SpinePhoto>> {
  try {
    return JSON.parse((await AsyncStorage.getItem(SPINES_KEY)) ?? '{}');
  } catch (e) {
    console.warn('[shelf] spine index unreadable', e);
    return {};
  }
}

function dropFile(uri: string) {
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch (e) {
    console.warn('[shelf] could not delete', uri, e);
  }
}

/** Keep a straightened spine (JPEG base64) for a book, replacing any earlier one.
 *  The file name changes every time so expo-image never shows a cached old photo. */
export async function saveSpine(userBookId: string, base64: string, ratio: number, color: string | null): Promise<SpinePhoto> {
  const dir = new Directory(Paths.document, 'spines');
  if (!dir.exists) dir.create({ intermediates: true });
  const file = new File(dir, `${userBookId}-${Date.now()}.jpg`);
  file.write(base64, { encoding: 'base64' });
  const index = await getSpines();
  if (index[userBookId]) dropFile(index[userBookId].uri);
  index[userBookId] = { uri: file.uri, ratio, color };
  await AsyncStorage.setItem(SPINES_KEY, JSON.stringify(index));
  return index[userBookId];
}

export async function removeSpine(userBookId: string): Promise<void> {
  const index = await getSpines();
  if (!index[userBookId]) return;
  dropFile(index[userBookId].uri);
  delete index[userBookId];
  await AsyncStorage.setItem(SPINES_KEY, JSON.stringify(index));
}

/** A cover as a data: URL the image lab can read. Downloaded rather than loaded
 *  by the WebView itself: a cross-origin image taints the canvas and its pixels
 *  can no longer be read. */
export async function coverDataUrl(url: string): Promise<string | null> {
  const tmp = new File(Paths.cache, `cover-${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`);
  try {
    const f = await File.downloadFileAsync(url.replace(/^http:/, 'https:'), tmp);
    const b64 = await f.base64();
    return b64 ? `data:image/jpeg;base64,${b64}` : null;
  } catch (e) {
    console.warn('[shelf] cover download failed', e);
    return null;
  } finally {
    dropFile(tmp.uri);
  }
}
