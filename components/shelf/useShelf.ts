import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useApi } from '@/services/ApiContext';
import type { OwnedCurio, UserBook, UserProfile } from '@/services/types';
import { CURIOS, type CurioKey } from '@/components/curio/curios';
import { useImageLab } from './ImageLab';
import type { SpineArt } from './ShelfPieces';
import {
  arrange, bindingFor, cleanShelf, defaultSize, emptyShelf, palette, spineRatio, SIZE_H,
  type BookLook, type Measured, type ShelfDoc, type Size,
} from '@/lib/shelf/shelf';
import { coverDataUrl, getSpines, loadLocalShelf, saveLocalShelf, type SpinePhoto } from '@/lib/shelf/store';

// Everything a bookcase needs, for the shelf screen and the share composer alike:
// the reader's books and curios, the layout doc (local first, synced when it
// settles), spine photos, and cover colours worked out in the background.

export const pagesOf = (b: UserBook) => b.pageCountOverride ?? b.book.pageCount;

export interface ShelfData {
  labElement: React.ReactElement;
  books: UserBook[] | null;
  curios: OwnedCurio[];
  owned: Map<string, number>;
  profile: UserProfile | null;
  doc: ShelfDoc;
  spines: Record<string, SpinePhoto>;
  loadFailed: boolean;
  reload: () => void;
  update: (fn: (d: ShelfDoc) => ShelfDoc) => void;
  setLook: (id: string, patch: Partial<BookLook>) => void;
  /** Books on show, in shelf order ('b:' entries). */
  seq: string[];
  visible: UserBook[];
  byId: Map<string, UserBook>;
  sizeOf: (b: UserBook) => Size;
  /** Drawing info per 'b:' entry; the same object until something about it changes. */
  artOf: (entry: string) => SpineArt;
  measure: (H: number) => Measured[];
  /** The bookmark that pokes out of books in progress. */
  ribbon: number | 'ribbon';
}

