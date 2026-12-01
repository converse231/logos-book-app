import { useCallback, useState } from 'react';
import { Alert, Modal, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTabBarSpace } from '@/theme/layout';
import { useFabScroll } from '@/components/navigation/fabDock';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '@/components/shared/AppIcon';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, FONT_SIZE, LINE_HEIGHT, BORDER_WIDTH, BORDER_WIDTH_THICK, PALETTE, RADIUS, SPACING } from '@/theme/tokens';
import { useApi } from '@/services/ApiContext';
import { Badge, HomeData, ReadingSession, StatsData, UserBook } from '@/services/types';
import { ScreenBackground } from '@/components/shared/ScreenBackground';
import { PressBlock } from '@/components/shared/PressBlock';
import { Q } from '@/components/shared/Q';
import { Card } from '@/components/shared/Card';
import { StatTile } from '@/components/shared/StatTile';
import type { IconTint } from '@/components/shared/AppIcon';
import { Skeleton } from '@/components/shared/Skeleton';
import { ErrorState } from '@/components/shared/ErrorState';
import { XpLevelCard } from '@/components/stats/XpLevelCard';
import { StreakCalendar } from '@/components/profile/StreakCalendar';
import { coverByUserBook, coversByDate } from '@/lib/profileStats';
import { BadgeGrid, explainBadge } from '@/components/stats/BadgeGrid';
import { AlmostThereBanner } from '@/components/gamification/AlmostThereBanner';
import { RefreshingOverlay, HIDDEN_SPINNER } from '@/components/shared/RefreshingOverlay';
import { Reveal } from '@/components/shared/Reveal';
import { Kicker } from '@/components/shared/Kicker';
import { SectionHeader } from '@/components/shared/SectionHeader';
import { SheetScaffold } from '@/components/shared/SheetScaffold';
import { SessionRow } from '@/components/session/SessionRow';
import { HeaderIconButton } from '@/components/shared/ScreenHeader';
import { openSessionDetail } from '@/lib/openSessionDetail';

type Tile = { icon: keyof typeof Ionicons.glyphMap; value: string; label: string; color: string; tint: IconTint };

