import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTabBarSpace } from '@/theme/layout';
import { useFabScroll } from '@/components/navigation/fabDock';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, BORDER_WIDTH, RADIUS } from '@/theme/tokens';
import { useApi } from '@/services/ApiContext';
import { BookSearchResult, UserProfile } from '@/services/types';
import { fetchAuthorPhoto, isSearchUnavailable, toSubject } from '@/lib/bookSearch';
import { ScreenBackground } from '@/components/shared/ScreenBackground';
import { OfflineNotice } from '@/components/shared/OfflineNotice';
import { DiscoverRow } from '@/components/discover/DiscoverRow';
import { Reveal } from '@/components/shared/Reveal';
import { SectionHeader } from '@/components/shared/SectionHeader';
import { CLASSICS, classicCover } from '@/lib/reader/classics';

// The classics shelf as catalog-shaped rows, so DiscoverRow draws it as-is.
const CLASSIC_ROW: BookSearchResult[] = CLASSICS.map((c) => ({
  googleBooksId: `gutenberg:${c.id}`,
  title: c.title,
  authors: [c.author],
  coverUrl: classicCover(c.id),
  pageCount: null,
  durationMinutes: null,
  publishedYear: null,
  genres: [],
  description: null,
}));

// NYT lists surfaced as carousels (encoded name → display title).
const NYT_LISTS: { name: string; title: string }[] = [
  { name: 'hardcover-fiction', title: 'Fiction' },
  { name: 'hardcover-nonfiction', title: 'Nonfiction' },
];

const TOP_CATEGORIES = ['Fiction', 'Mystery', 'Thriller']; // populated with covers
const MORE_CATEGORIES = ['Science Fiction', 'Fantasy', 'Romance', 'Nonfiction', 'Biography', 'History', 'Horror', 'Poetry', 'Self-Help'];
const TOP_AUTHORS = ['Brandon Sanderson', 'Colleen Hoover', 'Stephen King', 'Sally Rooney', 'Haruki Murakami', 'Andy Weir', 'Emily Henry', 'Kazuo Ishiguro'];