export function useShelf(opts: { colours?: boolean } = {}): ShelfData {
  const api = useApi();
  const lab = useImageLab();
  const [books, setBooks] = useState<UserBook[] | null>(null);
  const [curios, setCurios] = useState<OwnedCurio[]>([]);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [doc, setDoc] = useState<ShelfDoc>(emptyShelf);
  const [spines, setSpines] = useState<Record<string, SpinePhoto>>({});
  const [loadFailed, setLoadFailed] = useState(false);

  // ── The doc: local first, synced 2s after the last change ──────────────────
  const docRef = useRef(doc);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);
  // Edits wait for the phone's stored doc: one made on the empty placeholder
  // would be newer than the real layout and replace it, here and on the server.
  const loaded = useRef(false);
  const booksRef = useRef<UserBook[] | null>(null);

  const flush = useCallback(() => {
    if (syncTimer.current) clearTimeout(syncTimer.current);
    syncTimer.current = null;
    if (!dirty.current) return;
    dirty.current = false;
    // Books that left the library are dropped before saving: the column is
    // size-capped and nothing else ever removes them.
    let out = docRef.current;
    const have = booksRef.current;
    if (have) {
      const ids = new Set(have.map((b) => b.id));
      out = {
        ...out,
        order: out.order.filter((e) => !e.startsWith('b:') || ids.has(e.slice(2))),
        books: Object.fromEntries(Object.entries(out.books).filter(([id]) => ids.has(id))),
      };
    }
    // Offline is fine: the phone keeps it and the next change tries again.
    api.saveShelf(out).catch((e) => {
      dirty.current = true;
      console.warn('[shelf] sync failed', e);
    });
  }, [api]);

  const update = useCallback(
    (fn: (d: ShelfDoc) => ShelfDoc) => {
      if (!loaded.current) return;
      const next = { ...fn(docRef.current), updatedAt: Date.now() };
      docRef.current = next;
      setDoc(next);
      saveLocalShelf(next);
      dirty.current = true;
      if (syncTimer.current) clearTimeout(syncTimer.current);
      syncTimer.current = setTimeout(flush, 2000);
    },
    [flush]
  );

  const setLook = useCallback(
    (id: string, patch: Partial<BookLook>) =>
      update((d) => ({ ...d, books: { ...d.books, [id]: { ...d.books[id], ...patch } } })),
    [update]
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s !== 'active' && flush());
    return () => {
      sub.remove();
      flush();
    };
  }, [flush]);

  const load = useCallback(async () => {
    // The phone's copy first, on its own: a network failure must not throw it
    // away, or the next edit is made on an empty doc.
    const local = await loadLocalShelf().catch(() => null);
    if (local && local.updatedAt > docRef.current.updatedAt) {
      docRef.current = local;
      setDoc(local);
    }
    loaded.current = true;
    try {
      const [bs, cs, prof, remote] = await Promise.all([
        api.getUserBooks(),
        api.getCurios().catch((e) => (console.warn('[shelf] curios', e), [] as OwnedCurio[])),
        api.getProfile().catch((e) => (console.warn('[shelf] profile', e), null)),
        // undefined = the fetch failed; null = this reader has no doc yet.
        api.getShelf().catch((e) => (console.warn('[shelf] remote doc', e), undefined)),
      ]);
      const server = remote ? cleanShelf(remote) : null;
      // Never clobber an edit made while this was loading.
      if (server && server.updatedAt > docRef.current.updatedAt) {
        docRef.current = server;
        setDoc(server);
        saveLocalShelf(server);
      } else if (remote !== undefined && docRef.current.updatedAt > (server?.updatedAt ?? 0)) {
        // The phone is ahead (offline edits, or never synced): push it.
        dirty.current = true;
      }
      booksRef.current = bs;
      if (dirty.current) flush();
      setBooks(bs);
      setCurios(cs);
      setProfile(prof);
      setLoadFailed(false);
    } catch (e) {
      console.warn('[shelf] load failed', e);
      setLoadFailed(true);
    }
  }, [api, flush]);

  useEffect(() => {
    load();
  }, [load]);

  // Spine photos change on the capture screen; pick them up on the way back.
  useFocusEffect(
    useCallback(() => {
      getSpines().then(setSpines);
    }, [])
  );

  // ── Derived ─────────────────────────────────────────────────────────────────
  const owned = useMemo(() => new Map(curios.filter((c) => c.count > 0).map((c) => [c.key, c.count])), [curios]);
  const visible = useMemo(
    () => (books ?? []).filter((b) => doc.show.includes(b.status) && !doc.books[b.id]?.hidden),
    [books, doc.show, doc.books]
  );
  const byId = useMemo(() => new Map((books ?? []).map((b) => [b.id, b])), [books]);
  const colorOf = useCallback(
    (b: UserBook) => spines[b.id]?.color ?? doc.books[b.id]?.color ?? bindingFor(b.book.title)[0],
    [spines, doc.books]
  );
  const sizeOf = useCallback(
    (b: UserBook): Size => doc.books[b.id]?.size ?? defaultSize(b.book.title, pagesOf(b)),
    [doc.books]
  );
  const seq = useMemo(() => arrange(doc, visible, colorOf, sizeOf), [doc, visible, colorOf, sizeOf]);

  // Spine drawing info, cached per book so an unchanged book keeps the same
  // object and its memoised spine skips the re-render.
  const artCache = useRef(new Map<string, { sig: string; art: SpineArt }>());
  const artOf = useCallback(
    (entry: string): SpineArt => {
      const b = byId.get(entry.slice(2));
      if (!b) return { title: '', author: '', color: '#4A4F57', accent: '#F2E8D5' };
      const look = doc.books[b.id] ?? {};
      const [bind, bindInk] = bindingFor(b.book.title);
      const photo = spines[b.id];
      const art: SpineArt = {
        title: b.book.title,
        author: b.book.authors[0] ?? '',
        color: photo?.color ?? look.color ?? bind,
        accent: look.accent ?? (look.color ? undefined : bindInk),
        photo: photo?.uri ?? null,
        flip: !!look.flip,
        cover: b.book.coverUrl,
        hard: sizeOf(b) >= 2,
      };
      const sig = JSON.stringify(art);
      const hit = artCache.current.get(entry);
      if (hit && hit.sig === sig) return hit.art;
      artCache.current.set(entry, { sig, art });
      return art;
    },
    [byId, doc.books, spines, sizeOf]
  );

  const measure = useCallback(
    (H: number): Measured[] =>
      seq.map((e) => {
        const b = byId.get(e.slice(2))!;
        const bh = H * SIZE_H[sizeOf(b)];
        return { key: e, pose: doc.books[b.id]?.pose ?? 'spine', bh, bw: bh * (spines[b.id]?.ratio ?? spineRatio(pagesOf(b))) };
      }),
    [seq, byId, sizeOf, doc.books, spines]
  );

  const ribbon: number | 'ribbon' =
    doc.ribbon !== 'ribbon' && owned.has(doc.ribbon) && doc.ribbon in CURIOS ? CURIOS[doc.ribbon as CurioKey].art : 'ribbon';

  // ── Cover colours, one at a time in the background ─────────────────────────
  // The loop reads the latest books through refs and is only stopped by leaving
  // the screen: cancelling it on every re-render (each colour it saves is one)
  // stopped it after the first book.
  const tried = useRef(new Set<string>());
  const colouring = useRef(false);
  const alive = useRef(true);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const spinesRef = useRef(spines);
  spinesRef.current = spines;
  useEffect(() => () => void (alive.current = false), []);
  useEffect(() => {
    if (opts.colours === false || colouring.current || !books) return;
    colouring.current = true;
    const found: Record<string, Partial<BookLook>> = {};
    const save = () => {
      const got = Object.entries(found);
      if (!got.length || !alive.current) return;
      for (const [id] of got) delete found[id];
      update((d) => ({ ...d, books: { ...d.books, ...Object.fromEntries(got.map(([id, p]) => [id, { ...d.books[id], ...p }])) } }));
    };
    (async () => {
      for (;;) {
        // A book coloured by the first build has no accent yet: do it again.
        const next = visibleRef.current.find((b) => {
          const look = docRef.current.books[b.id];
          return b.book.coverUrl && !spinesRef.current[b.id] && !(look?.color && look?.accent) && !tried.current.has(b.id);
        });
        if (!next || !alive.current) break;
        tried.current.add(next.id);
        try {
          const src = await coverDataUrl(next.book.coverUrl!);
          if (!src || !alive.current) continue;
          const p = palette(await lab.sample(src));
          if (p && alive.current) {
            found[next.id] = p;
            // One write per few books, not per book: each is a whole-doc
            // re-render and an AsyncStorage write.
            if (Object.keys(found).length >= 6) save();
          }
        } catch (e) {
          console.warn('[shelf] cover colour', e);
        }
      }
      save();
      colouring.current = false;
    })();
  }, [books, visible, lab, update, opts.colours]);

  // One object per real change: the bookcase lays itself out again whenever
  // this changes, so a fresh literal every render re-measured every book.
  return useMemo(
    () => ({
      labElement: lab.element, books, curios, owned, profile, doc, spines, loadFailed, reload: load,
      update, setLook, seq, visible, byId, sizeOf, artOf, measure, ribbon,
    }),
    [lab.element, books, curios, owned, profile, doc, spines, loadFailed, load, update, setLook, seq, visible, byId, sizeOf, artOf, measure, ribbon]
  );
}
