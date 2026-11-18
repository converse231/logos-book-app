import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, BORDER_WIDTH, RADIUS, PALETTE } from '@/theme/tokens';
import { ScreenBackground } from '@/components/shared/ScreenBackground';
import { ScreenHeader } from '@/components/shared/ScreenHeader';
import { ReturnTo } from '@/components/navigation/ReturnTo';
import { BadgeMedallion } from '@/components/badges/BadgeMedallion';
import { setPendingBadges } from '@/lib/badgeCelebration';
import { FLAME_TIERS } from '@/lib/streakCelebration';
import type { Badge } from '@/services/types';

// Preview every celebration with sample data. DEV BUILDS ONLY.
//
// Most of these can only be reached for real by earning them: a 365-day streak,
// a level boundary, a badge that does not exist in the database yet (the 20
// specials). Celebrations also fire once and are then claimed. This screen pushes
// the real modals with made-up data, so the art and motion can be reviewed in a
// couple of minutes. Nothing here writes to the server — except the Restore button
// inside the broken-streak overlay, which will just be refused (there is no
// break to restore).

const b = (
  slug: string,
  name: string,
  description: string,
  kind: Badge['kind'],
  iconName: string,
  unlockThreshold: number,
  xpReward: number
): Badge => ({
  id: `preview-${slug}`,
  slug,
  name,
  description,
  kind,
  iconName,
  lottieKey: null,
  unlockThreshold,
  almostThereThreshold: 0.8,
  xpReward,
  unlockedAt: new Date().toISOString(),
  progressValue: unlockThreshold,
});

/** The 11 achievements live in the database today. */
const LIVE: Badge[] = [
  b('first_session', 'First Steps', 'Log your first reading session.', 'volume', 'footsteps', 1, 20),
  b('pages_500', 'Getting Deep', 'Read 500 pages.', 'volume', 'book', 500, 40),
  b('pages_5000', 'Page Devourer', 'Read 5,000 pages.', 'volume', 'library', 5000, 150),
  b('streak_7', 'Week Strong', 'A 7-day streak.', 'streak', 'flame', 7, 50),
  b('streak_30', 'Month of Pages', 'A 30-day streak.', 'streak', 'flame', 30, 120),
  b('streak_100', 'Century Reader', 'A 100-day streak.', 'streak', 'flame', 100, 300),
  b('streak_365', 'Year of Words', 'A 365-day streak.', 'streak', 'trophy', 365, 1000),
  b('books_5', 'Shelf Starter', 'Finish 5 books.', 'milestone', 'ribbon', 5, 80),
  b('books_25', 'Well Read', 'Finish 25 books.', 'milestone', 'medal', 25, 250),
  b('consistent_30', 'Regular', 'Read on 30 different days.', 'consistency', 'calendar', 30, 100),
  b('speed_60', 'Quick Study', 'Read 60 pages in an hour.', 'speed', 'flash', 60, 60),
];

/** Painted, but not achievements in the database yet. */
const SPECIALS: Badge[] = [
  b('night_owl', 'Night Owl', '10 sessions that start after midnight.', 'milestone', 'moon', 10, 60),
  b('early_bird', 'Early Bird', '10 sessions finished before 7am.', 'milestone', 'sunny', 10, 60),
  b('marathon', 'Marathon', 'One session of 3 hours or more.', 'milestone', 'stopwatch', 1, 80),
  b('doorstopper', 'Doorstopper', 'Finish a book of 800+ pages.', 'milestone', 'book', 1, 100),
  b('novella_snack', 'Novella Snack', 'Finish a book under 150 pages.', 'milestone', 'book', 1, 30),
  b('genre_hopper', 'Genre Hopper', 'Finish 5 different genres in 30 days.', 'milestone', 'shuffle', 5, 80),
  b('format_juggler', 'Format Juggler', 'Print, ebook and audio in one week.', 'milestone', 'headset', 3, 60),
  b('audiobook_ears', 'Audiobook Ears', 'Listen for 10 hours.', 'milestone', 'headset', 10, 60),
  b('lifes_too_short', 'Life’s Too Short', 'Your first DNF. Permission to quit.', 'milestone', 'flag', 1, 20),
  b('slow_and_steady', 'Slow & Steady', 'Finish a book you read over 60+ days.', 'milestone', 'hourglass', 1, 40),
  b('perfect_month', 'Perfect Month', 'Read every day of a calendar month.', 'consistency', 'calendar', 1, 150),
  b('restored', 'Restored', 'Use a restore, then reach 7 days again.', 'streak', 'flame', 1, 50),
  b('page_one_day_one', 'Page One, Day One', 'Start a book on 1 January.', 'milestone', 'sparkles', 1, 30),
  b('leap_reader', 'Leap Reader', 'Read on 29 February.', 'milestone', 'sparkles', 1, 50),
  b('curator', 'Curator', 'Complete any curio set.', 'milestone', 'trophy', 1, 100),
  b('luminous', 'Luminous', 'Raise any curio to Luminous.', 'milestone', 'sparkles', 1, 100),
  b('quote_collector', 'Quote Collector', 'Save 25 notes. (Needs Notes.)', 'milestone', 'chatbubble', 25, 60),
  b('second_helping', 'Second Helping', 'Finish a re-read. (Needs the re-read log.)', 'milestone', 'repeat', 1, 40),
  b('den_keeper', 'Den Keeper', 'Fill every Den slot. (Needs the Den.)', 'milestone', 'home', 1, 80),
  b('buddy_read', 'Buddy Read', 'Read a book alongside a friend. (Needs social.)', 'milestone', 'people', 1, 60),
];

