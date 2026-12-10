import type { HostInstance } from 'react-native';
import { forwardRef, type ReactNode } from 'react';
import { Image, StyleSheet, Text, View, type TextStyle } from 'react-native';
import Svg, { Circle, Defs, G, Line, Path, Text as SvgText, TextPath } from 'react-native-svg';
import { BookCover } from './BookCover';
import { BookProgressMark } from './BookProgressMark';
import { CardWordmark } from './CardWordmark';
import { FONTS, PALETTE } from '@/theme/tokens';
import { BookFormat } from '@/services/types';
import { CardTextColor, CardInk, cardInk } from '@/services/cardColors';
import { flameForDay, flameLayout } from '@/lib/streakCelebration';
import type { BookArt, CardLayout, WeekDay } from '@/lib/shareCard';
import { fmtMinutes } from '@/lib/shareCard';

export type { BookArt, CardLayout } from '@/lib/shareCard';

export interface CardStats {
  headline: string; // big number/text
  headlineUnit: string; // "pages read" | "minutes listened" | "day streak"
  /** AT MOST TWO — feature puts them on one row beside the signature. */
  sub: { label: string; value: string }[];
  /** Up to four cells for the grid, and the first three for the bookmark. */
  grid?: { label: string; value: string; unit?: string }[];
  bookTitle?: string;
  bookAuthor?: string | null;
  bookCoverUrl?: string | null;
  format?: BookFormat;
  // Where this session left the reader inside the book. Present only when the
  // page range is known (live paged sessions, re-shares from history).
  pageCount?: number | null;
  startPage?: number | null;
  endPage?: number | null;
  /** "Evening read" — named by the hour, like a Strava activity. */
  readName?: string | null;
  /** "Wed, Dec 2" */
  date?: string | null;
  streak?: number | null;
  week?: WeekDay[] | null;
  /** A passage highlighted in the in-app reader (the quote card). */
  quote?: string | null;
}

interface ShareCardCanvasProps {
  layout?: CardLayout;
  stats: CardStats;
  levelName: string;
  width: number; // render width; height derived 4:5
  textColor?: CardTextColor;
  /** Book picture on feature/stats. */
  bookArt?: BookArt;
}

/** The pieces every layout draws with: width, ink and the reader's identity. */
interface Ctx {
  w: number;
  ink: CardInk;
  color: CardTextColor;
  levelName: string;
  stats: CardStats;
  bookArt: BookArt;
}

// The view-shot target, captured at 1080×1350 as a TRANSPARENT PNG: every card
// is a sticker for the reader's own story, like Strava's stat overlays. Sizes are
// fractions of the width so the 300pt preview and the export are the same card.
// Every layout ends in the same signature: the level name over the wordmark.
export const ShareCardCanvas = forwardRef<HostInstance, ShareCardCanvasProps>(
  ({ layout = 'feature', stats, width: w, textColor = 'white', levelName, bookArt = 'cover' }, ref) => {
    const c: Ctx = { w, ink: cardInk(textColor), color: textColor, levelName, stats, bookArt };
    const Body = LAYOUTS[layout] ?? Feature;
    return (
      <View ref={ref} collapsable={false} style={[styles.card, { width: w, height: w * 1.25, padding: w * 0.06 }]}>
        <Body c={c} />
      </View>
    );
  }
);
ShareCardCanvas.displayName = 'ShareCardCanvas';

// ── Shared pieces ────────────────────────────────────────────────────────────

const MAX_SUB = 2;

function Txt({
  c, size, font, tone = 'primary', hero = false, lh, align, lines, caps = false, style, children,
}: {
  c: Ctx;
  size: number;
  font: string;
  tone?: 'primary' | 'secondary';
  hero?: boolean;
  lh?: number;
  align?: TextStyle['textAlign'];
  lines?: number;
  /** Uppercase mono label voice: tracked out a little. */
  caps?: boolean;
  style?: TextStyle;
  children: ReactNode;
}) {
  return (
    <Text allowFontScaling={false}
      numberOfLines={lines}
      style={[
        {
          fontFamily: font,
          fontSize: size,
          lineHeight: lh,
          textAlign: align,
          color: tone === 'primary' ? c.ink.primary : c.ink.secondary,
          fontVariant: ['tabular-nums'],
        },
        caps && { letterSpacing: size * 0.1, textTransform: 'uppercase' },
        hero ? c.ink.headlineShadow : c.ink.shadow,
        style,
      ]}
    >
      {children}
    </Text>
  );
}

