import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  FadeIn,
  useAnimatedKeyboard,
  useAnimatedStyle,
  useReducedMotion,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { BORDER_WIDTH, FONTS, NO_FONT_PAD, RADIUS, hardShadow } from '@/theme/tokens';
import { coverGrid, useTabBarSpace } from '@/theme/layout';
import { useFabScroll } from '@/components/navigation/fabDock';
import { useApi } from '@/services/ApiContext';
import { ReadingStatus, UserBook } from '@/services/types';
import { ScreenBackground } from '@/components/shared/ScreenBackground';
import { PressBlock } from '@/components/shared/PressBlock';
import { PrimaryButton } from '@/components/shared/PrimaryButton';
import { PressChip } from '@/components/shared/PressChip';
import { Q } from '@/components/shared/Q';
import { Skeleton } from '@/components/shared/Skeleton';
import { ErrorState } from '@/components/shared/ErrorState';
import { BookGridCard } from '@/components/library/BookGridCard';
import { BookListCard } from '@/components/library/BookListCard';
import { RefreshingOverlay, HIDDEN_SPINNER } from '@/components/shared/RefreshingOverlay';
import { getBookProgress } from '@/components/library/bookProgress';
import { useLibraryStore, isLibraryFilterActive } from '@/stores/libraryStore';
import { EASE } from '@/theme/motion';
import { STATUS_LABEL, STATUS_SHORT } from '@/lib/readingStatus';
import { listEbookIds } from '@/lib/reader/ebooks';

type StatusTab = 'all' | ReadingStatus;

// `a11y` is the full name: VoiceOver spells "TBR" / "DNF" out letter by letter.
const STATUS_TABS: { key: StatusTab; label: string; a11y: string }[] = [
  { key: 'all', label: 'All', a11y: 'All books' },
  ...(['reading', 'tbr', 'finished', 'want', 'dnf'] as const).map((k) => ({
    key: k,
    label: STATUS_SHORT[k],
    a11y: STATUS_LABEL[k],
  })),
];

