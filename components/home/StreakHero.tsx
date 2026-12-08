import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { FONTS, INK, PALETTE, RADIUS, BORDER_WIDTH_THICK, SHADOW } from '@/theme/tokens';
import { useTourTarget } from '@/components/tour/TourProvider';
import { EmberField, streakIntensity, type EmberFieldHandle } from '@/components/home/EmberField';
import { AppIcon } from '@/components/shared/AppIcon';
import { localDateString } from '@/stores/sessionStore';
import type { StreakState } from '@/services/types';

// Duolingo-style illustrated streak banner. The scene + Q's pose are baked into
// one of 10 hand-drawn variants chosen from the live streak state; the count and
// label are rendered on top of the reserved calm right zone over a legibility
// scrim. Art is fixed-identity (drawn for both themes), so this doesn't read
// ThemeTokens — text colour is per-variant (ink on light scenes, cream on dark).
export type StreakVariant =
  | 'start' | 'day1' | 'building' | 'week' | 'month'
  | 'hundred' | 'legend' | 'atRisk' | 'night'
  | 'nudge' | 'almostThere' | 'personalBest' | 'comebackWin' | 'earlyBird'
  | 'ghost' | 'lastChance' | 'frozen' | 'perfectWeek' | 'milestoneDay';

const CREAM = '#FBF6EC';

interface VariantSpec {
  img: number;
  tone: 'light' | 'dark'; // scene brightness in the text zone → text colour
  msg: string;
}

// Copy is calm and specific — a reading journal keeping score, not a coach
// shouting. Budget: at most two "!" across the whole set.
const VARIANTS: Record<StreakVariant, VariantSpec> = {
  start:    { img: require('@/assets/streak-hero/start.webp'),    tone: 'light', msg: 'Page one awaits' },
  day1:     { img: require('@/assets/streak-hero/day1.webp'),     tone: 'light', msg: 'The spine is cracked.' },
  building: { img: require('@/assets/streak-hero/building.webp'), tone: 'light', msg: 'A habit, taking root.' },
  week:     { img: require('@/assets/streak-hero/week.webp'),     tone: 'light', msg: 'Chapters stacking up.' },
  month:    { img: require('@/assets/streak-hero/month.webp'),    tone: 'dark',  msg: 'Bound to the habit.' },
  hundred:  { img: require('@/assets/streak-hero/hundred.webp'),  tone: 'dark',  msg: 'A hundred days in ink.' },
  legend:   { img: require('@/assets/streak-hero/legend.webp'),   tone: 'dark',  msg: 'A year, cover to cover.' },
  atRisk:   { img: require('@/assets/streak-hero/atRisk.webp'),   tone: 'dark',  msg: 'One page keeps it alive.' },
  night:    { img: require('@/assets/streak-hero/night.webp'),    tone: 'dark',  msg: 'Done for today. Sleep well.' },
  nudge:        { img: require('@/assets/streak-hero/nudge.webp'),        tone: 'light', msg: "Today's page is waiting." },
  almostThere:  { img: require('@/assets/streak-hero/almostThere.webp'),  tone: 'light', msg: 'A milestone, pages away.' },
  personalBest: { img: require('@/assets/streak-hero/personalBest.webp'), tone: 'light', msg: 'Your longest run yet!' },
  comebackWin:  { img: require('@/assets/streak-hero/comebackWin.webp'),  tone: 'dark',  msg: 'Streak restored.' },
  earlyBird:    { img: require('@/assets/streak-hero/earlyBird.webp'),    tone: 'light', msg: 'Read before breakfast.' },
  ghost:        { img: require('@/assets/streak-hero/ghost.webp'),        tone: 'dark',  msg: 'Your place is saved' },
  lastChance:   { img: require('@/assets/streak-hero/lastChance.webp'),   tone: 'dark',  msg: 'One page before midnight.' },
  frozen:       { img: require('@/assets/streak-hero/frozen.webp'),       tone: 'dark',  msg: 'Streak held.' },
  perfectWeek:  { img: require('@/assets/streak-hero/perfectWeek.webp'),  tone: 'dark',  msg: 'Seven days. A week of pages.' },
  milestoneDay: { img: require('@/assets/streak-hero/milestoneDay.webp'), tone: 'light', msg: 'A milestone, inked.' },
};