/** Small uppercase mono line: "EVENING READ · WED, DEC 2". */
function Kicker({ c, text, align }: { c: Ctx; text: string | null | undefined; align?: TextStyle['textAlign'] }) {
  if (!text) return null;
  return <Txt c={c} size={c.w * 0.036} font={FONTS.monoBold} tone="secondary" caps align={align} lines={1}>{text}</Txt>;
}

const whenText = (s: CardStats) => [s.readName, s.date].filter(Boolean).join(' · ');

/** Level name over the wordmark: the reader's identity signs every card. */
function Signature({ c, align = 'flex-end' }: { c: Ctx; align?: 'flex-start' | 'center' | 'flex-end' }) {
  return (
    <View style={{ alignItems: align, gap: c.w * 0.012 }}>
      <Txt c={c} size={c.w * 0.03} font={FONTS.monoBold} tone="secondary" caps lines={1}>{c.levelName}</Txt>
      <CardWordmark cardWidth={c.w} color={c.color} />
    </View>
  );
}

/** Level name on the left, wordmark on the right, on one baseline. */
function SignatureRow({ c, left }: { c: Ctx; left?: ReactNode }) {
  return (
    <View style={styles.rowEnd}>
      {left ?? <Txt c={c} size={c.w * 0.03} font={FONTS.monoBold} tone="secondary" caps lines={1}>{c.levelName}</Txt>}
      <CardWordmark cardWidth={c.w} color={c.color} />
    </View>
  );
}

function BookTitle({ c, size, align, lines = 2 }: { c: Ctx; size: number; align?: TextStyle['textAlign']; lines?: number }) {
  const { bookTitle, bookAuthor } = c.stats;
  if (!bookTitle) return null;
  return (
    <View style={{ gap: c.w * 0.008 }}>
      <Txt c={c} size={size} font={FONTS.serifBold} lh={size * 1.12} align={align} lines={lines}>{bookTitle}</Txt>
      {bookAuthor ? (
        <Txt c={c} size={c.w * 0.036} font={FONTS.uiMedium} tone="secondary" align={align} lines={1}>{bookAuthor}</Txt>
      ) : null}
    </View>
  );
}

/** 0–1 through the book after this read, or null when the range isn't known. */
const progressOf = (s: CardStats) =>
  s.pageCount && s.endPage != null ? Math.min(1, s.endPage / s.pageCount) : null;

function BookArtView({ c, coverW, markW }: { c: Ctx; coverW: number; markW: number }) {
  const { bookTitle, bookCoverUrl, format } = c.stats;
  // No book behind the card (a streak share) → the mark, never an empty cover.
  if (c.bookArt === 'none') return null;
  if (c.bookArt === 'mark' || !bookTitle) return <BookProgressMark progress={progressOf(c.stats)} size={markW} />;
  return (
    <View style={styles.coverWrap}>
      <BookCover url={bookCoverUrl} title={bookTitle} format={format} width={coverW} />
    </View>
  );
}

/** A soft halo for drawn shapes, the same colour the text halo uses. */
const haloOf = (c: Ctx) => c.ink.shadow.textShadowColor;

// ── FEATURE: book up top, one huge number, two stats + signature ─────────────

function Feature({ c }: { c: Ctx }) {
  const { w, stats } = c;
  return (
    <>
      <View style={[styles.rowStart, { gap: w * 0.04 }]}>
        <View style={{ flex: 1, gap: w * 0.018 }}>
          <Kicker c={c} text={whenText(stats)} />
          <BookTitle c={c} size={w * 0.066} lines={3} />
        </View>
        <BookArtView c={c} coverW={w * 0.34} markW={w * 0.34} />
      </View>

      <View>
        <Txt c={c} size={w * 0.32} lh={w * 0.32} font={FONTS.uiBold} hero>{stats.headline}</Txt>
        <Txt c={c} size={w * 0.05} font={FONTS.monoBold} caps style={{ marginTop: w * 0.006 }}>{stats.headlineUnit}</Txt>
      </View>

      <View style={[styles.rowEnd, { gap: w * 0.04 }]}>
        <View style={{ flexDirection: 'row', gap: w * 0.07, flexShrink: 1 }}>
          {stats.sub.slice(0, MAX_SUB).map((s, i) => (
            <View key={i} style={{ gap: w * 0.006 }}>
              <Txt c={c} size={w * 0.095} font={FONTS.uiBold}>{s.value}</Txt>
              <Txt c={c} size={w * 0.04} font={FONTS.mono} tone="secondary" caps>{s.label}</Txt>
            </View>
          ))}
        </View>
        <Signature c={c} />
      </View>
    </>
  );
}