function DevCelebrations() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [locked, setLocked] = useState(false);

  const go = (href: Href) => {
    Haptics.selectionAsync();
    router.push(href);
  };
  const playBadges = (list: Badge[]) => {
    setPendingBadges(list);
    go('/(modals)/badge-unlocked' as Href);
  };

  return (
    <ScreenBackground>
      <View style={{ flex: 1, paddingTop: insets.top + 6 }}>
        <ScreenHeader title="Preview celebrations" subtitle="Sample data · dev only" />
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 40 }]}>
          <Section title="Streak milestones" t={t} />
          <View style={styles.chips}>
            {FLAME_TIERS.map((f) => (
              <Chip
                key={f.day}
                label={`Day ${f.day}`}
                color={f.ray}
                onPress={() => go(`/(modals)/streak-unlocked?day=${f.day}&pages=1439&books=40` as Href)}
                t={t}
              />
            ))}
            <Chip label="Broken" color="#8E8880" onPress={() => go('/(modals)/streak-broken?days=33&restoresLeft=4' as Href)} t={t} />
          </View>
          <Text style={[styles.note, { color: t.textTer }]}>
            In Broken, don’t worry about Restore: there is no real break, so the server just refuses it.
          </Text>

          <Section title="Level up" t={t} />
          <View style={styles.chips}>
            <Chip label="4 → 5 · Spine Cracker" color={PALETTE.level} onPress={() => go('/(modals)/level-up?level=5&from=4&name=Spine%20Cracker' as Href)} t={t} />
            <Chip label="9 → 10 · Quire Legend" color={PALETTE.level} onPress={() => go('/(modals)/level-up?level=10&from=9&name=Quire%20Legend' as Href)} t={t} />
          </View>

          <Section title="Achievement unlocked" t={t} />
          <View style={styles.chips}>
            <Chip label="Play 3 in a row" color={PALETTE.gold} onPress={() => playBadges([LIVE[3], SPECIALS[0], LIVE[9]])} t={t} />
            <Chip label={locked ? 'Show earned' : 'Show locked'} color={t.textSec} onPress={() => setLocked((l) => !l)} t={t} />
          </View>
          <Text style={[styles.note, { color: t.textTer }]}>Tap any badge to play its celebration.</Text>

          <Text style={[styles.sub, { color: t.textSec }]}>LIVE IN THE APP · 11</Text>
          <BadgeGridPreview list={LIVE} locked={locked} onPlay={(x) => playBadges([x])} t={t} />
          <Text style={[styles.sub, { color: t.textSec }]}>PAINTED, NOT EARNABLE YET · 20</Text>
          <BadgeGridPreview list={SPECIALS} locked={locked} onPlay={(x) => playBadges([x])} t={t} />

          <Section title="Elsewhere" t={t} />
          <View style={styles.chips}>
            <Chip label="Q’s Closet" color={PALETTE.accent} onPress={() => go('/dev-closet' as Href)} t={t} />
            <Chip label="Curio collection" color={PALETTE.ember} onPress={() => go('/collection' as Href)} t={t} />
          </View>
          <Text style={[styles.note, { color: t.textTer }]}>
            The pouch reveal needs 40 real fireflies: it spends them on the server.
          </Text>
        </ScrollView>
      </View>
    </ScreenBackground>
  );
}

function BadgeGridPreview({
  list,
  locked,
  onPlay,
  t,
}: {
  list: Badge[];
  locked: boolean;
  onPlay: (b: Badge) => void;
  t: ReturnType<typeof useTheme>;
}) {
  return (
    <View style={styles.grid}>
      {list.map((x) => (
        <Pressable
          key={x.slug}
          onPress={() => onPlay(x)}
          accessibilityRole="button"
          accessibilityLabel={`Play ${x.name}`}
          style={({ pressed }) => [styles.cell, pressed && { opacity: 0.6 }]}
        >
          <BadgeMedallion badge={x} size={68} locked={locked} />
          <Text style={[styles.cellName, { color: t.text }]} numberOfLines={1}>
            {x.name}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

function Section({ title, t }: { title: string; t: ReturnType<typeof useTheme> }) {
  return <Text style={[styles.section, { color: t.text }]}>{title}</Text>;
}

function Chip({ label, color, onPress, t }: { label: string; color: string; onPress: () => void; t: ReturnType<typeof useTheme> }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.chip, { backgroundColor: t.bgSec, borderColor: t.border }, pressed && { opacity: 0.6 }]}
    >
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={[styles.chipText, { color: t.text }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 18, gap: 10 },
  section: { fontFamily: FONTS.serifBold, fontSize: 22, marginTop: 18 },
  sub: { fontFamily: FONTS.monoBold, fontSize: 11, letterSpacing: 1.4, marginTop: 8 },
  note: { fontFamily: FONTS.uiRegular, fontSize: 12.5, lineHeight: 17 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: RADIUS.full,
    borderWidth: BORDER_WIDTH,
    minHeight: 40,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  chipText: { fontFamily: FONTS.uiBold, fontSize: 13 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  cell: { width: '23%', alignItems: 'center', gap: 4, paddingVertical: 6 },
  cellName: { fontFamily: FONTS.uiBold, fontSize: 10.5, textAlign: 'center' },
});

/** Dev builds only. A release build that somehow lands here goes home. */
export default function DevCelebrationsRoute() {
  if (!__DEV__) return <ReturnTo href={'/(tabs)/home' as Href} />;
  return <DevCelebrations />;
}
