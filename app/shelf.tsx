import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, Switch, Text, View, useWindowDimensions } from 'react-native';
import { router, useFocusEffect, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, {
  FadeIn, FadeOut, useAnimatedProps, useAnimatedRef, useReducedMotion, useScrollOffset, useSharedValue,
} from 'react-native-reanimated';
import type { OwnedCurio, ReadingStatus, UserBook } from '@/services/types';
import { FONTS } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeContext';
import { Q } from '@/components/shared/Q';
import { SheetScaffold } from '@/components/shared/SheetScaffold';
import { LevelNameBadge } from '@/components/shared/LevelNameBadge';
import { FirstTimeTip } from '@/components/tour/FirstTimeTip';
import { CURIOS, CURIO_KEYS, MARK_KEYS, curioTier, type CurioKey } from '@/components/curio/curios';
import { Bookcase, computeCase, type ScrollLink } from '@/components/shelf/Bookcase';
import { useShelf, pagesOf } from '@/components/shelf/useShelf';
import { BACKS, FINISHES, WALLS, foundPerSet, isUnlocked, wallById, type Finish } from '@/components/shelf/finishes';
import {
  MAX_EXTRA, SCALE_MAX, SCALE_MIN, SIZE_NAMES, decorSize, inkOn, type BookLook, type Pose, type ShelfDoc,
  type Size, type SortMode,
} from '@/lib/shelf/shelf';

// The bookshelf: a standing case of every book you own, with the curios you
// have found set out between them. Spines are photographed (app/shelf-spine.tsx)
// or bound in cloth in the cover's colours.
//
// Hold anything to pick it up. Books reflow around where they would go; curios
// fall onto the shelf below where they are let go. Tap to select, and the dock
// at the bottom becomes that thing's controls.

const INK = '#241E19';
const CARD = '#FCF8ED';
const SUB = '#6B6255';
const GOLD = '#F3C24C';
const POSES: { id: Pose; name: string }[] = [
  { id: 'spine', name: 'Spine' },
  { id: 'face', name: 'Cover' },
  { id: 'lean', name: 'Lean' },
  { id: 'stack', name: 'Stack' },
];
const SORTS: { id: SortMode; name: string }[] = [
  { id: 'mine', name: 'My order' },
  { id: 'rainbow', name: 'Rainbow' },
  { id: 'author', name: 'Author' },
  { id: 'title', name: 'Title' },
  { id: 'recent', name: 'Recently read' },
  { id: 'size', name: 'Tallest first' },
];
const STATUS_NAMES: { id: ReadingStatus; name: string }[] = [
  { id: 'reading', name: 'Reading' },
  { id: 'finished', name: 'Read' },
  { id: 'tbr', name: 'To be read' },
  { id: 'want', name: 'Wishlist' },
  { id: 'dnf', name: "Didn't finish" },
];

/** The floor the case stands on: the wall, a shade darker. */
function floorOf(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return '#' + [16, 8, 0].map((b) => Math.round(((n >> b) & 255) * 0.86).toString(16).padStart(2, '0')).join('');
}

export default function ShelfScreen() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const reduce = useReducedMotion();
  const shelf = useShelf();
  const { doc, update, setLook, byId, sizeOf, owned, curios, books, visible, profile } = shelf;

  const [sel, setSel] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | 'style' | 'decor'>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [dockH, setDockH] = useState(150);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2400);
  }, []);
  useEffect(() => () => void (toastTimer.current && clearTimeout(toastTimer.current)), []);

  const H = doc.zoom ? 205 : 148;
  const caseW = Math.min(width - 24, 560);
  const wall = wallById(doc.wall);
  const fg = inkOn(wall.color);
  const floor = floorOf(wall.color);

  // ── Scrolling, shared with the case so a drag can scroll the page ──────────
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const offset = useScrollOffset(scrollRef);
  const max = useSharedValue(0);
  const locked = useSharedValue(0);
  const sizes = useRef({ content: 0, view: 0 });
  const syncMax = () => (max.value = Math.max(0, sizes.current.content - sizes.current.view));
  const scrollProps = useAnimatedProps(() => ({ scrollEnabled: locked.value === 0 }));
  const top = insets.top + 56;
  const bottom = height - dockH - insets.bottom - 14;
  const link: ScrollLink = useMemo(
    () => ({ ref: scrollRef, offset, max, locked, top, bottom }),
    [scrollRef, offset, max, locked, top, bottom]
  );

  // ── Changes ─────────────────────────────────────────────────────────────────
  const onOrder = useCallback(
    (order: string[]) => {
      if (doc.sort !== 'mine') say('Arranged by hand now');
      update((d) => ({ ...d, sort: 'mine', order: [...order, ...d.order.filter((e) => !order.includes(e))] }));
    },
    [doc.sort, update, say]
  );
  const placeDecor = useCallback(
    (key: string, row: number, x: number) =>
      update((d) => ({ ...d, decor: d.decor.map((e) => (e.key === key ? { ...e, row, x } : e)) })),
    [update]
  );
  const scaleDecor = useCallback(
    (key: string, scale: number) => {
      Haptics.selectionAsync();
      update((d) => ({ ...d, decor: d.decor.map((e) => (e.key === key ? { ...e, scale } : e)) }));
    },
    [update]
  );

  const select = useCallback((key: string | null) => {
    Haptics.selectionAsync();
    setSel((cur) => (key === cur ? null : key));
  }, []);

  /** Screen-reader actions: the same moves a finger makes. */
  const onAction = useCallback(
    (key: string, action: string) => {
      if (action === 'activate') return select(key);
      if (action === 'earlier' || action === 'later') {
        const seq = shelf.seq;
        const i = seq.indexOf(key);
        // Already at that end: nothing moves (and sort must not flip to "mine").
        if (i < 0 || (action === 'earlier' ? i === 0 : i === seq.length - 1)) return;
        const before = action === 'earlier' ? seq[Math.max(0, i - 1)] : seq[i + 2] ?? null;
        const order = seq.filter((e) => e !== key);
        const at = before ? order.indexOf(before) : order.length;
        order.splice(at < 0 ? order.length : at, 0, key);
        return onOrder(order);
      }
      const d = doc.decor.find((e) => `c:${e.key}` === key);
      if (d && (action === 'bigger' || action === 'smaller')) {
        scaleDecor(d.key, Math.min(SCALE_MAX, Math.max(SCALE_MIN, d.scale + (action === 'bigger' ? 0.2 : -0.2))));
      }
    },
    [select, shelf.seq, onOrder, doc.decor, scaleDecor]
  );

  /** A new curio goes to the first shelf with room at its end, else a new shelf. */
  const addDecor = (key: CurioKey) => {
    const geo = computeCase(shelf, caseW, H);
    const s = decorSize(1, H);
    let row = geo.shelves;
    let x = 0.04;
    for (let r = 0; r < geo.shelves; r++) {
      const items = geo.rows[r]?.items ?? [];
      const last = items.at(-1);
      const end = last ? last.x + last.w : 0;
      const at = geo.roomW - s - 6;
      const free = !doc.decor.some((d) => d.row === r && Math.abs(d.x * geo.roomW - at) < decorSize(d.scale, H));
      if (at >= end + 6 && free) {
        row = r;
        x = at / geo.roomW;
        break;
      }
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    update((d) => ({ ...d, decor: [...d.decor, { key, row, x, scale: 1 }] }));
    setSheet(null);
    setSel(`c:${key}`);
    say('Hold it to move it');
    // Bring it into view.
    const y = 200 + geo.boards[Math.min(row, geo.boards.length - 1)] - H * 1.6;
    setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, y), animated: !reduce }), 60);
  };

  const close = useCallback(() => {
    if (sheet) setSheet(null);
    else if (sel) setSel(null);
    else return false;
    return true;
  }, [sheet, sel]);
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', close);
      return () => sub.remove();
    }, [close])
  );

  const selBook = sel?.startsWith('b:') ? byId.get(sel.slice(2)) ?? null : null;
  const selDecor = sel?.startsWith('c:') ? doc.decor.find((d) => `c:${d.key}` === sel) ?? null : null;
  // A selection that went away (hidden, put away, filtered out) clears itself.
  useEffect(() => {
    if (sel && !selBook && !selDecor) setSel(null);
  }, [sel, selBook, selDecor]);

  const pages = visible.reduce((n, b) => n + (b.format === 'audiobook' ? 0 : pagesOf(b) ?? 0), 0);
  const curiosOut = doc.decor.filter((d) => owned.has(d.key)).length;
  const name = profile?.displayName || profile?.username || null;
  const empty = books && shelf.seq.length === 0;

  return (
    <View style={[styles.root, { backgroundColor: wall.color }]}>
      <StatusBar style={fg === INK ? 'dark' : 'light'} />
      {shelf.labElement}

      <Animated.ScrollView
        ref={scrollRef}
        animatedProps={scrollProps}
        showsVerticalScrollIndicator={false}
        onLayout={(e) => {
          sizes.current.view = e.nativeEvent.layout.height;
          syncMax();
        }}
        onContentSizeChange={(_w, h) => {
          sizes.current.content = h;
          syncMax();
        }}
      >
        <View style={[styles.plate, { paddingTop: insets.top + 66 }]}>
          <Text style={[styles.plateName, { color: fg }]} accessibilityRole="header">
            {name ? `${name}’s shelf` : 'My shelf'}
          </Text>
          <View style={styles.plateRow}>
            {profile ? <LevelNameBadge levelName={profile.levelName} size="sm" /> : null}
            <Text style={[styles.plateStats, { color: fg }]}>
              {`${visible.length} ${visible.length === 1 ? 'BOOK' : 'BOOKS'}`}
              {pages ? ` · ${pages.toLocaleString()} PAGES` : ''}
              {curiosOut ? ` · ${curiosOut} CURIO${curiosOut === 1 ? '' : 'S'}` : ''}
            </Text>
          </View>
        </View>

        {shelf.loadFailed && !books ? (
          <Pressable onPress={shelf.reload} style={styles.retry} accessibilityRole="button">
            <Text style={[styles.retryText, { color: fg }]}>Couldn’t load your books. Tap to try again.</Text>
          </Pressable>
        ) : null}
        {empty ? (
          <Empty
            fg={fg}
            hasBooks={(books ?? []).length > 0}
            onAdd={() => router.push('/(modals)/add-book' as Href)}
            onStyle={() => setSheet('style')}
          />
        ) : null}

        <View style={styles.caseWrap}>
          {books ? (
            <Bookcase
              shelf={shelf}
              width={caseW}
              H={H}
              interactive
              sel={sel}
              onSelect={select}
              onOrder={onOrder}
              onPlaceDecor={placeDecor}
              onScaleDecor={scaleDecor}
              onAction={onAction}
              scroll={link}
            />
          ) : (
            <View style={{ height: H * 3 + 120 }} />
          )}
        </View>
        <View style={[styles.floor, { backgroundColor: floor, paddingBottom: dockH + insets.bottom + 40 }]}>
          <Text style={[styles.brand, { color: inkOn(floor) }]}>
            QUIRE · TRACK EVERY PAGE
          </Text>
        </View>
      </Animated.ScrollView>

      <View style={[styles.topBar, { paddingTop: insets.top + 6 }]} pointerEvents="box-none">
        <RoundBtn icon="chevron-back" label="Back" onPress={() => router.back()} />
        <View style={{ flex: 1 }} />
        <RoundBtn icon="share-outline" label="Share your shelf" onPress={() => router.push('/(modals)/share-shelf' as Href)} />
      </View>

      {toast ? (
        <Animated.View
          entering={reduce ? undefined : FadeIn.duration(160)}
          exiting={reduce ? undefined : FadeOut.duration(200)}
          style={[styles.toast, { bottom: insets.bottom + dockH + 24 }]}
          pointerEvents="none"
          accessibilityLiveRegion="polite"
        >
          <Text style={styles.toastText}>{toast}</Text>
        </Animated.View>
      ) : null}

      <View style={[styles.dock, { bottom: insets.bottom + 14 }]} onLayout={(e) => setDockH(e.nativeEvent.layout.height)}>
        {selBook ? (
          <BookCard
            book={selBook}
            look={doc.books[selBook.id] ?? {}}
            size={sizeOf(selBook)}
            hasPhoto={!!shelf.spines[selBook.id]}
            setLook={(p) => setLook(selBook.id, p)}
            onClose={() => setSel(null)}
            onHide={() => {
              setLook(selBook.id, { hidden: true });
              setSel(null);
              say('Hidden. Put it back in Style.');
            }}
          />
        ) : selDecor ? (
          <CurioCard
            curioKey={selDecor.key as CurioKey}
            count={owned.get(selDecor.key) ?? 1}
            scale={selDecor.scale}
            onScale={(s) => scaleDecor(selDecor.key, s)}
            onClose={() => setSel(null)}
            onPutAway={() => {
              update((d) => ({ ...d, decor: d.decor.filter((e) => e.key !== selDecor.key) }));
              setSel(null);
            }}
          />
        ) : (
          <View style={styles.card}>
            {!empty ? <Text style={styles.hint}>Hold anything to move it · tap to change it</Text> : null}
            <View style={styles.tools}>
              <Tool icon="camera-outline" label="Spines" a11y="Photograph spines" onPress={() => router.push('/shelf-spine' as Href)} />
              <Tool icon="sparkles-outline" label="Decorate" onPress={() => setSheet('decor')} />
              <Tool icon="color-palette-outline" label="Style" onPress={() => setSheet('style')} />
            </View>
          </View>
        )}
      </View>

      {sheet === 'style' ? (
        <View style={[StyleSheet.absoluteFill, styles.over]}>
          <StyleBody doc={doc} curios={curios} books={books ?? []} update={update} setLook={setLook} onClose={() => setSheet(null)} />
        </View>
      ) : null}
      {sheet === 'decor' ? (
        <View style={[StyleSheet.absoluteFill, styles.over]}>
          <SheetScaffold title="Decorate" onClose={() => setSheet(null)} scroll>
            <DecorBody curios={curios} placed={doc.decor.map((d) => d.key)} onPick={addDecor} />
          </SheetScaffold>
        </View>
      ) : null}

      <FirstTimeTip id="shelf" delay={900} />
    </View>
  );
}