// Discover hub — recommendation rows (For You, Trending), NYT lists,
// the top 3 categories as cover carousels (+ a "More categories" toggle for the
// rest), and top authors with Open Library headshots. Catalog data loads ONCE on
// mount (it doesn't change per focus) to keep network calls down.
export default function Discover() {
  const t = useTheme();
  const router = useRouter();
  const api = useApi();
  const insets = useSafeAreaInsets();
  const tabSpace = useTabBarSpace();
  const fabScroll = useFabScroll();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [forYou, setForYou] = useState<BookSearchResult[] | null>(null);
  const [trending, setTrending] = useState<BookSearchResult[] | null>(null);
  const [cats, setCats] = useState<Record<string, BookSearchResult[] | null>>(
    Object.fromEntries(TOP_CATEGORIES.map((c) => [c, null]))
  );
  const [authorPhotos, setAuthorPhotos] = useState<Record<string, string | null>>({});
  const [bestsellers, setBestsellers] = useState<Record<string, BookSearchResult[] | null>>(
    Object.fromEntries(NYT_LISTS.map((l) => [l.name, null]))
  );
  const [moreOpen, setMoreOpen] = useState(false);
  const [offline, setOffline] = useState(false);
  const [nonce, setNonce] = useState(0);

  // Discover is the app's heaviest mount — sixteen requests across profile, two
  // recommendation rows, two NYT lists, three category shelves and eight author
  // portraits. Fired all at once it lands squarely on top of the tab transition,
  // which is why this tab (and Library) were the ones that stuttered.
  //
  // Split by what the reader can actually see. The three above-the-fold rows go
  // immediately; everything below the fold waits for the transition to finish.
  // requestIdleCallback is exactly this: "run once the JS thread is free" (InteractionManager, removed in RN 0.88, was the old spelling).
  useEffect(() => {
    let alive = true;

    // Above the fold — needed for the first screenful.
    api.getProfile().then((p) => {
      if (!alive) return;
      setProfile(p);
      const genre = p.genrePrefs?.[0] ?? 'fiction';
      api.searchBooks(`subject:${toSubject(genre)}`)
        .then((r) => alive && setForYou(r))
        .catch((e) => {
          if (!alive) return;
          setForYou([]);
          // One notice at the top beats eight silently-empty carousels.
          if (isSearchUnavailable(e)) setOffline(true);
        });
    }).catch(() => {});
    api.getRecommendedBooks().then((r) => alive && setTrending(r)).catch(() => alive && setTrending([]));

    // Below the fold — deferred until the tab has settled.
    const handle = requestIdleCallback(() => {
      if (!alive) return;
      NYT_LISTS.forEach((l) => {
        api.getBestsellers(l.name)
          .then((r) => alive && setBestsellers((prev) => ({ ...prev, [l.name]: r })))
          .catch(() => alive && setBestsellers((prev) => ({ ...prev, [l.name]: [] })));
      });
      TOP_CATEGORIES.forEach((c) => {
        api.searchBooks(`subject:${toSubject(c)}`).then((r) => alive && setCats((prev) => ({ ...prev, [c]: r }))).catch(() => alive && setCats((prev) => ({ ...prev, [c]: [] })));
      });
      Promise.all(TOP_AUTHORS.map(async (a) => [a, await fetchAuthorPhoto(a)] as const))
        .then((pairs) => alive && setAuthorPhotos(Object.fromEntries(pairs)))
        .catch(() => {});
    });

    return () => {
      alive = false;
      cancelIdleCallback(handle);
    };
  }, [api, nonce]);

  const topGenre = profile?.genrePrefs?.[0];
  // "For you" already shows this subject — don't repeat it as a category shelf.
  const forYouSubject = toSubject(topGenre ?? 'fiction').toLowerCase();
  const notForYou = (c: string) => toSubject(c).toLowerCase() !== forYouSubject;
  const openBook = (b: BookSearchResult) => {
    Haptics.selectionAsync();
    // The reader already picked this book — show them the book, not a search
    // for it. Passed whole rather than by id: the search result is already
    // complete, so refetching would only add a spinner.
    router.push({ pathname: '/book', params: { data: JSON.stringify(b), from: 'discover' } } as unknown as Href);
  };
  const openAuthor = (name: string) => {
    Haptics.selectionAsync();
    router.push(`/author?name=${encodeURIComponent(name)}` as Href);
  };

  const browse = (title: string, q: string) => {
    Haptics.selectionAsync();
    router.push(`/(tabs)/discover/browse?title=${encodeURIComponent(title)}&q=${encodeURIComponent(q)}` as Href);
  };

  return (
    <ScreenBackground>
      <ScrollView {...fabScroll}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 10, paddingBottom: tabSpace }]}
        showsVerticalScrollIndicator={false}
      >
        <Reveal index={0} style={styles.titleRow}>
          <Text accessibilityRole="header" style={[styles.title, { color: t.text }]}>Discover</Text>
          <Pressable
            onPress={() => { Haptics.selectionAsync(); router.push('/(modals)/add-book' as Href); }}
            accessibilityRole="button"
            accessibilityLabel="Search for a book"
            style={({ pressed }) => [styles.searchBtn, { backgroundColor: t.bgSec, borderColor: t.border }, pressed && { opacity: 0.7 }]}
          >
            <Ionicons name="search" size={20} color={t.text} />
          </Pressable>
        </Reveal>

        {offline ? (
          <View style={styles.padded}>
            <OfflineNotice onRetry={() => { setOffline(false); setNonce((n) => n + 1); }} />
          </View>
        ) : null}

        {/* For You */}
        <Reveal index={1}>
          <DiscoverRow
            title="For you"
            subtitle={topGenre ? `Because you like ${topGenre}` : 'Picks to get you started'}
            books={forYou ?? []}
            loading={forYou === null}
            onTapBook={openBook}
            onSeeAll={() => browse(topGenre ? `For you · ${topGenre}` : 'For you', `subject:${toSubject(topGenre ?? 'fiction')}`)}
          />
        </Reveal>

        {/* Trending */}
        <Reveal index={2}>
          <DiscoverRow
            title="Trending now"
            subtitle="What readers are picking up"
            books={trending ?? []}
            loading={trending === null}
            onTapBook={openBook}
            onSeeAll={() => browse('Trending', 'subject:fiction bestseller')}
          />
        </Reveal>

        {/* Free classics: public-domain EPUBs from Project Gutenberg, read in the
            app. Tapping one downloads it and finds the book (import-epub). */}
        <Reveal index={3}>
          <DiscoverRow
            title="Free classics"
            subtitle="Read them here, free. See all to search 75,000 more"
            books={CLASSIC_ROW}
            // The whole public-domain catalogue: search + most read (app/free-books).
            onSeeAll={() => router.push('/free-books' as Href)}
            onTapBook={(b) => router.push(`/(modals)/import-epub?classic=${b.googleBooksId.replace('gutenberg:', '')}` as Href)}
          />
        </Reveal>

        {/* Mood Reader is parked (every open spends Anthropic credit). The AI recs
            live at app/ai/ — bring them back here as a row or banner routed to /ai. */}

        {/* NYT Bestsellers — cached weekly server-side. One section header with the
            ToS-required attribution once, then the lists as its child rows. It was
            two 26pt "NYT Bestsellers · …" titles (wrapping) each repeating the
            attribution. Hidden when both lists came back empty. */}
        {NYT_LISTS.every((l) => bestsellers[l.name] !== null && bestsellers[l.name]!.length === 0) ? null : (
          <View style={styles.padded}>
            <SectionHeader title="NYT Bestsellers" />
            <Text style={[styles.attribution, { color: t.textTer }]}>Data provided by The New York Times</Text>
          </View>
        )}
        {NYT_LISTS.map((l) => (
          <DiscoverRow
            key={l.name}
            title={l.title}
            size="sm"
            books={bestsellers[l.name] ?? []}
            loading={bestsellers[l.name] === null}
            onTapBook={openBook}
          />
        ))}

        {/* Browse by category — top 3 as carousels, rest behind a toggle */}
        <View style={styles.padded}>
          <SectionHeader title="Browse by category" />
        </View>
        {TOP_CATEGORIES.filter(notForYou).map((c) => (
          <DiscoverRow
            key={c}
            size="sm"
            title={c}
            books={cats[c] ?? []}
            loading={cats[c] === null}
            onTapBook={openBook}
            onSeeAll={() => browse(c, `subject:${toSubject(c)}`)}
          />
        ))}

        <View style={styles.section}>
          <Pressable
            onPress={() => { Haptics.selectionAsync(); setMoreOpen((v) => !v); }}
            accessibilityRole="button"
            accessibilityLabel={moreOpen ? 'Hide more categories' : 'Browse more categories'}
            accessibilityState={{ expanded: moreOpen }}
            style={({ pressed }) => [styles.moreBtn, { borderColor: t.border, backgroundColor: t.bgSec }, pressed && { opacity: 0.7 }]}
          >
            <Ionicons name={moreOpen ? 'chevron-up' : 'apps-outline'} size={18} color={t.text} />
            <Text style={[styles.moreBtnText, { color: t.text }]}>{moreOpen ? 'Show fewer' : 'Browse more categories'}</Text>
          </Pressable>
          {moreOpen ? (
            <View style={styles.chips}>
              {MORE_CATEGORIES.filter(notForYou).map((c) => (
                <Pressable key={c} onPress={() => browse(c, `subject:${toSubject(c)}`)} accessibilityRole="button" accessibilityLabel={`Browse ${c}`} style={({ pressed }) => [styles.chip, { backgroundColor: t.bgSec, borderColor: t.border }, pressed && { opacity: 0.7 }]}>
                  <Text style={[styles.chipText, { color: t.text }]}>{c}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>

        {/* Top authors */}
        <View style={styles.section}>
          <SectionHeader title="Top authors" />
          <View style={styles.authorWrap}>
            {TOP_AUTHORS.map((a) => (
              <AuthorCard key={a} name={a} photo={authorPhotos[a]} onPress={() => openAuthor(a)} />
            ))}
          </View>
        </View>
      </ScrollView>
    </ScreenBackground>
  );
}

// Author tile with an Open Library headshot; falls back to the initial when there's
// no photo (404 from `?default=false`) or the image fails to load.
function AuthorCard({ name, photo, onPress }: { name: string; photo: string | null | undefined; onPress: () => void }) {
  const t = useTheme();
  const [failed, setFailed] = useState(false);
  const showPhoto = !!photo && !failed;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`About ${name} and their books`}
      style={({ pressed }) => [styles.authorCard, { backgroundColor: t.bgSec, borderColor: t.border }, pressed && { opacity: 0.7 }]}
    >
      <View style={[styles.authorGlyph, { backgroundColor: t.bgTer, borderColor: t.border }]}>
        {showPhoto ? (
          <Image source={{ uri: photo! }} style={styles.authorPhoto} contentFit="cover" onError={() => setFailed(true)} />
        ) : (
          <Text style={[styles.authorInitial, { color: t.text }]}>{name.charAt(0)}</Text>
        )}
      </View>
      <Text style={[styles.authorName, { color: t.text }]} numberOfLines={2}>{name}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { gap: 22 },
  padded: { paddingHorizontal: 18 },
  attribution: { fontFamily: FONTS.uiRegular, fontSize: 12, marginTop: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18 },
  title: { fontFamily: FONTS.serifBold, fontSize: 38, lineHeight: 40 },
  searchBtn: { width: 44, height: 44, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center' },

  section: { gap: 12, paddingHorizontal: 18 },
  moreBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH },
  moreBtnText: { fontFamily: FONTS.uiSemiBold, fontSize: 15 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, height: 42, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontFamily: FONTS.uiSemiBold, fontSize: 14 },

  authorWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  authorCard: { flexBasis: '48%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH },
  authorGlyph: { width: 44, height: 44, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  authorPhoto: { width: '100%', height: '100%' },
  authorInitial: { fontFamily: FONTS.displayBold, fontSize: 20 },
  authorName: { flex: 1, fontFamily: FONTS.uiSemiBold, fontSize: 13, lineHeight: 16 },
});
