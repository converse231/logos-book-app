import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View, useWindowDimensions, BackHandler } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, BORDER_WIDTH, BORDER_WIDTH_THICK, RADIUS } from '@/theme/tokens';
import { useApi } from '@/services/ApiContext';
import { UserBook } from '@/services/types';
import { ScreenBackground } from '@/components/shared/ScreenBackground';
import { ReadingCarousel } from '@/components/session/ReadingCarousel';
import { NumberField } from '@/components/session/NumberField';
import { FinishToggle } from '@/components/session/FinishToggle';
import { finishBook, nearTheEnd } from '@/components/library/bookProgress';
import { ErrorState } from '@/components/shared/ErrorState';
import { PrimaryButton } from '@/components/shared/PrimaryButton';
import { PressChip } from '@/components/shared/PressChip';
import { HeaderIconButton } from '@/components/shared/ScreenHeader';
import { KeyboardLift } from '@/components/shared/KeyboardLift';
import { AppIcon } from '@/components/shared/AppIcon';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { localDateString, uuidv4 } from '@/stores/sessionStore';
import { sendOrQueue } from '@/lib/sessionQueue';
import { track } from '@/lib/analytics';

const MINUTE_PRESETS = [15, 30, 45, 60, 90];

// "I read today" — log reading you didn't time. Two steps: pick the book on the
// same coverflow as the session start, then (optionally) say where you got to and
// about how long it took. It goes through complete_session like any session
// (source 'backdated'), so the server still does all the streak/XP/firefly math;
// the client only sends a start time `minutes` ago and a page range.
//
// Both questions are optional the FIRST time today: a bare check-in still keeps
// the streak. Once today is logged, a bare check-in adds nothing but an empty row
// (that was the old phantom-0-page bug), so "Log another read" needs pages or time.
export default function ReadToday() {
  const t = useTheme();
  const router = useRouter();
  const api = useApi();
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  // Everything on the pick step but the covers is ~400pt (top bar, heading, book
  // title, Next, gaps). The covers take what is left, 152-210pt wide, so a tall
  // phone fills with book instead of empty paper.
  const coverW = Math.round(Math.max(152, Math.min(210, (winH - insets.top - insets.bottom - 400) * 0.66)));

  const [books, setBooks] = useState<UserBook[] | null>(null);
  const [alreadyRead, setAlreadyRead] = useState<boolean | null>(null);
  const [index, setIndex] = useState(0);
  const [step, setStep] = useState<'pick' | 'details'>('pick');
  const [endPage, setEndPage] = useState('');
  const [minutes, setMinutes] = useState('');
  const [markFinished, setMarkFinished] = useState(false);
  const [logging, setLogging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The shelf could not be loaded (offline). Not "No books yet": that told a
  // reader with a full shelf to add a book.
  const [loadFailed, setLoadFailed] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoadFailed(false);
    api.getHomeData()
      .then((h) => alive && setAlreadyRead(h.streak.lastReadLocalDate === localDateString()))
      .catch(() => alive && setAlreadyRead(false));
    // Prefer current reads; fall back to the whole shelf so any book is loggable.
    api.getUserBooks('reading')
      .then((reading) => (reading.length > 0 ? reading : api.getUserBooks()))
      .then((list) => alive && setBooks(list))
      .catch((e) => {
        console.warn('[read-today] shelf not loaded', e);
        if (alive) setLoadFailed(true);
      });
    return () => { alive = false; };
  }, [api, reload]);

  const close = () => router.back();

  // Android back on "How did it go?" returns to the book picker, like the header
  // arrow, instead of closing the sheet and losing what was typed.
  useEffect(() => {
    if (step !== 'details') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setStep('pick');
      return true;
    });
    return () => sub.remove();
  }, [step]);
  const selected = books && index < books.length ? books[index] : null;

  const isAudio = selected?.format === 'audiobook';
  const start = selected?.currentPage ?? 0;
  const maxPage = selected ? selected.pageCountOverride ?? selected.book.pageCount : null;
  const typedEnd = parseInt(endPage, 10);
  // Never past the book's length, so a fat-fingered number can't over-count.
  const end = Number.isFinite(typedEnd) ? (maxPage && maxPage > 0 ? Math.min(typedEnd, maxPage) : typedEnd) : null;
  const behind = !isAudio && end != null && end <= start;
  const pages = !isAudio && end != null && end > start ? end - start : 0;
  const mins = Math.min(1440, parseInt(minutes, 10) || 0);
  const hasData = pages > 0 || mins > 0;
  const canLog = !behind && (hasData || alreadyRead === false);
  const showFinish = !isAudio && pages > 0 && end != null && nearTheEnd(end, maxPage);

  const pickBook = () => {
    setEndPage('');
    setMinutes('');
    setMarkFinished(false);
    setError(null);
    setStep('details');
  };

  const logReading = async () => {
    if (!selected || logging || !canLog) return;
    setLogging(true);
    setError(null);
    const now = Date.now();
    try {
      // Routed through the offline queue: no connection → saved and synced later
      // (keeping the streak), same as a timed session.
      const result = await sendOrQueue(api, {
        clientUuid: uuidv4(),
        userBookId: selected.id,
        bookId: selected.book.id,
        format: selected.format,
        startedAt: new Date(now - mins * 60_000).toISOString(),
        endedAt: new Date(now).toISOString(),
        startPage: pages > 0 ? start : null,
        endPage: pages > 0 ? end : null,
        minutesListened: isAudio ? mins : null, // audiobook CHECK needs non-null
        endPositionMin: null,
        localDate: localDateString(),
        source: 'backdated',
        enqueuedAt: now,
        attempts: 0,
      });
      track('read_today', { books: 1, pages, minutes: mins, again: !!alreadyRead });
      if (result) {
        // Recorded — Home refreshes on focus and claims any level-up / badge.
        // Finishing is a separate, best-effort write after the session counts.
        if (showFinish && markFinished) await finishBook(api, selected.id, end, maxPage);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        close();
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        close();
        Alert.alert(
          'Saved offline',
          "You're offline, so we saved this read. It'll sync and update your streak automatically once you're back online.",
        );
      }
    } catch (e: any) {
      setLogging(false);
      setError(e?.message ?? 'Could not log your reading. Please try again.');
    }
  };

  const tagLabel = alreadyRead ? 'LOG ANOTHER READ' : 'I READ TODAY';

  return (
    <ScreenBackground>
      <KeyboardLift style={[styles.root, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 20 }]}>
        <View style={styles.topBar}>
          {step === 'details' ? (
            <HeaderIconButton accessibilityLabel="Pick a different book" onPress={() => setStep('pick')} />
          ) : (
            <View style={styles.tag}>
              <AppIcon name="flame" tint="ember" size={13} />
              <Text style={[styles.tagText, { color: t.accentText }]}>{tagLabel}</Text>
            </View>
          )}
          <HeaderIconButton icon="close" accessibilityLabel="Close" onPress={close} />
        </View>

        {loadFailed ? (
          <ErrorState onRetry={() => setReload((n) => n + 1)} message="We couldn't load your books. Check your connection and try again." />
        ) : books === null || alreadyRead === null ? (
          <View style={styles.center}><LoadingIndicator /></View>
        ) : books.length === 0 ? (
          <View style={styles.center}>
            <Text style={[styles.title, { color: t.text }]}>No books yet</Text>
            <Text style={[styles.subtitle, { color: t.textSec }]}>Add a book first, then you can log your reading.</Text>
            <View style={styles.emptyBtnWrap}>
              <PrimaryButton label="Add a book" icon="add" onPress={() => router.replace('/(modals)/add-book' as Href)} />
            </View>
          </View>
        ) : step === 'pick' ? (
          <>
            {/* Heading, covers and title are ONE block centred in the space above
                Next. With the carousel alone stretched to fill that space, a tall
                phone split the leftover height into two big empty bands. */}
            <View style={styles.pickBody}>
            <View style={styles.heading}>
              <Text style={[styles.title, { color: t.text }]}>What did you read?</Text>
              <Text style={[styles.subtitle, { color: t.textSec }]}>
                {alreadyRead
                  ? 'Your streak is safe today. Log another read so it counts toward your stats.'
                  : 'Pick the book you read to keep your streak going.'}
              </Text>
            </View>

            <View style={styles.carouselArea}>
              <ReadingCarousel
                books={books}
                initialIndex={index}
                coverWidth={coverW}
                onSelect={setIndex}
                onAddPress={() => router.replace('/(modals)/add-book?status=reading' as Href)}
              />
              <View style={styles.selectedLabel}>
                {selected ? (
                  <>
                    <Text style={[styles.selTitle, { color: t.text }]} numberOfLines={2}>{selected.book.title}</Text>
                    <Text style={[styles.selAuthor, { color: t.textSec }]} numberOfLines={1}>{selected.book.authors.join(', ')}</Text>
                  </>
                ) : (
                  <Text style={[styles.selAuthor, { color: t.textTer }]}>Swipe back to a book to log it</Text>
                )}
              </View>
            </View>
            </View>

            <PrimaryButton label="Next" icon="arrow-forward" onPress={pickBook} disabled={!selected} />
          </>
        ) : selected ? (
          <>
            <ScrollView
              style={styles.flex}
              contentContainerStyle={styles.details}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={[styles.title, styles.left, { color: t.text }]}>How did it go?</Text>
              <Text style={[styles.subtitle, styles.left, { color: t.textSec }]}>
                {alreadyRead
                  ? 'Add pages or time so this read shows up in your stats.'
                  : 'Both are optional. Add them and this read counts toward your stats too.'}
              </Text>

              <View style={styles.bookRow}>
                {selected.book.coverUrl ? (
                  <Image source={{ uri: selected.book.coverUrl }} style={styles.cover} contentFit="cover" transition={120} />
                ) : (
                  <View style={[styles.cover, { backgroundColor: t.bgTer, borderColor: t.border, borderWidth: BORDER_WIDTH }]} />
                )}
                <View style={styles.bookMeta}>
                  <Text style={[styles.bookTitle, { color: t.text }]} numberOfLines={2}>{selected.book.title}</Text>
                  <Text style={[styles.bookSub, { color: t.textSec }]}>
                    {isAudio ? 'Audiobook' : `You were on page ${start}${maxPage ? ` of ${maxPage}` : ''}`}
                  </Text>
                </View>
              </View>

              {!isAudio ? (
                <View style={styles.group}>
                  <NumberField
                    label="Page you're on now"
                    value={endPage}
                    onChange={setEndPage}
                    hint={maxPage ? `of ${maxPage}` : undefined}
                    placeholder={String(start)}
                    accessibilityLabel="Page you're on now"
                  />
                  {behind ? (
                    <Text style={[styles.note, { color: t.danger }]}>
                      That's not past page {start}, where you were last time.
                    </Text>
                  ) : pages > 0 ? (
                    <Text style={[styles.note, { color: t.textSec }]}>
                      {pages} {pages === 1 ? 'page' : 'pages'} read
                    </Text>
                  ) : null}
                  {showFinish && maxPage && end != null ? (
                    <FinishToggle
                      checked={markFinished}
                      onToggle={() => setMarkFinished((v) => !v)}
                      endPage={end}
                      maxPage={maxPage}
                    />
                  ) : null}
                </View>
              ) : null}

              <View style={styles.group}>
                <NumberField
                  label={isAudio ? 'Minutes listened' : 'About how long?'}
                  value={minutes}
                  onChange={setMinutes}
                  hint="minutes"
                  placeholder="0"
                  accessibilityLabel={isAudio ? 'Minutes listened' : 'Minutes read'}
                />
                <View style={styles.chips}>
                  {MINUTE_PRESETS.map((m) => {
                    const on = mins === m;
                    return (
                      <PressChip
                        key={m}
                        selected={on}
                        onPress={() => setMinutes(on ? '' : String(m))}
                        accessibilityLabel={`${m} minutes`}
                        style={[
                          styles.chip,
                          { borderColor: on ? t.accent : t.border, backgroundColor: on ? t.accentMuted : 'transparent' },
                        ]}
                      >
                        <Text style={[styles.chipText, { color: on ? t.accentText : t.textSec }]}>{m}m</Text>
                      </PressChip>
                    );
                  })}
                </View>
              </View>
            </ScrollView>

            <View style={styles.footer}>
              {error ? (
                <View style={[styles.errorBanner, { backgroundColor: t.bgSec, borderColor: t.danger }]}>
                  <Ionicons name="alert-circle" size={18} color={t.danger} />
                  <Text style={[styles.errorText, { color: t.danger }]}>{error}</Text>
                </View>
              ) : null}
              <PrimaryButton
                // Same button, honest label: with nothing filled in it's a streak
                // check-in, not a "read" with numbers behind it.
                label={hasData ? 'Log this read' : 'Just keep my streak'}
                icon="flame"
                onPress={logReading}
                loading={logging}
                disabled={!canLog}
              />
            </View>
          </>
        ) : null}
      </KeyboardLift>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 20 },
  flex: { flex: 1 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tagText: { fontFamily: FONTS.monoBold, fontSize: 11, letterSpacing: 1.5 },

  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 16 },
  pickBody: { flex: 1, justifyContent: 'center', gap: 28, paddingBottom: 12 },
  heading: { alignItems: 'center', gap: 6 },
  title: { fontFamily: FONTS.displayBold, fontSize: 28, lineHeight: 32, textAlign: 'center', letterSpacing: -0.5 },
  subtitle: { fontFamily: FONTS.uiRegular, fontSize: 15, lineHeight: 21, textAlign: 'center', maxWidth: 300 },
  left: { textAlign: 'left', maxWidth: undefined },

  // Bleeds through the screen's 20pt side padding: the carousel centres itself on
  // the WINDOW width, so inside the padding every cover sat 20pt right of centre.
  carouselArea: { gap: 12, marginHorizontal: -20 },
  selectedLabel: { alignItems: 'center', gap: 3, minHeight: 48, paddingHorizontal: 16 },
  selTitle: { fontFamily: FONTS.displayBold, fontSize: 19, lineHeight: 23, textAlign: 'center' },
  selAuthor: { fontFamily: FONTS.mono, fontSize: 13, textAlign: 'center' },

  details: { gap: 18, paddingTop: 16, paddingBottom: 24 },
  bookRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cover: { width: 46, height: 68, borderRadius: RADIUS.sm },
  bookMeta: { flex: 1, minWidth: 0 },
  bookTitle: { fontFamily: FONTS.serifBold, fontSize: 18, lineHeight: 23 },
  bookSub: { fontFamily: FONTS.mono, fontSize: 12, marginTop: 3 },
  group: { gap: 10 },
  note: { fontFamily: FONTS.mono, fontSize: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, minHeight: 44, minWidth: 52, borderRadius: RADIUS.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontFamily: FONTS.monoMedium, fontSize: 13, fontVariant: ['tabular-nums'] },

  footer: { gap: 12, paddingTop: 8 },
  errorBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH_THICK },
  errorText: { flex: 1, fontFamily: FONTS.uiMedium, fontSize: 13, lineHeight: 18 },
  emptyBtnWrap: { marginTop: 8 },
});