// ── Dock cards ──────────────────────────────────────────────────────────────

function CardHead({ title, sub, onClose, action }: { title: string; sub: string; onClose: () => void; action?: React.ReactNode }) {
  return (
    <View style={styles.cardHead}>
      <View style={{ flex: 1 }}>
        <Text style={styles.cardTitle} numberOfLines={1}>{title}</Text>
        <Text style={styles.cardSub} numberOfLines={1}>{sub}</Text>
      </View>
      {action}
      <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Done" style={styles.x}>
        <Ionicons name="close" size={18} color={INK} />
      </Pressable>
    </View>
  );
}

function BookCard({
  book, look, size, hasPhoto, setLook, onClose, onHide,
}: {
  book: UserBook;
  look: BookLook;
  size: Size;
  hasPhoto: boolean;
  setLook: (p: Partial<BookLook>) => void;
  onClose: () => void;
  onHide: () => void;
}) {
  const pose = look.pose ?? 'spine';
  return (
    <View style={styles.card}>
      <CardHead
        title={book.book.title}
        sub={(book.book.authors[0] ?? '').toUpperCase()}
        onClose={onClose}
        action={
          <Pressable
            onPress={() => router.dismissTo(`/(tabs)/library/${book.id}` as Href)}
            style={styles.open}
            accessibilityRole="button"
            accessibilityLabel={`Open ${book.book.title}`}
          >
            <Text style={styles.openText}>Open</Text>
            <Ionicons name="chevron-forward" size={14} color={INK} />
          </Pressable>
        }
      />
      <Segmented label="Show as" options={POSES} value={pose} onPick={(p) => setLook({ pose: p })} />
      <Segmented
        label="Height"
        options={SIZE_NAMES.map((n, i) => ({ id: i as Size, name: n }))}
        value={size}
        onPick={(s) => setLook({ size: s })}
      />
      <View style={styles.tools}>
        <Tool icon="camera-outline" label={hasPhoto ? 'Retake spine' : 'Spine photo'} onPress={() => router.push(`/shelf-spine?userBookId=${book.id}` as Href)} />
        <Tool icon="sync" label="Turn" a11y="Turn the spine over" onPress={() => setLook({ flip: !look.flip })} />
        <Tool icon="eye-off-outline" label="Hide" a11y="Hide from the shelf" onPress={onHide} />
      </View>
    </View>
  );
}