// State → variant (persistent home states only). Urgent first, then lapsed/near-
// milestone, then daily nudge, then cozy time-of-day, then tier by length.
// personalBest / comebackWin / frozen / perfectWeek / milestoneDay are "moment"
// celebrations meant for their events (session-complete, restore, freeze) — they
// live in VARIANTS but the persistent selector never auto-picks them.
export function pickStreakVariant(args: {
  currentStreak: number;
  isAtRisk: boolean;
  hasEverRead: boolean;
  almostThere: boolean;
  readToday: boolean;
  hour: number;
}): StreakVariant {
  const d = args.currentStreak;
  const night = args.hour >= 21 || args.hour < 5;
  const morning = args.hour >= 5 && args.hour < 10;

  // Urgent states win; at-risk escalates to "last chance" late at night.
  if (args.isAtRisk) return night ? 'lastChance' : 'atRisk';

  // Streak at 0: a lapsed reader gets the wistful ghost; a brand-new one, the start.
  if (d <= 0) return args.hasEverRead ? 'ghost' : 'start';

  // Near a milestone — anticipation over the tier art.
  if (args.almostThere) return 'almostThere';

  // Haven't read yet today (streak alive, before the 6pm at-risk flag).
  if (!args.readToday) return 'nudge';

  // Read today: cozy time-of-day scenes.
  if (night) return 'night';
  if (morning) return 'earlyBird';

  // Otherwise, tier by streak length.
  if (d <= 2) return 'day1';
  if (d <= 6) return 'building';
  if (d <= 29) return 'week';
  if (d <= 99) return 'month';
  if (d <= 364) return 'hundred';
  return 'legend';
}

interface StreakHeroProps {
  currentStreak: number;
  isAtRisk: boolean;
  hasEverRead: boolean;
  almostThere: boolean;
  readToday: boolean;
  /** Opens Stats. */
  onPress?: () => void;
  /** Days with a session (local YYYY-MM-DD), for the week dots. */
  readDates: Set<string>;
  /** The streak's own span, so a RESTORED day still reads as held. */
  streak: StreakState;
  /** "I read today" / log another read. */
  onLog: () => void;
}

const LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

