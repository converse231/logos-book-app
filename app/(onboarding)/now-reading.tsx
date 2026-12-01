import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, BORDER_WIDTH, BORDER_WIDTH_THICK, RADIUS } from '@/theme/tokens';
import { useApi } from '@/services/ApiContext';
import type { BookSearchResult } from '@/services/types';
import { TOTAL_STEPS, useOnboardingStore } from '@/stores/onboardingStore';
import { OnboardingScaffold } from '@/components/onboarding/OnboardingScaffold';
import { PrimaryButton } from '@/components/shared/PrimaryButton';
import { KeyboardLift } from '@/components/shared/KeyboardLift';
import { BookCover } from '@/components/shared/BookCover';

const MAX_RESULTS = 8;

// "What are you reading now?" — the activation step (2026-12-01).
//
// Onboarding used to end on an EMPTY Home ("No active book. Add one from your
// library"), so the thing that makes Quire useful — a book with START READING
// under it — only existed after the reader had already finished signing up.
// Picking it here means the first Home is ready to read.
//
// Search needs no account (lib/bookSearch is client-side Google Books / Open
// Library), so this only BUFFERS the pick in the store. The add happens in the
// account step, after complete_onboarding, through the same addBook +
// updateBookStatus('reading') calls the book page makes — no new backend.
// Skippable: a skip lands on the same empty Home as before, never a dead end.
export default function NowReading() {
  const t = useTheme();
  const router = useRouter();
  const api = useApi();
  const { firstBook, setFirstBook } = useOnboardingStore();

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<BookSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<BookSearchResult | null>(firstBook ?? null);
  const seq = useRef(0);

  // Debounced search; a sequence number drops answers to stale queries.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setSearching(false);
      setFailed(false);
      return;
    }
    const id = ++seq.current;
    setSearching(true);
    const timer = setTimeout(() => {
      api
        .searchBooks(q)
        .then((r) => {
          if (id !== seq.current) return;
          setResults(r.slice(0, MAX_RESULTS));
          setFailed(false);
        })
        .catch((e) => {
          if (id !== seq.current) return;
          console.warn('[onboarding] book search failed', e);
          setResults([]);
          setFailed(true);
        })
        .finally(() => {
          if (id === seq.current) setSearching(false);
        });
    }, 350);
    return () => clearTimeout(timer);
  }, [query, api]);

  const pick = (b: BookSearchResult) => {
    Haptics.selectionAsync();
    setPicked((cur) => (cur && sameBook(cur, b) ? null : b));
  };

  const next = (book: BookSearchResult | null) => {
    setFirstBook(book); // also marks the step answered, for resume
    router.push('/(onboarding)/reader' as Href);
  };

  return (
    <KeyboardLift style={styles.flex}>
      <OnboardingScaffold
        step={4}
        totalSteps={TOTAL_STEPS}
        title="What are you reading now?"
        subtitle="Pick it and it'll be on your shelf, ready to track the moment you're in."
        scroll
        footer={
          <View style={styles.footer}>
            <PrimaryButton
              label={picked ? 'Continue' : 'Pick a book to continue'}
              onPress={() => next(picked)}
              disabled={!picked}
            />
            <Pressable
              onPress={() => next(null)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Skip for now. You can add a book later from your library."
              style={styles.skip}
            >
              <Text style={[styles.skipText, { color: t.textSec }]}>Skip for now</Text>
            </Pressable>
          </View>
        }
      >
        <View style={styles.body}>
          {picked ? (
            <View style={[styles.pickedCard, { backgroundColor: t.bgSec, borderColor: t.accent }]}>
              <BookCover url={picked.coverUrl} title={picked.title} width={52} />
              <View style={styles.info}>
                <Text style={[styles.pickedKicker, { color: t.accentText }]}>YOU'RE READING</Text>
                <Text style={[styles.title, { color: t.text }]} numberOfLines={2}>
                  {picked.title}
                </Text>
                <Text style={[styles.author, { color: t.textSec }]} numberOfLines={1}>
                  {picked.authors.join(', ')}
                </Text>
              </View>
              <Pressable
                onPress={() => setPicked(null)}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Choose a different book"
              >
                <Ionicons name="close-circle" size={22} color={t.textTer} />
              </Pressable>
            </View>
          ) : null}

          <View style={[styles.search, { backgroundColor: t.bgSec, borderColor: t.border }]}>
            <Ionicons name="search" size={18} color={t.textTer} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Title or author"
              placeholderTextColor={t.textTer}
              autoCorrect={false}
              returnKeyType="search"
              accessibilityLabel="Search for the book you're reading"
              style={[styles.input, { color: t.text }]}
            />
            {searching ? <ActivityIndicator size="small" color={t.textTer} /> : null}
          </View>

          {failed ? (
            <Text style={[styles.note, { color: t.textSec }]} accessibilityLiveRegion="polite">
              Search isn't reachable right now. You can skip this and add your book later.
            </Text>
          ) : query.trim().length >= 2 && !searching && results.length === 0 ? (
            <Text style={[styles.note, { color: t.textSec }]} accessibilityLiveRegion="polite">
              No matches. Try the title alone, or skip and add it later.
            </Text>
          ) : null}

          <View style={styles.results}>
            {results.map((b) => {
              const selected = !!picked && sameBook(picked, b);
              return (
                <Pressable
                  key={b.googleBooksId}
                  onPress={() => pick(b)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${b.title} by ${b.authors.join(', ')}`}
                  style={({ pressed }) => [
                    styles.row,
                    { borderColor: selected ? t.accent : 'transparent', backgroundColor: selected ? t.accentMuted : 'transparent' },
                    pressed && { opacity: 0.7 },
                  ]}
                >
                  <BookCover url={b.coverUrl} title={b.title} width={40} />
                  <View style={styles.info}>
                    <Text style={[styles.rowTitle, { color: t.text }]} numberOfLines={1}>
                      {b.title}
                    </Text>
                    <Text style={[styles.author, { color: t.textSec }]} numberOfLines={1}>
                      {b.authors.join(', ')}
                      {b.publishedYear ? ` · ${b.publishedYear}` : ''}
                    </Text>
                  </View>
                  {selected ? <Ionicons name="checkmark-circle" size={22} color={t.accentText} /> : null}
                </Pressable>
              );
            })}
          </View>
        </View>
      </OnboardingScaffold>
    </KeyboardLift>
  );
}

const sameBook = (a: BookSearchResult, b: BookSearchResult) => a.googleBooksId === b.googleBooksId;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { paddingHorizontal: 24, paddingTop: 12, gap: 14 },
  footer: { gap: 12 },
  skip: { alignItems: 'center', minHeight: 32, justifyContent: 'center' },
  skipText: { fontFamily: FONTS.uiSemiBold, fontSize: 14 },
  pickedCard: {
    flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14,
    borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH_THICK,
  },
  pickedKicker: { fontFamily: FONTS.uiBold, fontSize: 11, letterSpacing: 1.2 },
  info: { flex: 1, gap: 2 },
  title: { fontFamily: FONTS.uiSemiBold, fontSize: 16, lineHeight: 21 },
  rowTitle: { fontFamily: FONTS.uiSemiBold, fontSize: 15 },
  author: { fontFamily: FONTS.uiRegular, fontSize: 13 },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 14,
    borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH,
  },
  input: { flex: 1, fontFamily: FONTS.uiMedium, fontSize: 16, paddingVertical: 0 },
  note: { fontFamily: FONTS.uiRegular, fontSize: 14, lineHeight: 20 },
  results: { gap: 4 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingHorizontal: 8,
    borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH,
  },
});