export default function Stats() {
  const t = useTheme();
  const api = useApi();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const tabSpace = useTabBarSpace();
  const fabScroll = useFabScroll();

  const [home, setHome] = useState<HomeData | null>(null);
  const [stats, setStats] = useState<StatsData | null>(null);
  const [books, setBooks] = useState<UserBook[] | null>(null);
  const [error, setError] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [dayDate, setDayDate] = useState<string | null>(null); // tapped calendar day

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      setError(false);
      Promise.all([api.getHomeData(), api.getStats(), api.getUserBooks()])
        .then(([h, s, b]) => {
          if (!alive) return;
          setHome(h);
          setStats(s);
          setBooks(b);
        })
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

  if (error && (!home || !stats || !books)) {
    return (
      <ScreenBackground>
        <ErrorState onRetry={() => setNonce((n) => n + 1)} />
      </ScreenBackground>
    );
  }

  if (!home || !stats || !books) {
    return (
      <ScreenBackground>
        <StatsSkeleton topInset={insets.top + 10} />
      </ScreenBackground>
    );
  }

  // Hero: pages read this calendar year — the one figure Home doesn't show.
  // Audiobook sessions carry pagesRead null, so they add nothing here.
  const year = new Date().getFullYear();
  const pagesThisYear = stats.sessions
    .filter((s) => s.localDate.startsWith(`${year}-`))
    .reduce((sum, s) => sum + (s.pagesRead ?? 0), 0);
  const tiles: Tile[] = [
    { icon: 'flame', value: `${stats.currentStreak}`, label: 'Current streak', color: t.ember, tint: 'ember' },
    { icon: 'trophy', value: `${stats.longestStreak}`, label: 'Longest streak', color: t.gold, tint: 'gold' },
    // Plain metrics get a neutral icon: ember is the streak's colour and lilac
    // the level-up's, and "each reward type owns a colour" only holds if other
    // tiles don't borrow them.
    { icon: 'time', value: `${stats.lifetimeHours}h`, label: 'Time read', color: t.textSec, tint: 'muted' },
    { icon: 'speedometer', value: stats.avgPph != null ? `${stats.avgPph}` : '—', label: 'Avg pages/hr', color: t.textSec, tint: 'muted' },
  ];
  const rows: Tile[][] = [];
  for (let i = 0; i < tiles.length; i += 2) rows.push(tiles.slice(i, i + 2));

  const unlocked = stats.badges.filter((b) => b.unlockedAt).length;
  // date → that day's book cover, for the Fable-style reading calendar.
  const coverDates = coversByDate(stats.sessions, coverByUserBook(books));
  // Tapping a calendar day opens that day's sessions.
  const bookById = new Map(books.map((b) => [b.id, b]));
  const daySessions = dayDate ? stats.sessions.filter((s) => s.localDate === dayDate) : [];

  const openDaySession = (s: ReadingSession, ub?: UserBook) => {
    setDayDate(null); // an RN Modal stays above a pushed route, so close it first
    openSessionDetail(s, ub);
  };

  const inProgress = stats.badges
    .filter((b) => !b.unlockedAt && b.progressValue > 0 && b.unlockThreshold > 0)
    .sort((a, b) => b.progressValue / b.unlockThreshold - a.progressValue / a.unlockThreshold);
  const closest = inProgress[0];

  // Brand-new account: no reading sessions yet → show a first-run nudge instead
  // of a wall of zeros + an empty heatmap.
  const noActivity = stats.sessions.length === 0;

  return (
    <ScreenBackground>
      <ScrollView {...fabScroll}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 10, paddingBottom: tabSpace }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} {...HIDDEN_SPINNER} />
        }
      >
        {/* Stats is off the tab bar (reached from More / Home / Profile), so it needs
            its own way back. The big serif title stays beside it. */}
        <View style={styles.titleRow}>
          <HeaderIconButton onPress={() => router.back()} />
          <Text style={[styles.title, { color: t.text }]} accessibilityRole="header">Stats</Text>
        </View>

        <Reveal index={0}>
          <XpLevelCard
            levelName={home.user.levelName}
            level={home.user.level}
            totalXp={home.user.totalXp}
            prevLevelXp={home.prevLevelXp}
            xpToNextLevel={home.xpToNextLevel}
          />
        </Reveal>

        {noActivity ? (
          <Reveal index={1}>
            <EmptyStats t={t} onStart={() => router.push('/(tabs)/library' as Href)} />
          </Reveal>
        ) : (
          <>
            {/* The calendar leads: it is the one thing on Stats you can explore. At
                375pt it used to sit entirely below the fold, under six static tiles. */}
            <Reveal index={1}>
              <View style={styles.calendarSection}>
                <Kicker style={styles.calendarLabel}>Reading activity · tap a day</Kicker>
                <StreakCalendar covers={coverDates} onSelectDate={setDayDate} />
              </View>
            </Reveal>

            <Reveal index={2}>
              <View style={styles.bento}>
                <Card padded style={styles.hero}>
                  <View style={styles.heroHead}>
                    <Kicker>Pages read in {year}</Kicker>
                    <AppIcon name="reader" tint="accent" size={22} color={t.accentText} />
                  </View>
                  <Text style={[styles.heroValue, { color: t.text }]} numberOfLines={1} adjustsFontSizeToFit>
                    {pagesThisYear.toLocaleString()}
                  </Text>
                  <Text style={[styles.heroSub, { color: t.textSec }]}>
                    {stats.lifetimePages.toLocaleString()} all time · {stats.booksFinished} {stats.booksFinished === 1 ? 'book' : 'books'} finished
                  </Text>
                </Card>
                {rows.map((row, ri) => (
                  <View key={ri} style={styles.statRow}>
                    {row.map((tile) => (
                      <StatTile key={tile.label} icon={tile.icon} tint={tile.tint} value={tile.value} label={tile.label} color={tile.color} />
                    ))}
                  </View>
                ))}
              </View>
            </Reveal>

            <Reveal index={3}>
              <PressBlock
                onPress={() => router.push('/session/history' as Href)}
                haptic="light"
                offset={4}
                accessibilityLabel="Session history"
                style={[styles.historyRow, { backgroundColor: t.bgSec, borderColor: t.border }]}
              >
                <Ionicons name="time-outline" size={20} color={t.accentText} />
                <View style={styles.historyText}>
                  <Text style={[styles.historyTitle, { color: t.text }]}>Session history</Text>
                  <Text style={[styles.historySub, { color: t.textSec }]}>
                    {stats.sessions.length} {stats.sessions.length === 1 ? 'session' : 'sessions'} · review &amp; re-share
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={t.textTer} />
              </PressBlock>
            </Reveal>
          </>
        )}

        {closest ? (
          <Reveal index={4}>
            <AlmostThereBanner
              label={`${closest.name} · ${closest.progressValue}/${closest.unlockThreshold}`}
              progress={closest.progressValue / closest.unlockThreshold}
              icon={closest.iconName as keyof typeof Ionicons.glyphMap}
              color={t.gold}
              barColor={PALETTE.gold}
              tint="gold"
            />
          </Reveal>
        ) : null}

        <Reveal index={5}>
          <View style={styles.section}>
            <SectionHeader
              title="Achievements"
              right={<Text style={[styles.sectionMeta, { color: t.textSec }]}>{unlocked}/{stats.badges.length} earned</Text>}
            />
            <Card padded>
              <BadgeGrid badges={stats.badges} onPress={explainBadge} />
            </Card>
          </View>
        </Reveal>
      </ScrollView>

      <RefreshingOverlay refreshing={refreshing} top={insets.top + 8} />

      <DaySessionsSheet
        date={dayDate}
        sessions={daySessions}
        bookById={bookById}
        onClose={() => setDayDate(null)}
        onOpen={openDaySession}
      />
    </ScreenBackground>
  );
}