// One card for the streak: the painting, the count, this week, and the log
// button. It used to be two cards (this banner, then a separate "Logged for
// today" check-in further down) that said the same thing twice.
//
// The card is a View, not one big Pressable: a button wrapping the log button
// makes VoiceOver read the whole card as one element and the log button becomes
// unreachable. The "open Stats" press is a full-bleed sibling UNDER the controls.
export function StreakHero({
  currentStreak,
  isAtRisk,
  hasEverRead,
  almostThere,
  readToday,
  onPress,
  readDates,
  streak,
  onLog,
}: StreakHeroProps) {
  const tour = useTourTarget('streak', RADIUS.card);
  const [pressed, setPressed] = useState(false);
  const hour = new Date().getHours();
  const variant = pickStreakVariant({ currentStreak, isAtRisk, hasEverRead, almostThere, readToday, hour });
  const spec = VARIANTS[variant];
  const dark = spec.tone === 'dark';
  const textColor = dark ? CREAM : INK;

  // A count of 0 (fresh start, or a lapsed streak) reads sad — lead with the
  // message instead of a big "0".
  const showNumber = currentStreak > 0;

  const scrim: [string, string, string] = dark
    ? ['transparent', 'rgba(12,9,7,0.18)', 'rgba(12,9,7,0.5)']
    : ['transparent', 'rgba(255,251,242,0.3)', 'rgba(255,251,242,0.62)'];
  // A band behind the week so the dots read over any scene.
  const band: [string, string] = dark
    ? ['rgba(20,15,12,0)', 'rgba(20,15,12,0.82)']
    : ['rgba(252,248,237,0)', 'rgba(252,248,237,0.92)'];
  const shadowColor = dark ? 'rgba(0,0,0,0.45)' : 'rgba(255,251,242,0.7)';

  const a11y = showNumber
    ? `${currentStreak} day${currentStreak === 1 ? '' : 's'} streak. ${spec.msg}`
    : spec.msg;

  // Embers only ride the dark night scenes — over a bright daytime sky a warm
  // glow layer just reads as haze.
  const emberRef = useRef<EmberFieldHandle>(null);
  const prevStreak = useRef(currentStreak);
  useEffect(() => {
    if (currentStreak > prevStreak.current) emberRef.current?.flare();
    prevStreak.current = currentStreak;
  }, [currentStreak]);

  // ── This week, Sunday first ───────────────────────────────────────────────
  // Two kinds of flame, because `readDates` comes from the heatmap (real
  // sessions) and a RESTORED day has no session and never will. Fabricating one
  // would poison pages, PPH, history and every average over reading_sessions, so
  // the week draws what the STREAK covers: the last `currentStreak` days ending at
  // `lastReadLocalDate`. A covered day with no session is held, not read, and
  // gets a hollow ember flame. Derived from the streak itself, so it stays right
  // for anything else that ever holds a day.
  const today = new Date();
  const todayStr = localDateString(today);
  const start = new Date(today);
  start.setDate(today.getDate() - today.getDay());
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return localDateString(d);
  });
  const last = streak.lastReadLocalDate;
  let firstCovered: string | null = null;
  if (last && streak.currentStreak > 0) {
    const d = new Date(`${last}T00:00:00`);
    d.setDate(d.getDate() - (streak.currentStreak - 1));
    firstCovered = localDateString(d);
  }
  const covers = (ds: string) => firstCovered != null && ds >= firstCovered && ds <= last!;
  const readCount = days.filter((ds) => readDates.has(ds)).length;

  const offDot = dark ? styles.dotOffDark : styles.dotOffLight;
  const offLetter = dark ? CREAM : INK_SOFT;

  return (
    <View
      ref={tour.ref}
      onLayout={tour.onLayout}
      collapsable={false}
      // Presses 2px into its own shadow when the painting is tapped.
      style={[styles.card, pressed && styles.pressed]}
    >
      <Image source={spec.img} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} />
      {dark ? (
        <EmberField ref={emberRef} intensity={streakIntensity(currentStreak, isAtRisk)} />
      ) : null}
      <LinearGradient colors={scrim} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} pointerEvents="none" />
      <LinearGradient colors={band} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={styles.band} pointerEvents="none" />

      {/* The painting opens Stats. */}
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onPress}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        accessibilityRole="button"
        accessibilityLabel={a11y}
        accessibilityHint="Opens your stats"
      />

      <View style={styles.countZone} pointerEvents="none">
        {showNumber ? (
          <>
            <Text style={[styles.count, { color: textColor, textShadowColor: shadowColor }]}>{currentStreak}</Text>
            <Text style={[styles.label, { color: textColor, textShadowColor: shadowColor }]}>
              {currentStreak === 1 ? 'DAY' : 'DAY STREAK'}
            </Text>
            <View style={styles.msgRow}>
              <Text style={[styles.msg, { color: textColor, textShadowColor: shadowColor }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{spec.msg}</Text>
              <Ionicons name="chevron-forward" size={15} color={textColor} style={styles.chev} />
            </View>
          </>
        ) : (
          <View style={styles.msgRow}>
            <Text style={[styles.msgLead, { color: textColor, textShadowColor: shadowColor }]}>{spec.msg}</Text>
            <Ionicons name="chevron-forward" size={18} color={textColor} style={styles.chev} />
          </View>
        )}
      </View>

      {/* Bottom edge: the week, and the log button in the corner. */}
      <View style={styles.bottomRow} pointerEvents="box-none">
        <View
          style={styles.week}
          pointerEvents="none"
          accessible
          accessibilityLabel={`${readCount} of 7 days read this week`}
        >
          {days.map((ds, i) => {
            const read = readDates.has(ds);
            const held = !read && covers(ds);
            const future = ds > todayStr;
            return (
              <View key={ds} style={styles.dayCol}>
                <View
                  style={[
                    styles.dot,
                    read ? styles.dotRead : held ? styles.dotHeld : offDot,
                  ]}
                >
                  {read ? (
                    <AppIcon name="flame" tint="cream" size={14} />
                  ) : held ? (
                    // Hollow ember: the week reads unbroken without claiming a read.
                    <AppIcon name="flame" tint="ember" size={14} />
                  ) : (
                    <Text style={[styles.dayLetter, { color: offLetter, opacity: future ? 0.55 : 1 }]}>{LETTERS[i]}</Text>
                  )}
                </View>
                <View style={[styles.todayDot, ds === todayStr && styles.todayDotOn]} />
              </View>
            );
          })}
        </View>

        <Pressable
          onPress={onLog}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={readToday ? 'Log another read' : 'Log that you read today'}
          style={({ pressed: p }) => [
            styles.logBtn,
            // Coral until today is logged: it's the streak saver.
            { backgroundColor: readToday ? CREAM : PALETTE.accent },
            p && styles.logPressed,
          ]}
        >
          <Ionicons name="add" size={16} color={INK} />
          <Text style={styles.logText}>Log</Text>
        </Pressable>
      </View>
    </View>
  );
}