// ── STATS: Strava's centred column, label over value ─────────────────────────
// VERTICAL BUDGET (fractions of w): 1.13 inside the padding, and the card clips.
// kicker 0.05 + stack 0.61 + footer (cover 0.27 + 0.035 + signature 0.1) = 1.07.

function Stats({ c }: { c: Ctx }) {
  const { w, stats } = c;
  const all = [
    { value: stats.headline, label: stats.headlineUnit },
    ...stats.sub.slice(0, MAX_SUB),
  ];
  return (
    <>
      <View style={{ alignSelf: 'stretch' }}><Kicker c={c} text={whenText(stats)} align="center" /></View>
      <View style={{ alignItems: 'center', gap: w * 0.028 }}>
        {all.map((s, i) => (
          <View key={i} style={{ alignItems: 'center' }}>
            <Txt c={c} size={w * 0.042} font={FONTS.mono} tone="secondary" caps align="center">{s.label}</Txt>
            <Txt c={c} size={i === 0 ? w * 0.145 : w * 0.115} lh={i === 0 ? w * 0.15 : w * 0.12} font={FONTS.uiBold} hero align="center">{s.value}</Txt>
          </View>
        ))}
      </View>
      <View style={{ alignItems: 'center', gap: w * 0.035 }}>
        <BookArtView c={c} coverW={w * 0.18} markW={w * 0.24} />
        <Signature c={c} align="center" />
      </View>
    </>
  );
}

// ── ROUTE: the book is the map; tonight's stretch drawn thick in coral ───────