// Bottom sheet listing the sessions logged on a tapped calendar day. Each row
// opens the full per-session detail (Strava-style, re-shareable).
function DaySessionsSheet({
  date,
  sessions,
  bookById,
  onClose,
  onOpen,
}: {
  date: string | null;
  sessions: ReadingSession[];
  bookById: Map<string, UserBook>;
  onClose: () => void;
  onOpen: (s: ReadingSession, ub?: UserBook) => void;
}) {
  if (!date) return null;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <SheetScaffold title={longDayLabel(date)} onClose={onClose} scroll>
        <Kicker style={styles.sheetSub}>
          {sessions.length} {sessions.length === 1 ? 'session' : 'sessions'}
        </Kicker>
        <View style={styles.sheetList}>
          {sessions.map((s) => {
            const ub = bookById.get(s.userBookId);
            return <SessionRow key={s.id} session={s} book={ub} onPress={() => onOpen(s, ub)} />;
          })}
        </View>
      </SheetScaffold>
    </Modal>
  );
}


// 'YYYY-MM-DD' → "Thursday, Oct 3" (local, no timezone shift).
function longDayLabel(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
}

// Module-level so cards don't remount and replay on any re-render.

// First-run state: no sessions yet. Aspirational nudge into the core loop.
function EmptyStats({ t, onStart }: { t: ReturnType<typeof useTheme>; onStart: () => void }) {
  return (
    <View style={[styles.emptyCard, { backgroundColor: t.bgSec, borderColor: t.border }]}>
      <Q expression="looking-up" size={132} sparkle />
      <Text style={[styles.emptyTitle, { color: t.text }]}>No reading sessions yet</Text>
      <Text style={[styles.emptyBody, { color: t.textSec }]}>
        Track your first session to unlock pages read, your reading streak, pace, and your reading calendar.
      </Text>
      <PressBlock
        onPress={onStart}
        accessibilityLabel="Pick a book in your library"
        containerStyle={styles.emptyCtaWrap}
        style={[styles.emptyCta, { backgroundColor: t.accent, borderColor: t.border }]}
      >
        <Ionicons name="library-outline" size={18} color={t.onAccent} />
        <Text style={[styles.emptyCtaText, { color: t.onAccent }]}>Pick a book</Text>
      </PressBlock>
    </View>
  );
}

// Layout-shaped placeholder matching the real Stats structure.
function StatsSkeleton({ topInset }: { topInset: number }) {
  return (
    <ScrollView
      contentContainerStyle={[styles.content, { paddingTop: topInset, paddingBottom: 40 }]}
      showsVerticalScrollIndicator={false}
      scrollEnabled={false}
    >
      <Skeleton width={120} height={30} />
      <Skeleton width="100%" height={150} radius={RADIUS.card} />
      <Skeleton width="100%" height={140} radius={RADIUS.card} />
      <View style={styles.statRow}>
        <Skeleton width="48%" height={92} radius={RADIUS.md} />
        <Skeleton width="48%" height={92} radius={RADIUS.md} />
      </View>
      <Skeleton width="100%" height={170} radius={RADIUS.card} />
      <Skeleton width="100%" height={190} radius={RADIUS.card} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 18, gap: SPACING[4] },
  // ponytail: 38 is the shared tab-root title size (Library, Stats, Discover, More); no token step for it.
  title: { fontFamily: FONTS.serifBold, fontSize: 38, lineHeight: 40 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING[3] },
  bento: { gap: SPACING[3] },
  statRow: { flexDirection: 'row', gap: SPACING[3] },
  hero: { gap: SPACING[1] },
  heroHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroValue: { fontFamily: FONTS.monoBold, fontSize: FONT_SIZE['4xl'], lineHeight: LINE_HEIGHT['4xl'], fontVariant: ['tabular-nums'] },
  heroSub: { fontFamily: FONTS.mono, fontSize: FONT_SIZE.sm, fontVariant: ['tabular-nums'] },
  section: { gap: SPACING[3] },
  sectionMeta: { fontFamily: FONTS.mono, fontSize: FONT_SIZE.sm, fontVariant: ['tabular-nums'], paddingBottom: 3 },
  calendarSection: { gap: SPACING[2] },
  calendarLabel: { marginLeft: SPACING[1] },

  sheetSub: { marginBottom: SPACING[3] },
  sheetList: { gap: 10, paddingBottom: SPACING[2] },
  historyRow: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING[3], padding: SPACING[4],
    borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH,
  },
  historyText: { flex: 1, gap: 2 },
  historyTitle: { fontFamily: FONTS.uiBold, fontSize: 15 },
  historySub: { fontFamily: FONTS.uiMedium, fontSize: FONT_SIZE.sm },

  emptyCard: { alignItems: 'center', gap: SPACING[3], padding: 28, borderRadius: RADIUS.card, borderWidth: BORDER_WIDTH },
  emptyTitle: { fontFamily: FONTS.serifBold, fontSize: 24, lineHeight: 26 },
  emptyBody: { fontFamily: FONTS.uiRegular, fontSize: FONT_SIZE.md, lineHeight: LINE_HEIGHT.md, textAlign: 'center' },
  emptyCtaWrap: { marginTop: SPACING[1] },
  emptyCta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING[2], paddingHorizontal: SPACING[5], height: 48, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH_THICK },
  emptyCtaText: { fontFamily: FONTS.uiBold, fontSize: 15 },
});