// Library shelf (blueprint Section 3). Two-column grid of the user's books with
// status tabs, a bottom-anchored search in the thumb zone, and a filter/sort
// sheet. Search filters the shelf locally; the add / scan affordances open the
// catalog flows. Deep link: quire://library
export default function Library() {
  const t = useTheme();
  const router = useRouter();
  const api = useApi();
  const insets = useSafeAreaInsets();
  const dockBottom = useTabBarSpace(12);
  const fabScroll = useFabScroll();
  const reduce = useReducedMotion();
  // The shelf lives inside the centred reading column on tablets, so cells are
  // measured against the COLUMN, not the device — otherwise 3 columns on an iPad
  // gives 320dp covers. The extra column keeps cells at their designed size.
  const { width } = useWindowDimensions();
  const { columns, cellWidth } = coverGrid(width, 3, 12); // 18px gutters, 12px column gaps

  // Lift the bottom-anchored search dock above the keyboard. Driven by Reanimated's
  // useAnimatedKeyboard on BOTH platforms — it takes control of the Android keyboard
  // when mounted, so we must apply the height there too (not just iOS).
  const keyboard = useAnimatedKeyboard();
  // The dock rests above the floating tab bar, which the keyboard covers, so it
  // lifts only as far as 12dp over the keyboard, not by the keyboard's full height.
  const dockStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.max(0, keyboard.height.value + 12 - dockBottom) }],
  }));

  const [books, setBooks] = useState<UserBook[] | null>(null);
  const [statusTab, setStatusTab] = useState<StatusTab>('all');
  // `?status=tbr` (Home's "Pick your next read") opens on that shelf. A tab
  // screen stays mounted, so the param is applied and then CLEARED: left in place,
  // tapping "All" and coming back through the same link changed nothing.
  const { status: statusParam } = useLocalSearchParams<{ status?: string }>();
  useEffect(() => {
    if (!statusParam) return;
    if (STATUS_TABS.some((x) => x.key === statusParam)) setStatusTab(statusParam as StatusTab);
    router.setParams({ status: undefined });
  }, [statusParam, router]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  // Books with an EPUB in Quire on this phone, and the chip that narrows to them.
  const [ebookIds, setEbookIds] = useState<Set<string>>(new Set());
  const [ebooksOnly, setEbooksOnly] = useState(false);

  const sort = useLibraryStore((s) => s.sort);
  const formatFilter = useLibraryStore((s) => s.formatFilter);
  const favoritesOnly = useLibraryStore((s) => s.favoritesOnly);
  const filterActive = useLibraryStore((s) => isLibraryFilterActive(s));
  const view = useLibraryStore((s) => s.view);
  const setView = useLibraryStore((s) => s.setView);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      setError(false);
      listEbookIds()
        .then((ids) => {
          if (!alive) return;
          setEbookIds(ids);
          if (ids.size === 0) setEbooksOnly(false);
        })
        .catch((e) => console.warn('[library] ebook list unreadable', e));
      api.getUserBooks()
        .then((b) => alive && setBooks(b))
        .catch(() => alive && setError(true))
        .finally(() => setRefreshing(false));
      return () => {
        alive = false;
      };
    }, [api, nonce])
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    setNonce((n) => n + 1);
  }, []);

  const visible = useMemo(() => {
    if (!books) return [];
    const q = query.trim().toLowerCase();
    let list = books.filter((b) => {
      if (statusTab !== 'all' && b.status !== statusTab) return false;
      if (formatFilter !== 'all' && b.format !== formatFilter) return false;
      if (favoritesOnly && !b.isFavorite) return false;
      if (ebooksOnly && !ebookIds.has(b.id)) return false;
      if (q) {
        const hay = `${b.book.title} ${b.book.authors.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    list = [...list];
    if (sort === 'title') list.sort((a, b) => a.book.title.localeCompare(b.book.title));
    else if (sort === 'author')
      list.sort((a, b) => (a.book.authors[0] ?? '').localeCompare(b.book.authors[0] ?? ''));
    else if (sort === 'progress')
      list.sort((a, b) => getBookProgress(b).pct - getBookProgress(a).pct);
    return list;
  }, [books, statusTab, query, sort, formatFilter, favoritesOnly, ebooksOnly, ebookIds]);

  const goDetail = (id: string) => router.push(`/(tabs)/library/${id}` as Href);
  const shelfEmpty = books !== null && books.length === 0;
  const clearNarrowing = () => {
    setQuery('');
    useLibraryStore.getState().reset(); // filters + sort only; the grid/list view survives reset()
  };

  const Header = (
    <View style={styles.header}>
      <View style={styles.titleRow}>
        <View style={styles.titleText}>
          <Text style={[styles.title, { color: t.text }]} accessibilityRole="header">Library</Text>
          <Text style={[styles.count, { color: t.textSec }]}>
            {books ? `${visible.length} ${visible.length === 1 ? 'book' : 'books'}` : ' '}
          </Text>
        </View>
        <View style={styles.headerActions}>
          <IconBtn
            icon={view === 'grid' ? 'list-outline' : 'grid-outline'}
            label={view === 'grid' ? 'Switch to list view' : 'Switch to grid view'}
            onPress={() => { Haptics.selectionAsync(); setView(view === 'grid' ? 'list' : 'grid'); }}
            t={t}
          />
          {/* Hidden on an empty shelf: the empty state's button is the one primary there. */}
          {shelfEmpty ? null : (
            <PressBlock
              onPress={() => router.push('/(modals)/add-book' as Href)}
              accessibilityLabel="Add book"
              offset={3}
              style={[styles.addBtn, { backgroundColor: t.accent, borderColor: t.border }]}
            >
              <Ionicons name="add" size={20} color={t.onAccent} />
              <Text style={[styles.addBtnText, { color: t.onAccent }]}>Add book</Text>
            </PressBlock>
          )}
        </View>
      </View>

      {/* The chips scale 6% when selected, and a horizontal ScrollView clips
          everything outside its frame — so the row reserves the overshoot as
          padding and pulls it back out with a matching negative margin. Layout is
          unchanged; the chips just have room to grow into. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabsScroll}
        contentContainerStyle={styles.tabs}
      >
        {STATUS_TABS.map((tab) => {
          const active = tab.key === statusTab;
          return (
            <PressChip
              key={tab.key}
              selected={active}
              onPress={() => setStatusTab(tab.key)}
              accessibilityLabel={tab.a11y}
              // Selected = coral outline + muted fill, the chip-selected look used across the app.
              style={[styles.tab, { borderColor: active ? t.accent : t.border, backgroundColor: active ? t.accentMuted : 'transparent' }]}
            >
              <Text style={[styles.tabText, { color: active ? t.accentText : t.textSec }]}>{tab.label}</Text>
            </PressChip>
          );
        })}
        {/* A toggle, not a status: books you can read right here. Combines with the
            status tabs ("Reading" + "EPUB" = what you're reading in Quire). Only
            shown once there is an EPUB to find. */}
        {ebookIds.size > 0 ? (
          <>
            <View style={[styles.tabDivider, { backgroundColor: t.border }]} />
            <PressChip
              selected={ebooksOnly}
              onPress={() => setEbooksOnly((v) => !v)}
              accessibilityLabel={ebooksOnly ? 'Showing books with a file in Quire. Show all' : 'Show only books with an EPUB or PDF in Quire'}
              style={[styles.tab, styles.epubTab, { borderColor: ebooksOnly ? t.accent : t.border, backgroundColor: ebooksOnly ? t.accentMuted : 'transparent' }]}
            >
              <Ionicons name="tablet-portrait-outline" size={14} color={ebooksOnly ? t.accentText : t.textSec} />
              <Text style={[styles.tabText, { color: ebooksOnly ? t.accentText : t.textSec }]}>E-books</Text>
            </PressChip>
          </>
        ) : null}
      </ScrollView>
    </View>
  );

  return (
    <ScreenBackground>
      {error && !books ? (
        <ErrorState onRetry={() => setNonce((n) => n + 1)} />
      ) : books === null ? (
        <SkeletonGrid cellWidth={cellWidth} topInset={insets.top + 8} />
      ) : (
        <Animated.View style={styles.flex} entering={reduce ? undefined : FadeIn.duration(300).easing(EASE.out)}>
          <FlatList {...fabScroll}
            key={`${view}-${columns}`}
            data={visible}
            keyExtractor={(item) => item.id}
            numColumns={view === 'grid' ? columns : 1}
            ListHeaderComponent={Header}
            columnWrapperStyle={view === 'grid' ? styles.column : undefined}
            contentContainerStyle={[
              styles.content,
              { paddingTop: insets.top + 8, paddingBottom: dockBottom + 80 },
            ]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            removeClippedSubviews
            initialNumToRender={12}
            maxToRenderPerBatch={12}
            windowSize={7}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} {...HIDDEN_SPINNER} />
            }
            renderItem={({ item }) =>
              view === 'grid' ? (
                <BookGridCard userBook={item} width={cellWidth} onPress={() => goDetail(item.id)} />
              ) : (
                <BookListCard userBook={item} onPress={() => goDetail(item.id)} />
              )
            }
            ListEmptyComponent={
              <EmptyState
                t={t}
                shelfEmpty={shelfEmpty}
                statusTab={statusTab}
                narrowed={query.trim().length > 0 || filterActive}
                onAdd={() => router.push('/(modals)/add-book' as Href)}
                onGoReading={() => setStatusTab('reading')}
                onClear={clearNarrowing}
              />
            }
          />
        </Animated.View>
      )}

      {/* Bottom-anchored search (thumb zone), lifted above the centre FAB.
          Hidden until the shelf has books — searching nothing is pointless. */}
      {books && books.length > 0 ? (
        <Animated.View
          style={[styles.searchDock, { bottom: dockBottom }, dockStyle]}
          entering={reduce ? undefined : FadeIn.duration(300).easing(EASE.out)}
          pointerEvents="box-none"
        >
          <View style={[styles.searchBar, { backgroundColor: t.bgSec, borderColor: t.border }, hardShadow(t.shadow)]}>
            <Ionicons name="search" size={18} color={t.textSec} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search your library"
              placeholderTextColor={t.textTer}
              style={[styles.searchInput, { color: t.text }]}
              returnKeyType="search"
              accessibilityLabel="Search your library"
            />
            {query.length > 0 ? (
              <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={18} color={t.textTer} />
              </Pressable>
            ) : null}
          </View>
          {/* PressBlock, not a bare Pressable: it is drawn as a hard-shadow block, so
              it must press into its shadow like Add book beside it. */}
          <PressBlock
            onPress={() => router.push('/(modals)/filter-sort' as Href)}
            haptic="light"
            offset={4}
            accessibilityLabel="Filter and sort"
            style={[styles.filterBtn, { backgroundColor: t.bgSec, borderColor: t.border }]}
          >
            <Ionicons name="options-outline" size={20} color={filterActive ? t.accentText : t.text} />
            {filterActive ? <View style={[styles.filterDot, { backgroundColor: t.accent, borderColor: t.bgSec }]} /> : null}
          </PressBlock>
        </Animated.View>
      ) : null}

      <RefreshingOverlay refreshing={refreshing} top={insets.top + 8} />
    </ScreenBackground>
  );
}

function IconBtn({
  icon,
  label,
  onPress,
  t,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  t: ReturnType<typeof useTheme>;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.iconBtn,
        { backgroundColor: t.bgSec, borderColor: t.border },
        pressed && { opacity: 0.8 },
      ]}
    >
      <Ionicons name={icon} size={20} color={t.text} />
    </Pressable>
  );
}

// Per-category empty copy. Shown when a status tab has no books (and no search /
// filter is narrowing the shelf) — each gets a prominent "Add books" CTA, except
// Finished and DNF: adding a book never lands it there, so they point at Reading.
const EMPTY_COPY: Record<
  StatusTab,
  { icon: keyof typeof Ionicons.glyphMap; title: string; body: string; cta: string; toReading?: true }
> = {
  all: {
    icon: 'book-outline',
    title: 'Your shelf is empty',
    body: 'Add a book to start tracking sessions, streaks, and pages read.',
    cta: 'Add your first book',
  },
  reading: {
    icon: 'book-outline',
    title: 'Nothing in progress',
    body: 'Add a book and start a session to see it here while you read.',
    cta: 'Add a book to read',
  },
  finished: {
    icon: 'checkmark-done-outline',
    title: 'No finished books yet',
    body: 'Books you complete will land here. Finish one you’re reading to see it.',
    cta: 'Go to Reading',
    toReading: true,
  },
  tbr: {
    icon: 'time-outline',
    title: 'Nothing waiting to be read',
    body: 'Books you already own but haven’t started land here.',
    cta: 'Add a book you own',
  },
  want: {
    icon: 'bookmark-outline',
    title: 'Your wishlist is empty',
    body: 'Save books you want to buy or borrow — they’ll wait here until you’re ready.',
    cta: 'Add to your wishlist',
  },
  dnf: {
    icon: 'close-circle-outline',
    title: 'Nothing set aside',
    body: 'Books you don’t finish will show up here. Nothing to see for now.',
    cta: 'Go to Reading',
    toReading: true,
  },
};

function EmptyState({
  t,
  shelfEmpty,
  statusTab,
  narrowed,
  onAdd,
  onGoReading,
  onClear,
}: {
  t: ReturnType<typeof useTheme>;
  shelfEmpty: boolean;
  statusTab: StatusTab;
  narrowed: boolean;
  onAdd: () => void;
  onGoReading: () => void;
  onClear: () => void;
}) {
  // A search query or active filter narrowed the shelf to nothing — an add
  // button here would be misleading, so show the "nothing matches" state.
  if (narrowed && !shelfEmpty) {
    return (
      <View style={styles.empty}>
        <View style={[styles.emptyIcon, { backgroundColor: t.bgSec, borderColor: t.border }]}>
          <Ionicons name="search-outline" size={28} color={t.textSec} />
        </View>
        <Text style={[styles.emptyTitle, { color: t.text }]}>Nothing matches</Text>
        <Text style={[styles.emptyBody, { color: t.textSec }]}>
          Try a different tab, clear your search, or reset the filters.
        </Text>
        <View style={styles.emptyCtaWrap}>
          <PrimaryButton label="Clear search & filters" variant="secondary" size="md" onPress={onClear} />
        </View>
      </View>
    );
  }

  const copy = EMPTY_COPY[shelfEmpty ? 'all' : statusTab];
  return (
    <View style={styles.empty}>
      <Q expression="reading" size={140} sparkle />
      <Text style={[styles.emptyTitle, { color: t.text }]}>{copy.title}</Text>
      <Text style={[styles.emptyBody, { color: t.textSec }]}>{copy.body}</Text>
      <View style={styles.emptyCtaWrap}>
        {copy.toReading ? (
          <PrimaryButton label={copy.cta} icon="book-outline" onPress={onGoReading} />
        ) : (
          <PrimaryButton label={copy.cta} icon="add" onPress={onAdd} />
        )}
      </View>
    </View>
  );
}

function SkeletonGrid({ cellWidth, topInset }: { cellWidth: number; topInset: number }) {
  return (
    <View style={[styles.content, { paddingTop: topInset }]}>
      <View style={styles.titleRow}>
        <Skeleton width={120} height={30} />
      </View>
      <View style={styles.skelGrid}>
        {Array.from({ length: 6 }).map((_, i) => (
          <View key={i} style={{ width: cellWidth, gap: 6 }}>
            <Skeleton width={cellWidth} height={cellWidth / 0.66} radius={14} />
            <Skeleton width={cellWidth * 0.9} height={12} />
            <Skeleton width={cellWidth * 0.6} height={10} />
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: 18, gap: 18 },
  column: { gap: 12 },
  header: { gap: 16 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  titleText: { gap: 1 },
  title: { fontFamily: FONTS.serifBold, fontSize: 38, lineHeight: 40 },
  count: { fontFamily: FONTS.mono, fontSize: 12, fontVariant: ['tabular-nums'] },
  headerActions: { flexDirection: 'row', gap: 10, marginBottom: 2 },
  iconBtn: { width: 42, height: 42, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center' },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 42,
    paddingHorizontal: 14,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH,
  },
  addBtnText: { fontFamily: FONTS.uiBold, fontSize: 14, ...NO_FONT_PAD },
  tabsScroll: { marginVertical: -6, marginLeft: -5 },
  tabs: { gap: 8, paddingRight: 18, paddingLeft: 5, paddingVertical: 6 },
  tab: { paddingHorizontal: 16, minHeight: 44, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center' },
  tabText: { fontFamily: FONTS.uiSemiBold, fontSize: 13, ...NO_FONT_PAD },
  epubTab: { flexDirection: 'row', gap: 6 },
  tabDivider: { width: 1, height: 24, alignSelf: 'center', marginHorizontal: 2 },

  searchDock: { position: 'absolute', left: 18, right: 18, flexDirection: 'row', gap: 10 },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 52,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH,
    paddingHorizontal: 14,
  },
  searchInput: { flex: 1, fontFamily: FONTS.uiMedium, fontSize: 15, padding: 0 },
  filterBtn: {
    width: 52,
    height: 52,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterDot: { position: 'absolute', top: 9, right: 9, width: 9, height: 9, borderRadius: RADIUS.md, borderWidth: 1.5 },

  empty: { alignItems: 'center', paddingHorizontal: 28, paddingTop: 56, gap: 12 },
  emptyIcon: { width: 64, height: 64, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontFamily: FONTS.uiBold, fontSize: 19 },
  emptyBody: { fontFamily: FONTS.uiRegular, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  emptyCtaWrap: { marginTop: 6 },

  skelGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
});