function Route({ c }: { c: Ctx }) {
  const { w, stats, ink } = c;
  const pc = stats.pageCount ?? 1;
  const s = Math.max(0, Math.min(1, (stats.startPage ?? 0) / pc));
  const e = Math.max(s, Math.min(1, (stats.endPage ?? 0) / pc));
  const trackW = w * 0.88;
  const H = w * 0.06;
  const y = H / 2;
  const x = (f: number) => H / 2 + f * (trackW - H);
  const halo = haloOf(c);
  const third = stats.grid?.[2];
  const cells = [stats.grid?.[1], third].filter(Boolean) as NonNullable<CardStats['grid']>;
  // The range label sits over the coral stretch, kept clear of both card edges.
  const labelW = w * 0.3;
  const labelLeft = Math.max(0, Math.min(trackW - labelW, x((s + e) / 2) - labelW / 2));
  return (
    <>
      <View style={{ gap: w * 0.012 }}>
        <Kicker c={c} text={whenText(stats)} />
        <Txt c={c} size={w * 0.25} lh={w * 0.25} font={FONTS.uiBold} hero>{stats.headline}</Txt>
        <Txt c={c} size={w * 0.042} font={FONTS.monoBold} caps>{stats.headlineUnit}</Txt>
        <View style={{ marginTop: w * 0.02 }}><BookTitle c={c} size={w * 0.058} /></View>
      </View>

      <View>
        <View style={{ height: w * 0.06 }}>
          <View style={{ position: 'absolute', left: labelLeft, width: labelW }}>
            <Txt c={c} size={w * 0.036} font={FONTS.monoBold} align="center" lines={1}>
              {`P.${stats.startPage} → ${stats.endPage}`}
            </Txt>
          </View>
        </View>
        <Svg width={trackW} height={H}>
          {/* Halo first, so the line reads over any photo. */}
          <Line x1={x(0)} y1={y} x2={x(1)} y2={y} stroke={halo} strokeWidth={w * 0.014} strokeLinecap="round" />
          <Line x1={x(0)} y1={y} x2={x(1)} y2={y} stroke={ink.primary} strokeOpacity={0.55} strokeWidth={w * 0.005} strokeDasharray={`${w * 0.012} ${w * 0.014}`} />
          <Line x1={x(0)} y1={y} x2={x(s)} y2={y} stroke={ink.primary} strokeWidth={w * 0.01} strokeLinecap="round" />
          <Line x1={x(s)} y1={y} x2={x(e)} y2={y} stroke={halo} strokeWidth={w * 0.03} strokeLinecap="round" />
          <Line x1={x(s)} y1={y} x2={x(e)} y2={y} stroke={PALETTE.accent} strokeWidth={w * 0.022} strokeLinecap="round" />
          <Circle cx={x(0)} cy={y} r={w * 0.011} fill={ink.primary} />
          <Circle cx={x(1)} cy={y} r={w * 0.011} fill="none" stroke={ink.primary} strokeWidth={w * 0.004} />
          <Circle cx={x(e)} cy={y} r={w * 0.017} fill={PALETTE.accent} stroke={ink.primary} strokeWidth={w * 0.005} />
        </Svg>
        <View style={[styles.rowBetween, { marginTop: w * 0.012 }]}>
          <Txt c={c} size={w * 0.032} font={FONTS.mono} tone="secondary" caps>P.1</Txt>
          <Txt c={c} size={w * 0.032} font={FONTS.mono} tone="secondary" caps>{`${stats.pageCount} pp`}</Txt>
        </View>
      </View>

      <SignatureRow
        c={c}
        left={
          <View style={{ flexDirection: 'row', gap: w * 0.07 }}>
            {cells.map((g, i) => (
              <View key={i} style={{ gap: w * 0.004 }}>
                <Txt c={c} size={w * 0.034} font={FONTS.mono} tone="secondary" caps>{g.label}</Txt>
                <Txt c={c} size={w * 0.075} font={FONTS.uiBold}>
                  {g.value}
                  {g.unit ? <Text allowFontScaling={false} style={{ fontSize: w * 0.04 }}>{g.unit}</Text> : null}
                </Txt>
              </View>
            ))}
          </View>
        }
      />
    </>
  );
}

// ── GRID: Strava's classic 2×2, the read named and dated on top ──────────────

function Grid({ c }: { c: Ctx }) {
  const { w, stats } = c;
  const cells = (stats.grid ?? []).slice(0, 4);
  const meta = [stats.date, stats.bookTitle].filter(Boolean).join(' · ');
  return (
    <>
      <View style={{ gap: w * 0.014 }}>
        <Txt c={c} size={w * 0.09} lh={w * 0.1} font={FONTS.serifBold} lines={2}>
          {stats.readName ?? stats.bookTitle ?? 'Reading'}
        </Txt>
        {meta ? <Txt c={c} size={w * 0.036} font={FONTS.monoBold} tone="secondary" caps lines={2}>{meta}</Txt> : null}
      </View>
      <View style={styles.grid}>
        {cells.map((g, i) => (
          <View key={i} style={{ width: '50%', paddingRight: w * 0.03, marginBottom: i < 2 ? w * 0.05 : 0 }}>
            <Txt c={c} size={w * 0.038} font={FONTS.mono} tone="secondary" caps>{g.label}</Txt>
            <Txt c={c} size={w * 0.125} lh={w * 0.135} font={FONTS.uiBold} hero lines={1}>
              {g.value}
              {g.unit ? <Text allowFontScaling={false} style={{ fontSize: w * 0.055, fontFamily: FONTS.uiSemiBold }}>{g.unit}</Text> : null}
            </Txt>
          </View>
        ))}
      </View>
      <SignatureRow c={c} />
    </>
  );
}

// ── PROGRESS: how far through the book, tonight's share in coral ─────────────