const INK_SOFT = '#6B6156';
const DOT = 26;

const styles = StyleSheet.create({
  card: {
    width: '100%',
    // Close to the painting's own 2.4:1, so cover crops almost nothing off the
    // sides (1.75 cut the fox and the tent in half). The week sits under the count
    // with no dead band between them. minHeight keeps that true on a narrow phone,
    // where the count and the week would otherwise meet.
    // Budget inside the border: count block ~97pt from the top, Log button ~46pt
    // from the bottom, so 158 leaves a clear gap even on a 320pt-wide card.
    aspectRatio: 2.2,
    minHeight: 158,
    borderRadius: RADIUS.card,
    borderWidth: BORDER_WIDTH_THICK,
    borderColor: INK,
    overflow: 'hidden',
    backgroundColor: PALETTE.paper,
    ...SHADOW.card,
  },
  pressed: { transform: [{ translateX: 2 }, { translateY: 2 }], boxShadow: `2px 2px 0px ${INK}` },
  band: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '42%' },
  countZone: { position: 'absolute', top: 10, right: 16, alignItems: 'flex-end', maxWidth: '68%' },
  msgRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  chev: { opacity: 0.8, marginBottom: 1 },
  count: {
    fontFamily: FONTS.monoBold,
    fontSize: 44,
    lineHeight: 46,
    fontVariant: ['tabular-nums'],
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 7,
    includeFontPadding: false,
  },
  label: {
    fontFamily: FONTS.monoMedium,
    fontSize: 12,
    letterSpacing: 2,
    marginTop: 2,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  msg: {
    fontFamily: FONTS.uiBold,
    fontSize: 15,
    marginTop: 4,
    textAlign: 'right',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  msgLead: {
    fontFamily: FONTS.serifBold,
    fontSize: 26,
    lineHeight: 30,
    textAlign: 'right',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 7,
  },

  bottomRow: {
    position: 'absolute', left: 12, right: 12, bottom: 10,
    flexDirection: 'row', alignItems: 'center', gap: 10,
  },
  week: { flex: 1, flexDirection: 'row', justifyContent: 'space-between' },
  dayCol: { alignItems: 'center', gap: 3 },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, alignItems: 'center', justifyContent: 'center' },
  dotRead: { backgroundColor: PALETTE.accent },
  dotHeld: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: PALETTE.ember },
  dotOffLight: { backgroundColor: 'rgba(240,230,211,0.95)' },
  dotOffDark: { backgroundColor: 'rgba(251,246,236,0.16)' },
  dayLetter: { fontFamily: FONTS.monoBold, fontSize: 11 },
  todayDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: 'transparent' },
  todayDotOn: { backgroundColor: PALETTE.accent },

  logBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    height: 36, paddingHorizontal: 12,
    borderRadius: RADIUS.full, borderWidth: 2, borderColor: INK,
    boxShadow: `2px 2px 0px ${INK}`,
  },
  logPressed: { transform: [{ translateX: 1 }, { translateY: 1 }], boxShadow: `1px 1px 0px ${INK}` },
  logText: { fontFamily: FONTS.uiBold, fontSize: 14, color: INK },
});
