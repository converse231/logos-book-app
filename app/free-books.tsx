import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, RADIUS } from '@/theme/tokens';
import { CENTER_COLUMN_FILL } from '@/theme/layout';
import { ScreenBackground } from '@/components/shared/ScreenBackground';
import { ScreenHeader } from '@/components/shared/ScreenHeader';
import { BookCover } from '@/components/shared/BookCover';
import { OfflineNotice } from '@/components/shared/OfflineNotice';
import { fetchFreeBooks, freeBooksUrl, type FreeBook } from '@/lib/reader/gutenberg';
import { FirstTimeTip } from '@/components/tour/FirstTimeTip';

// Free books: search Project Gutenberg's public-domain catalogue and read a
// book here, without leaving the app to download a file. Empty search shows
// what Gutenberg readers download most. Tapping a book downloads it and runs
// the usual "Add an EPUB" match (import-epub?classic=<id>), then opens it.
//
// Requests: one per settled search (debounced), one per page as you scroll,
// and an in-flight search is cancelled when the query changes.
const DEBOUNCE_MS = 450;

export default function FreeBooks() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [query, setQuery] = useState('');
  const [books, setBooks] = useState<FreeBook[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0);
  const searched = useRef('');

  // First page of the current query (or the most-read list), debounced.
  useEffect(() => {
    const ctrl = new AbortController();
    const q = query.trim();
    const timer = setTimeout(() => {
      setBooks(null);
      setFailed(false);
      searched.current = q;
      fetchFreeBooks(freeBooksUrl(q), ctrl.signal)
        .then((page) => {
          setBooks(page.books);
          setNext(page.next);
        })
        .catch((e) => {
          if (ctrl.signal.aborted) return;
          console.warn('[free-books] search failed', e);
          setFailed(true);
        });
    }, q ? DEBOUNCE_MS : 0);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, nonce]);

  const loadMore = useCallback(() => {
    if (!next || loadingMore || !books) return;
    setLoadingMore(true);
    const forQuery = searched.current;
    fetchFreeBooks(next)
      .then((page) => {
        if (forQuery !== searched.current) return; // the search changed meanwhile
        setBooks((prev) => {
          const have = new Set((prev ?? []).map((b) => b.id));
          return [...(prev ?? []), ...page.books.filter((b) => !have.has(b.id))];
        });
        setNext(page.next);
      })
      .catch((e) => console.warn('[free-books] next page failed', e))
      .finally(() => setLoadingMore(false));
  }, [next, loadingMore, books]);

  const opening = useRef(0); // a double tap pushed two import sheets (two downloads)
  const open = (b: FreeBook) => {
    if (Date.now() - opening.current < 1000) return;
    opening.current = Date.now();
    Haptics.selectionAsync();
    router.push(
      `/(modals)/import-epub?classic=${b.id}&title=${encodeURIComponent(b.title)}&author=${encodeURIComponent(b.author ?? '')}` as Href,
    );
  };

  const browsing = !query.trim();

  return (
    <ScreenBackground>
      <FirstTimeTip id="free-books" />
      <View style={[styles.root, { paddingTop: insets.top + 6 }]}>
        <View style={styles.column}>
          <ScreenHeader title="Free books" subtitle="Public domain, from Project Gutenberg" style={styles.header} />

          <View style={[styles.searchBar, { backgroundColor: t.bgTer, borderColor: t.border }]}>
            <Ionicons name="search" size={18} color={t.textSec} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search 75,000 free books"
              placeholderTextColor={t.textTer}
              returnKeyType="search"
              autoCorrect={false}
              accessibilityLabel="Search free books"
              style={[styles.searchInput, { color: t.text }]}
            />
            {query ? (
              <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={18} color={t.textTer} />
              </Pressable>
            ) : null}
          </View>

          {failed ? (
            <OfflineNotice
              variant="block"
              message="We couldn't reach Project Gutenberg. Check your connection and try again."
              onRetry={() => setNonce((n) => n + 1)}
            />
          ) : books === null ? (
            <View style={styles.state}>
              <ActivityIndicator color={t.accentText} />
            </View>
          ) : (
            <FlatList
              data={books}
              keyExtractor={(b) => String(b.id)}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}
              onEndReached={loadMore}
              onEndReachedThreshold={0.6}
              contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
              ListHeaderComponent={
                <Text style={[styles.kicker, { color: t.textSec }]}>
                  {browsing ? 'MOST READ ON GUTENBERG' : 'RESULTS'}
                </Text>
              }
              ListEmptyComponent={
                <Text style={[styles.empty, { color: t.textSec }]}>
                  No free books match “{query.trim()}”. Gutenberg has books old enough to be out of copyright, mostly
                  published before 1930. Try an author or a classic title.
                </Text>
              }
              ListFooterComponent={
                loadingMore ? (
                  <ActivityIndicator color={t.accentText} style={styles.more} />
                ) : books.length > 0 ? (
                  // Gutenberg's own guidance: free in the US; elsewhere, check local law.
                  <Text style={[styles.note, { color: t.textTer }]}>
                    Free to read in the US, where these books are in the public domain. Elsewhere, copyright can differ.
                  </Text>
                ) : undefined
              }
              ItemSeparatorComponent={() => <View style={[styles.sep, { backgroundColor: t.border }]} />}
              renderItem={({ item }) => (
                <Pressable
                  onPress={() => open(item)}
                  accessibilityRole="button"
                  accessibilityLabel={`Read ${item.title}${item.author ? ` by ${item.author}` : ''}, free`}
                  style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
                >
                  <BookCover url={item.coverUrl} title={item.title} width={48} />
                  <View style={styles.rowText}>
                    <Text style={[styles.rowTitle, { color: t.text }]} numberOfLines={2}>{item.title}</Text>
                    {item.author ? (
                      <Text style={[styles.rowAuthor, { color: t.textSec }]} numberOfLines={1}>{item.author}</Text>
                    ) : null}
                  </View>
                  <View style={[styles.pill, { borderColor: t.accent }]}>
                    <Text style={[styles.pillText, { color: t.accentText }]}>Read</Text>
                  </View>
                </Pressable>
              )}
            />
          )}
        </View>
      </View>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  column: { ...CENTER_COLUMN_FILL, flex: 1, paddingHorizontal: 18, gap: 14 },
  header: { marginBottom: 2 },
  searchBar: {
    flexDirection: 'row', alignItems: 'center', gap: 8, height: 50,
    borderRadius: RADIUS.md, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14,
  },
  searchInput: { flex: 1, fontFamily: FONTS.uiMedium, fontSize: 15, padding: 0 },
  state: { paddingVertical: 40, alignItems: 'center' },
  kicker: { fontFamily: FONTS.monoBold, fontSize: 11, letterSpacing: 1, marginBottom: 6 },
  empty: { fontFamily: FONTS.uiRegular, fontSize: 14, lineHeight: 20, paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 84, paddingVertical: 8 },
  rowText: { flex: 1, minWidth: 0, gap: 3 },
  rowTitle: { fontFamily: FONTS.serifBold, fontSize: 16, lineHeight: 20 },
  rowAuthor: { fontFamily: FONTS.uiRegular, fontSize: 13 },
  pill: { height: 34, paddingHorizontal: 14, borderRadius: RADIUS.full, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  pillText: { fontFamily: FONTS.uiBold, fontSize: 13 },
  sep: { height: StyleSheet.hairlineWidth },
  more: { paddingVertical: 18 },
  note: { fontFamily: FONTS.uiRegular, fontSize: 12, lineHeight: 17, textAlign: 'center', paddingTop: 18, paddingHorizontal: 12 },
});