function Progress({ c }: { c: Ctx }) {
  const { w, stats, ink } = c;
  const pc = stats.pageCount ?? 1;
  const s = Math.max(0, Math.min(1, (stats.startPage ?? 0) / pc));
  const e = Math.max(s, Math.min(1, (stats.endPage ?? 0) / pc));
  const size = w * 0.6;
  const sw = w * 0.04;
  const r = (size - sw * 1.6) / 2;
  const C = 2 * Math.PI * r;
  const halo = haloOf(c);
  const left = Math.max(0, pc - (stats.endPage ?? 0));
  return (
    <>
      <View style={{ alignSelf: 'stretch' }}><BookTitle c={c} size={w * 0.07} align="center" /></View>
      <View style={{ width: size, height: size, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' }}>
        <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
          <G rotation={-90} origin={`${size / 2}, ${size / 2}`}>
            <Circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={halo} strokeWidth={sw * 1.5} />
            <Circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={ink.primary} strokeOpacity={0.28} strokeWidth={sw} />
            {s > 0 ? (
              <Circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={ink.primary} strokeOpacity={0.9} strokeWidth={sw}
                strokeDasharray={`${s * C} ${C}`} strokeLinecap="round" />
            ) : null}
            <Circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={PALETTE.accent} strokeWidth={sw * 1.3}
              strokeDasharray={`${Math.max(0.004, e - s) * C} ${C}`} strokeDashoffset={-s * C} strokeLinecap="round" />
          </G>
        </Svg>
        <Txt c={c} size={w * 0.19} lh={w * 0.2} font={FONTS.uiBold} hero align="center">
          {Math.round(e * 100)}
          <Text allowFontScaling={false} style={{ fontSize: w * 0.085 }}>%</Text>
        </Txt>
        <Txt c={c} size={w * 0.034} font={FONTS.monoBold} tone="secondary" caps align="center">through</Txt>
      </View>
      <View style={{ alignItems: 'center', gap: w * 0.035 }}>
        <Txt c={c} size={w * 0.038} font={FONTS.monoBold} caps align="center" lines={1}>
          {`+${Math.max(1, Math.round((e - s) * 100))}% this read · ${left} pages to go`}
        </Txt>
        <Signature c={c} align="center" />
      </View>
    </>
  );
}

// ── MINIMAL: one huge number and the book ────────────────────────────────────

function Minimal({ c }: { c: Ctx }) {
  const { w, stats } = c;
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: w * 0.015 }}>
      <Txt c={c} size={w * 0.4} lh={w * 0.4} font={FONTS.uiBold} hero align="center" lines={1}>{stats.headline}</Txt>
      <Txt c={c} size={w * 0.046} font={FONTS.monoBold} tone="secondary" caps align="center">{stats.headlineUnit}</Txt>
      {stats.bookTitle ? (
        <Txt c={c} size={w * 0.056} font={FONTS.serifMedium} align="center" lines={2} style={{ marginTop: w * 0.01, maxWidth: w * 0.8 }}>
          {stats.bookTitle}
        </Txt>
      ) : null}
      <View style={{ marginTop: w * 0.07 }}><Signature c={c} align="center" /></View>
    </View>
  );
}

// ── STREAK: the painted flame for the reader's tier, the count, the week ─────