function CurioCard({
  curioKey, count, scale, onScale, onClose, onPutAway,
}: {
  curioKey: CurioKey;
  count: number;
  scale: number;
  onScale: (s: number) => void;
  onClose: () => void;
  onPutAway: () => void;
}) {
  const step = (d: number) => onScale(Math.round(Math.min(SCALE_MAX, Math.max(SCALE_MIN, scale + d)) * 10) / 10);
  const pct = (scale - SCALE_MIN) / (SCALE_MAX - SCALE_MIN);
  return (
    <View style={styles.card}>
      <CardHead title={CURIOS[curioKey].name} sub={(curioTier(count).name ?? 'Found').toUpperCase()} onClose={onClose} />
      <View
        style={styles.sizeRow}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Size"
        accessibilityValue={{ text: `${Math.round(scale * 100)} percent` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 0.2 : -0.2)}
      >
        <Text style={styles.segLabel}>SIZE</Text>
        <Pressable onPress={() => step(-0.2)} style={styles.stepBtn} disabled={scale <= SCALE_MIN} hitSlop={6}>
          <Ionicons name="remove" size={18} color={scale <= SCALE_MIN ? '#B3AA98' : INK} />
        </Pressable>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.max(6, pct * 100)}%` }]} />
        </View>
        <Pressable onPress={() => step(0.2)} style={styles.stepBtn} disabled={scale >= SCALE_MAX} hitSlop={6}>
          <Ionicons name="add" size={18} color={scale >= SCALE_MAX ? '#B3AA98' : INK} />
        </Pressable>
      </View>
      <View style={styles.curioFoot}>
        <Text style={[styles.hint, { flex: 1, textAlign: 'left' }]}>Hold to move · pinch to resize</Text>
        <Pressable onPress={onPutAway} style={styles.putAway} accessibilityRole="button">
          <Ionicons name="archive-outline" size={16} color={INK} />
          <Text style={styles.putAwayText}>Put away</Text>
        </Pressable>
      </View>
    </View>
  );
}

function Segmented<T extends string | number>({
  label, options, value, onPick,
}: {
  label: string;
  options: { id: T; name: string }[];
  value: T;
  onPick: (v: T) => void;
}) {
  return (
    <View style={styles.segRow}>
      <Text style={styles.segLabel}>{label.toUpperCase()}</Text>
      <View style={styles.seg} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map((o) => {
          const on = o.id === value;
          return (
            <Pressable
              key={String(o.id)}
              onPress={() => {
                if (on) return;
                Haptics.selectionAsync();
                onPick(o.id);
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              style={[styles.segItem, on && styles.segOn]}
            >
              <Text style={[styles.segText, on && styles.segTextOn]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
                {o.name}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function RoundBtn({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel={label} style={styles.round}>
      <Ionicons name={icon} size={20} color={INK} />
    </Pressable>
  );
}

function Tool({ icon, label, a11y, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; a11y?: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      style={({ pressed }) => [styles.tool, pressed && styles.toolPressed]}
    >
      <Ionicons name={icon} size={20} color={INK} />
      <Text style={styles.toolLabel} numberOfLines={1} maxFontSizeMultiplier={1.2}>{label}</Text>
    </Pressable>
  );
}

function Empty({ fg, hasBooks, onAdd, onStyle }: { fg: string; hasBooks: boolean; onAdd: () => void; onStyle: () => void }) {
  return (
    <View style={styles.empty}>
      <Q expression={hasBooks ? 'shrug' : 'reading'} size={110} decorative />
      <Text style={[styles.emptyTitle, { color: fg }]}>{hasBooks ? 'Nothing on show' : 'An empty shelf'}</Text>
      <Text style={[styles.emptyBody, { color: fg }]}>
        {hasBooks
          ? 'Your books are hidden or filtered out. Choose what stands here in Style.'
          : 'Add the books you own and they will stand here, spine out.'}
      </Text>
      <Pressable onPress={hasBooks ? onStyle : onAdd} style={styles.emptyBtn} accessibilityRole="button">
        <Text style={styles.emptyBtnText}>{hasBooks ? 'Open Style' : 'Add a book'}</Text>
      </Pressable>
    </View>
  );
}

// ── Sheets ──────────────────────────────────────────────────────────────────

function DecorBody({ curios, placed, onPick }: { curios: OwnedCurio[]; placed: string[]; onPick: (k: CurioKey) => void }) {
  const t = useTheme();
  const owned = CURIO_KEYS.filter((k) => curios.some((c) => c.key === k && c.count > 0));
  const free = owned.filter((k) => !placed.includes(k));
  if (!owned.length) {
    return (
      <View style={styles.decorEmpty}>
        <Q expression="looking-up" size={96} decorative />
        <Text style={[styles.sheetBody, { color: t.textSec }]}>
          Curios you find in pouches can stand on your shelf. Read to catch fireflies, then open a pouch.
        </Text>
        <Pressable onPress={() => router.push('/collection' as Href)} style={styles.emptyBtn} accessibilityRole="button">
          <Text style={styles.emptyBtnText}>Open the collection</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View>
      <Text style={[styles.sheetBody, { color: t.textSec }]}>Tap one to set it on your shelf.</Text>
      {free.length === 0 ? <Text style={[styles.sheetNote, { color: t.textSec }]}>Every curio you own is already out.</Text> : null}
      <View style={styles.decorGrid}>
        {free.map((k) => (
          <Pressable
            key={k}
            onPress={() => onPick(k)}
            style={[styles.decorCell, { borderColor: t.border, backgroundColor: t.bgTer }]}
            accessibilityRole="button"
            accessibilityLabel={`Add ${CURIOS[k].name}`}
          >
            <Image source={CURIOS[k].art} style={styles.decorArt} contentFit="contain" transition={0} />
            <Text style={[styles.decorName, { color: t.text }]} numberOfLines={1}>{CURIOS[k].name}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** A tiny bookcase in a finish, for the wood picker. */
function MiniCase({ f, back }: { f: Finish; back: string }) {
  return (
    <View style={[styles.mini, { backgroundColor: f.frame }]}>
      {[0, 1].map((i) => (
        <View key={i} style={[styles.miniBay, { backgroundColor: back }]}>
          <View style={[styles.miniBoard, { backgroundColor: f.board }]} />
        </View>
      ))}
    </View>
  );
}

function StyleBody({
  doc, curios, books, update, setLook, onClose,
}: {
  doc: ShelfDoc;
  curios: OwnedCurio[];
  books: UserBook[];
  update: (fn: (d: ShelfDoc) => ShelfDoc) => void;
  setLook: (id: string, patch: Partial<BookLook>) => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const found = foundPerSet(curios);
  const marks = MARK_KEYS.filter((k) => curios.some((c) => c.key === k && c.count > 0));
  const hidden = books.filter((b) => doc.books[b.id]?.hidden);
  const back = BACKS.find((b) => b.id === doc.back)?.color ?? BACKS[0].color;
  const pick = (patch: Partial<ShelfDoc>) => {
    Haptics.selectionAsync();
    update((d) => ({ ...d, ...patch }));
  };
  const Section = ({ children }: { children: string }) => <Text style={[styles.section, { color: t.textSec }]}>{children}</Text>;

  return (
    <SheetScaffold title="Style" onClose={onClose} scroll>
      <Section>WOOD</Section>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.swatchRow}>
        {FINISHES.map((f) => {
          const open = isUnlocked(f, found);
          const on = doc.finish === f.id;
          return (
            <Pressable
              key={f.id}
              onPress={() => (open ? pick({ finish: f.id }) : Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning))}
              accessibilityRole="button"
              accessibilityState={{ selected: on, disabled: !open }}
              accessibilityLabel={open ? f.name : `${f.name}, locked. Find ${f.unlock!.need} in ${f.unlock!.label}`}
              style={[styles.woodCell, on && { borderColor: t.border, backgroundColor: t.bgTer }]}
            >
              <View style={!open && { opacity: 0.35 }}>
                <MiniCase f={f} back={back} />
              </View>
              {!open ? <Ionicons name="lock-closed" size={14} color={t.text} style={styles.lock} /> : null}
              <Text style={[styles.swatchName, { color: t.text }]} numberOfLines={1}>{f.name}</Text>
              {!open ? (
                <Text style={[styles.swatchHint, { color: t.textSec }]} numberOfLines={2}>
                  {`${Math.min(found[f.unlock!.set], f.unlock!.need)}/${f.unlock!.need} ${f.unlock!.label}`}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>

      <Section>BEHIND THE BOOKS</Section>
      <Dots items={BACKS} value={doc.back} onPick={(id) => pick({ back: id })} />

      <Section>WALL</Section>
      <Dots items={WALLS} value={doc.wall} onPick={(id) => pick({ wall: id })} />

      <Section>BOOKMARK IN WHAT YOU’RE READING</Section>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.swatchRow}>
        <Pressable
          onPress={() => pick({ ribbon: 'ribbon' })}
          accessibilityRole="button"
          accessibilityLabel="Plain ribbon"
          accessibilityState={{ selected: doc.ribbon === 'ribbon' }}
          style={[styles.markCell, doc.ribbon === 'ribbon' && { borderColor: t.border, backgroundColor: t.bgTer }]}
        >
          <View style={styles.ribbonMini} />
        </Pressable>
        {marks.map((k) => (
          <Pressable
            key={k}
            onPress={() => pick({ ribbon: k })}
            accessibilityRole="button"
            accessibilityLabel={CURIOS[k].name}
            accessibilityState={{ selected: doc.ribbon === k }}
            style={[styles.markCell, doc.ribbon === k && { borderColor: t.border, backgroundColor: t.bgTer }]}
          >
            <Image source={CURIOS[k].art} style={styles.markArt} contentFit="contain" transition={0} />
          </Pressable>
        ))}
      </ScrollView>
      {marks.length === 0 ? <Text style={[styles.sheetNote, { color: t.textSec }]}>Find bookmarks in Many worlds to use them here.</Text> : null}

      <Section>ARRANGE</Section>
      <View style={styles.chips}>
        {SORTS.map((s) => (
          <Chip key={s.id} label={s.name} on={doc.sort === s.id} onPress={() => pick({ sort: s.id })} />
        ))}
      </View>

      <Section>ON THE SHELF</Section>
      <View style={styles.chips}>
        {STATUS_NAMES.map((s) => {
          const on = doc.show.includes(s.id);
          return (
            <Chip
              key={s.id}
              label={s.name}
              on={on}
              onPress={() => pick({ show: on ? doc.show.filter((x) => x !== s.id) : [...doc.show, s.id] })}
            />
          );
        })}
      </View>

      <View style={styles.switchRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.switchLabel, { color: t.text }]}>Empty shelves</Text>
          <Text style={[styles.sheetNote, { color: t.textSec, marginTop: 2 }]}>Room below your books for curios</Text>
        </View>
        <View
          style={styles.stepper}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Empty shelves"
          accessibilityValue={{ now: doc.extra, min: 0, max: MAX_EXTRA }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) =>
            pick({ extra: Math.min(MAX_EXTRA, Math.max(0, doc.extra + (e.nativeEvent.actionName === 'increment' ? 1 : -1))) })
          }
        >
          <Pressable onPress={() => pick({ extra: Math.max(0, doc.extra - 1) })} style={[styles.stepBtn, { borderColor: t.border }]} hitSlop={6}>
            <Ionicons name="remove" size={18} color={t.text} />
          </Pressable>
          <Text style={[styles.stepNum, { color: t.text }]}>{doc.extra}</Text>
          <Pressable onPress={() => pick({ extra: Math.min(MAX_EXTRA, doc.extra + 1) })} style={[styles.stepBtn, { borderColor: t.border }]} hitSlop={6}>
            <Ionicons name="add" size={18} color={t.text} />
          </Pressable>
        </View>
      </View>

      <View style={styles.switchRow}>
        <Text style={[styles.switchLabel, { color: t.text, flex: 1 }]}>Close-up</Text>
        <Switch
          value={doc.zoom}
          onValueChange={(v) => pick({ zoom: v })}
          accessibilityLabel="Close-up: bigger books"
          trackColor={{ true: '#F0764F', false: t.textTer }}
          thumbColor={CARD}
        />
      </View>

      {hidden.length ? (
        <>
          <Section>HIDDEN</Section>
          {hidden.map((b) => (
            <View key={b.id} style={styles.hiddenRow}>
              <Text style={[styles.hiddenTitle, { color: t.text }]} numberOfLines={1}>{b.book.title}</Text>
              <Pressable onPress={() => setLook(b.id, { hidden: false })} accessibilityRole="button" hitSlop={8}>
                <Text style={[styles.hiddenBack, { color: t.accentText }]}>PUT BACK</Text>
              </Pressable>
            </View>
          ))}
        </>
      ) : null}
    </SheetScaffold>
  );
}

function Dots({ items, value, onPick }: { items: readonly { id: string; name: string; color: string }[]; value: string; onPick: (id: string) => void }) {
  const t = useTheme();
  return (
    <View style={styles.dotRow}>
      {items.map((w) => (
        <Pressable
          key={w.id}
          onPress={() => onPick(w.id)}
          accessibilityRole="button"
          accessibilityLabel={w.name}
          accessibilityState={{ selected: value === w.id }}
          style={[styles.dot, { backgroundColor: w.color, borderColor: t.border }, value === w.id && styles.dotOn]}
        />
      ))}
    </View>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={[styles.chip, { borderColor: t.border, backgroundColor: on ? GOLD : t.bgTer }]}
    >
      <Text style={[styles.chipText, { color: on ? INK : t.text }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  // Sheets cover the top bar's buttons, which sit at zIndex 2.
  over: { zIndex: 5 },
  topBar: { position: 'absolute', zIndex: 2, left: 0, right: 0, flexDirection: 'row', paddingHorizontal: 14 },
  round: {
    width: 42, height: 42, borderRadius: 21, backgroundColor: CARD, borderWidth: 2, borderColor: INK,
    alignItems: 'center', justifyContent: 'center', boxShadow: `2px 2px 0px ${INK}`,
  },
  plate: { paddingHorizontal: 22, gap: 8, marginBottom: 18 },
  plateName: { fontFamily: FONTS.serifBold, fontSize: 30, letterSpacing: -0.3 },
  plateRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  plateStats: { fontFamily: FONTS.monoMedium, fontSize: 11, letterSpacing: 0.6, opacity: 0.8 },
  caseWrap: { alignItems: 'center', zIndex: 1 },
  floor: { marginTop: -2, borderTopWidth: 2, borderColor: INK, paddingTop: 26 },
  brand: { textAlign: 'center', fontFamily: FONTS.monoMedium, fontSize: 10, letterSpacing: 1.6, opacity: 0.45 },
  retry: { padding: 30 },
  retryText: { fontFamily: FONTS.uiMedium, fontSize: 15, textAlign: 'center' },
  empty: { alignItems: 'center', paddingHorizontal: 40, paddingBottom: 18, gap: 10 },
  emptyTitle: { fontFamily: FONTS.serifBold, fontSize: 22 },
  emptyBody: { fontFamily: FONTS.uiRegular, fontSize: 15, textAlign: 'center', lineHeight: 21, opacity: 0.85 },
  emptyBtn: {
    marginTop: 8, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 14, backgroundColor: '#F0764F',
    borderWidth: 2, borderColor: INK, boxShadow: `3px 3px 0px ${INK}`,
  },
  emptyBtnText: { fontFamily: FONTS.uiBold, fontSize: 15, color: INK },
  toast: {
    position: 'absolute', alignSelf: 'center', backgroundColor: INK, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9,
  },
  toastText: { fontFamily: FONTS.uiSemiBold, fontSize: 13.5, color: CARD },
  dock: { position: 'absolute', left: 12, right: 12 },
  card: {
    backgroundColor: CARD, borderWidth: 2, borderColor: INK, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 12,
    boxShadow: `4px 4px 0px ${INK}`, gap: 12,
  },
  hint: { fontFamily: FONTS.uiMedium, fontSize: 12.5, color: SUB, textAlign: 'center' },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardTitle: { fontFamily: FONTS.serifBold, fontSize: 19, color: INK },
  cardSub: { fontFamily: FONTS.monoMedium, fontSize: 10.5, letterSpacing: 0.6, color: SUB, marginTop: 2 },
  open: {
    flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: 12, paddingRight: 8, height: 34, borderRadius: 17,
    borderWidth: 2, borderColor: INK, backgroundColor: GOLD,
  },
  openText: { fontFamily: FONTS.uiBold, fontSize: 13, color: INK },
  x: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: INK, alignItems: 'center', justifyContent: 'center' },
  segRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  segLabel: { width: 62, fontFamily: FONTS.uiBold, fontSize: 10.5, letterSpacing: 0.8, color: SUB },
  seg: { flex: 1, flexDirection: 'row', borderWidth: 2, borderColor: INK, borderRadius: 12, padding: 2, backgroundColor: '#F0E6D3' },
  segItem: { flex: 1, minHeight: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  segOn: { backgroundColor: GOLD, borderWidth: 1.5, borderColor: INK },
  segText: { fontFamily: FONTS.uiSemiBold, fontSize: 13, color: SUB },
  segTextOn: { color: INK, fontFamily: FONTS.uiBold },
  tools: { flexDirection: 'row', gap: 8 },
  tool: {
    flex: 1, alignItems: 'center', gap: 3, minHeight: 54, justifyContent: 'center', borderRadius: 14,
    borderWidth: 2, borderColor: INK, backgroundColor: '#F0E6D3',
  },
  toolPressed: { backgroundColor: '#E5D8BF' },
  toolLabel: { fontFamily: FONTS.uiSemiBold, fontSize: 12, color: INK },
  sizeRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepBtn: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: INK, alignItems: 'center', justifyContent: 'center' },
  track: { flex: 1, height: 12, borderRadius: 6, borderWidth: 2, borderColor: INK, backgroundColor: '#F0E6D3', overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: GOLD },
  curioFoot: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  putAway: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 38, borderRadius: 19,
    borderWidth: 2, borderColor: INK, backgroundColor: '#F0E6D3',
  },
  putAwayText: { fontFamily: FONTS.uiBold, fontSize: 13, color: INK },
  section: { fontFamily: FONTS.uiBold, fontSize: 12, letterSpacing: 0.8, marginTop: 20, marginBottom: 10 },
  sheetBody: { fontFamily: FONTS.uiRegular, fontSize: 15, lineHeight: 21, textAlign: 'center' },
  sheetNote: { fontFamily: FONTS.uiRegular, fontSize: 13, marginTop: 8 },
  swatchRow: { gap: 10, paddingRight: 8 },
  woodCell: { width: 96, padding: 6, borderRadius: 12, borderWidth: 2, borderColor: 'transparent', gap: 5, alignItems: 'center' },
  mini: { width: 56, height: 64, borderWidth: 2, borderColor: INK, borderRadius: 4, padding: 5, gap: 4 },
  miniBay: { flex: 1, borderWidth: 1.5, borderColor: INK, justifyContent: 'flex-end' },
  miniBoard: { height: 4, borderTopWidth: 1.5, borderColor: INK },
  lock: { position: 'absolute', top: 30 },
  swatchName: { fontFamily: FONTS.uiSemiBold, fontSize: 12, textAlign: 'center' },
  swatchHint: { fontFamily: FONTS.mono, fontSize: 9.5, textAlign: 'center' },
  dotRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  dot: { width: 40, height: 40, borderRadius: 20, borderWidth: 2 },
  dotOn: { boxShadow: `0px 0px 0px 3px #F0764F` },
  markCell: { width: 56, height: 56, borderRadius: 12, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  markArt: { width: 48, height: 48 },
  ribbonMini: { width: 8, height: 36, backgroundColor: '#F0764F', borderWidth: 1.5, borderColor: INK },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 2 },
  chipText: { fontFamily: FONTS.uiSemiBold, fontSize: 13 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 20 },
  switchLabel: { fontFamily: FONTS.uiSemiBold, fontSize: 15 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepNum: { fontFamily: FONTS.monoBold, fontSize: 16, minWidth: 16, textAlign: 'center' },
  hiddenRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, gap: 12 },
  hiddenTitle: { flex: 1, fontFamily: FONTS.uiMedium, fontSize: 15 },
  hiddenBack: { fontFamily: FONTS.uiBold, fontSize: 12, letterSpacing: 0.6 },
  decorEmpty: { alignItems: 'center', gap: 12, paddingVertical: 8 },
  decorGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14, justifyContent: 'center' },
  decorCell: { width: 92, alignItems: 'center', gap: 4, padding: 6, borderRadius: 12, borderWidth: 2 },
  decorArt: { width: 64, height: 64 },
  decorName: { fontFamily: FONTS.uiSemiBold, fontSize: 11.5 },
});