function StreakCard({ c }: { c: Ctx }) {
  const { w, stats, ink } = c;
  const days = stats.streak ?? 0;
  const tier = flameForDay(days);
  const box = w * 0.46;
  const g = flameLayout(tier, box);
  const dot = w * 0.072;
  return (
    <>
      <View style={{ width: box, height: box, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' }}>
        <Image
          source={tier.source}
          fadeDuration={0}
          style={{ width: g.width, height: g.height, transform: [{ translateX: g.dx }, { translateY: g.dy }] }}
        />
      </View>
      <View style={{ alignItems: 'center' }}>
        <Txt c={c} size={w * 0.3} lh={w * 0.3} font={FONTS.uiBold} hero align="center">{days}</Txt>
        <Txt c={c} size={w * 0.048} font={FONTS.monoBold} caps align="center">day streak</Txt>
      </View>
      <View style={{ alignItems: 'center', gap: w * 0.045 }}>
        {stats.week ? (
          <View style={{ flexDirection: 'row', gap: w * 0.022 }}>
            {stats.week.map((d, i) => {
              const read = d.minutes > 0;
              return (
                <View
                  key={i}
                  style={{
                    width: dot, height: dot, borderRadius: dot / 2, borderWidth: w * 0.005,
                    borderColor: read ? PALETTE.ember : ink.primary,
                    backgroundColor: read ? PALETTE.ember : 'transparent',
                    opacity: d.future ? 0.45 : 1,
                    alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  <Text allowFontScaling={false} style={{ fontFamily: FONTS.monoBold, fontSize: w * 0.032, color: read ? PALETTE.ink : ink.primary }}>{d.letter}</Text>
                </View>
              );
            })}
          </View>
        ) : null}
        <Signature c={c} align="center" />
      </View>
    </>
  );
}

// ── WEEK: minutes per day, today in coral ────────────────────────────────────

function Week({ c }: { c: Ctx }) {
  const { w, stats, ink } = c;
  const week = stats.week ?? [];
  const total = week.reduce((n, d) => n + d.minutes, 0);
  const max = Math.max(1, ...week.map((d) => d.minutes));
  const daysRead = week.filter((d) => d.minutes > 0).length;
  const barsH = w * 0.36;
  const line = [`${daysRead} ${daysRead === 1 ? 'day' : 'days'} read`, stats.streak ? `${stats.streak}-day streak` : null]
    .filter(Boolean).join(' · ');
  return (
    <>
      <View style={{ gap: w * 0.012 }}>
        <Kicker c={c} text="This week" />
        <Txt c={c} size={w * 0.17} lh={w * 0.18} font={FONTS.uiBold} hero>{fmtMinutes(total)}</Txt>
        <Txt c={c} size={w * 0.04} font={FONTS.uiMedium}>{line}</Txt>
      </View>
      <View style={{ flexDirection: 'row', gap: w * 0.024, height: barsH + w * 0.06, alignItems: 'flex-end' }}>
        {week.map((d, i) => {
          const off = d.future || d.minutes === 0;
          const h = off ? w * 0.014 : Math.max(w * 0.03, (d.minutes / max) * barsH);
          return (
            <View key={i} style={{ flex: 1, alignItems: 'center', gap: w * 0.016 }}>
              <View
                style={{
                  width: '100%', height: h, borderRadius: w * 0.014,
                  backgroundColor: d.today && !off ? PALETTE.accent : ink.primary,
                  opacity: off ? 0.3 : d.today ? 1 : 0.9,
                  boxShadow: `0 ${w * 0.004}px ${w * 0.014}px ${haloOf(c)}`,
                }}
              />
              <Txt c={c} size={w * 0.036} font={FONTS.monoBold} tone={d.future ? 'secondary' : 'primary'}>{d.letter}</Txt>
            </View>
          );
        })}
      </View>
      <SignatureRow c={c} />
    </>
  );
}

// ── PERSONAL BEST: a seal stamped round the number ───────────────────────────

function PersonalBest({ c }: { c: Ctx }) {
  const { w, stats, ink } = c;
  const size = w * 0.74;
  const cx = size / 2;
  const rText = size * 0.39;
  const arc = `M ${cx - rText} ${cx} a ${rText} ${rText} 0 1 1 ${rText * 2} 0 a ${rText} ${rText} 0 1 1 ${-rText * 2} 0`;
  const fs = size * 0.062;
  const label = 'PERSONAL BEST · MOST PAGES IN ONE SITTING · ';
  const halo = haloOf(c);
  return (
    <>
      <View />
      <View style={{ width: size, height: size, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' }}>
        <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
          <Defs><Path id="pb-arc" d={arc} /></Defs>
          <Circle cx={cx} cy={cx} r={size * 0.47} fill="none" stroke={halo} strokeWidth={size * 0.03} />
          <Circle cx={cx} cy={cx} r={size * 0.47} fill="none" stroke={ink.primary} strokeWidth={size * 0.012} />
          <Circle cx={cx} cy={cx} r={size * 0.31} fill="none" stroke={ink.primary} strokeOpacity={0.7} strokeWidth={size * 0.006} />
          {/* Halo pass under the type, then the type. */}
          <SvgText fill={halo} stroke={halo} strokeWidth={fs * 0.25} fontFamily={FONTS.monoBold} fontSize={fs} letterSpacing={fs * 0.25}>
            <TextPath href="#pb-arc">{label}</TextPath>
          </SvgText>
          <SvgText fill={ink.primary} fontFamily={FONTS.monoBold} fontSize={fs} letterSpacing={fs * 0.25}>
            <TextPath href="#pb-arc">{label}</TextPath>
          </SvgText>
        </Svg>
        <Txt c={c} size={w * 0.24} lh={w * 0.24} font={FONTS.uiBold} hero align="center">{stats.headline}</Txt>
        <Txt c={c} size={w * 0.04} font={FONTS.monoBold} caps align="center">{stats.headlineUnit}</Txt>
      </View>
      <View style={{ alignItems: 'center', gap: w * 0.03 }}>
        {stats.bookTitle ? (
          <Txt c={c} size={w * 0.05} font={FONTS.serifMedium} align="center" lines={1}>
            {[stats.bookTitle, stats.readName].filter(Boolean).join(' · ')}
          </Txt>
        ) : null}
        <Signature c={c} align="center" />
      </View>
    </>
  );
}

// ── QUOTE: a highlighted passage, the book under it ──────────────────────────
// Type steps down as the passage gets longer so it always fits the 4:5 card;
// past QUOTE_MAX characters it is cut at a word with an ellipsis.

const QUOTE_MAX = 380;

function quoteSize(len: number) {
  if (len <= 90) return 0.078;
  if (len <= 170) return 0.066;
  if (len <= 280) return 0.056;
  return 0.048;
}

function QuoteCard({ c }: { c: Ctx }) {
  const { w, stats } = c;
  const raw = (stats.quote ?? '').replace(/\s+/g, ' ').trim();
  const text = raw.length > QUOTE_MAX ? `${raw.slice(0, QUOTE_MAX).replace(/\s+\S*$/, '')}…` : raw;
  const size = w * quoteSize(text.length);
  return (
    <>
      <View>
        <Text allowFontScaling={false}
          style={[
            { fontFamily: FONTS.serifBold, fontSize: w * 0.22, lineHeight: w * 0.17, color: PALETTE.accent },
            c.ink.headlineShadow,
          ]}
        >
          “
        </Text>
        <Txt c={c} size={size} lh={size * 1.32} font={FONTS.serifMedium}>{text}</Txt>
      </View>
      <View style={[styles.rowEnd, { gap: w * 0.04 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: w * 0.03, flexShrink: 1 }}>
          <BookArtView c={c} coverW={w * 0.14} markW={w * 0.16} />
          <View style={{ flexShrink: 1, gap: w * 0.006 }}>
            {stats.bookTitle ? (
              <Txt c={c} size={w * 0.042} lh={w * 0.05} font={FONTS.serifBold} lines={2}>{stats.bookTitle}</Txt>
            ) : null}
            {stats.bookAuthor ? (
              <Txt c={c} size={w * 0.032} font={FONTS.uiMedium} tone="secondary" lines={1}>{stats.bookAuthor}</Txt>
            ) : null}
          </View>
        </View>
        <Signature c={c} />
      </View>
    </>
  );
}

// ── BOOKMARK: a paper sticker with a coral tassel ────────────────────────────
// Brings its own paper, in the colour picked (cream, ink or coral), so it reads
// on any photo.
// Everything outside the bookmark stays transparent.

function Bookmark({ c }: { c: Ctx }) {
  const { w, stats } = c;
  const bw = w * 0.36;
  const bh = w * 1.0;
  const notch = bh * 0.08;
  const off = w * 0.014;
  const stroke = w * 0.006;
  const rad = w * 0.02;
  const body = `M ${rad} 0 H ${bw - rad} Q ${bw} 0 ${bw} ${rad} V ${bh} L ${bw / 2} ${bh - notch} L 0 ${bh} V ${rad} Q 0 0 ${rad} 0 Z`;
  // The colour picker sets the PAPER here: cream, ink or coral. The paper is
  // already a solid ground, so the type needs no halo.
  const paper = BOOKMARK_PAPER[c.color] ?? BOOKMARK_PAPER.white;
  const plain = { textShadowColor: 'transparent', textShadowRadius: 0, textShadowOffset: { width: 0, height: 0 } };
  const paperInk: Ctx = {
    ...c,
    color: paper.mark,
    ink: { primary: paper.fg, secondary: paper.fgSoft, shadow: plain, headlineShadow: plain },
  };
  const cells = (stats.grid ?? []).slice(0, 3);
  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={{ position: 'absolute', left: (w - bw) / 2, top: w * 0.09, width: bw + off, height: bh + off }}>
        <Svg width={bw + off + stroke} height={bh + off + stroke} style={StyleSheet.absoluteFill}>
          <G x={stroke / 2 + off} y={stroke / 2 + off}><Path d={body} fill={PALETTE.ink} /></G>
          <G x={stroke / 2} y={stroke / 2}><Path d={body} fill={paper.bg} stroke={paper.fg} strokeWidth={stroke} /></G>
        </Svg>
        <View style={{ width: bw, height: bh - notch, paddingTop: w * 0.05, paddingHorizontal: w * 0.03, alignItems: 'center', gap: w * 0.03 }}>
          <View style={{ width: w * 0.04, height: w * 0.04, borderRadius: w * 0.02, borderWidth: w * 0.005, borderColor: paper.fg }} />
          {stats.bookTitle ? (
            <Txt c={paperInk} size={w * 0.044} lh={w * 0.05} font={FONTS.serifBold} align="center" lines={3} style={plain}>{stats.bookTitle}</Txt>
          ) : null}
          <View style={{ width: '60%', borderTopWidth: w * 0.004, borderStyle: 'dashed', borderColor: paper.fg, opacity: 0.5 }} />
          {cells.map((g, i) => (
            <View key={i} style={{ alignItems: 'center' }}>
              <Txt c={paperInk} size={w * 0.028} font={FONTS.monoBold} tone="secondary" caps style={plain}>{g.label}</Txt>
              <Txt c={paperInk} size={w * 0.085} lh={w * 0.095} font={FONTS.uiBold} style={plain}>
                {g.value}
                {g.unit ? <Text allowFontScaling={false} style={{ fontSize: w * 0.04 }}>{g.unit}</Text> : null}
              </Txt>
            </View>
          ))}
          <View style={{ marginTop: 'auto', marginBottom: w * 0.02, alignItems: 'center', gap: w * 0.01 }}>
            <Txt c={paperInk} size={w * 0.024} font={FONTS.monoBold} tone="secondary" caps lines={1} style={plain}>{c.levelName}</Txt>
            <CardWordmark cardWidth={w * 1.2} color={paper.mark} />
          </View>
        </View>
      </View>
      {/* Tassel: hangs from the punched hole up past the top edge. */}
      <View style={{ position: 'absolute', left: w / 2 - w * 0.005, top: w * 0.02, width: w * 0.01, height: w * 0.12, borderRadius: w * 0.005, backgroundColor: PALETTE.accent }} />
      <View style={{ position: 'absolute', left: w / 2 - w * 0.018, top: w * 0.005, width: w * 0.036, height: w * 0.036, borderRadius: w * 0.018, backgroundColor: PALETTE.accent, borderWidth: w * 0.004, borderColor: PALETTE.ink }} />
    </View>
  );
}

const BOOKMARK_PAPER: Record<CardTextColor, { bg: string; fg: string; fgSoft: string; mark: CardTextColor }> = {
  white: { bg: PALETTE.paper, fg: PALETTE.ink, fgSoft: 'rgba(36,30,25,0.72)', mark: 'black' },
  black: { bg: PALETTE.ink, fg: PALETTE.paper, fgSoft: 'rgba(246,238,223,0.75)', mark: 'white' },
  vermilion: { bg: PALETTE.accent, fg: PALETTE.ink, fgSoft: 'rgba(36,30,25,0.75)', mark: 'black' },
};

const LAYOUTS: Record<CardLayout, (p: { c: Ctx }) => ReactNode> = {
  feature: Feature,
  stats: Stats,
  route: Route,
  grid: Grid,
  progress: Progress,
  minimal: Minimal,
  streak: StreakCard,
  week: Week,
  pb: PersonalBest,
  bookmark: Bookmark,
  quote: QuoteCard,
};

const styles = StyleSheet.create({
  card: { backgroundColor: 'transparent', justifyContent: 'space-between', overflow: 'hidden' },
  rowStart: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  rowEnd: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  coverWrap: {
    shadowColor: '#000000',
    shadowOpacity: 0.45,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
});
