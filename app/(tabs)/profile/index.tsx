import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '@/components/shared/AppIcon';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, FONT_SIZE, LINE_HEIGHT, BORDER_WIDTH, RADIUS, SPACING } from '@/theme/tokens';
import { useApi } from '@/services/ApiContext';
import { Badge, HomeData, Review, StatsData, UserBook, UserProfile } from '@/services/types';
import { ScreenBackground } from '@/components/shared/ScreenBackground';
import { Card } from '@/components/shared/Card';
import { BookCover } from '@/components/shared/BookCover';
import { LevelNameBadge } from '@/components/shared/LevelNameBadge';
import { BadgeGrid } from '@/components/stats/BadgeGrid';
import { ReviewQuoteCard } from '@/components/home/ReviewQuoteCard';
import { Skeleton } from '@/components/shared/Skeleton';
import { ErrorState } from '@/components/shared/ErrorState';
import { MonthlyChart } from '@/components/profile/MonthlyChart';
import { Reveal } from '@/components/shared/Reveal';
import { Kicker } from '@/components/shared/Kicker';
import { SectionHeader } from '@/components/shared/SectionHeader';
import { ScreenHeader, HEADER_BUTTON } from '@/components/shared/ScreenHeader';
import { XpLevelCard } from '@/components/stats/XpLevelCard';
import { Scope, finishedBooks, topAuthor, topGenre, finishedChart } from '@/lib/profileStats';

// Profile — identity: avatar, name, level, bio, XP, what you're reading, your
// taste (most-read author/genre, books-finished chart, scoped by the
// All-time/This-year toggle), earned achievement stickers and your reviews.
// The numbers (lifetime totals, streak calendar, full badge grid) live on Stats,
// and the reading goal on Home / More; Profile doesn't repeat them.
export default function Profile() {
  const t = useTheme();
  const router = useRouter();
  const api = useApi();
  const insets = useSafeAreaInsets();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [home, setHome] = useState<HomeData | null>(null);
  const [stats, setStats] = useState<StatsData | null>(null);
  const [userBooks, setUserBooks] = useState<UserBook[] | null>(null);
  const [myReviews, setMyReviews] = useState<Review[]>([]);
  const [scope, setScope] = useState<Scope>('year');
  const [error, setError] = useState(false);
  const [nonce, setNonce] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      setError(false);
      Promise.all([
        api.getProfile(),
        api.getHomeData(),
        api.getStats(),
        api.getUserBooks(),
        api.getMyReviews(),
      ])
        .then(([p, h, s, ub, mr]) => {
          if (!alive) return;
          setProfile(p);
          setHome(h);
          setStats(s);
          setUserBooks(ub);
          setMyReviews(mr);
        })
        .catch(() => alive && setError(true));
      return () => { alive = false; };
    }, [api, nonce])
  );

  // Derived dashboard data (hooks must run every render → null-safe inputs).
  const year = new Date().getFullYear();
  const books = userBooks ?? [];
  const finished = useMemo(() => finishedBooks(books, scope, year), [userBooks, scope, year]);
  const author = useMemo(() => topAuthor(finished), [finished]);
  const genre = useMemo(() => topGenre(finished), [finished]);
  const chart = useMemo(() => finishedChart(books, scope, year), [userBooks, scope, year]);
  const currentlyReading = useMemo(() => books.filter((b) => b.status === 'reading'), [userBooks]);

  if (error && (!profile || !home || !stats)) {
    return (
      <ScreenBackground>
        <ErrorState onRetry={() => setNonce((n) => n + 1)} />
      </ScreenBackground>
    );
  }

  if (!profile || !home || !stats || !userBooks) {
    return (
      <ScreenBackground>
        <ProfileSkeleton topInset={insets.top + 6} />
      </ScreenBackground>
    );
  }

  const initials = (profile.displayName ?? 'R').trim().charAt(0).toUpperCase();
  const earnedBadges = stats.badges.filter((b): b is Badge => !!b.unlockedAt);
  // My written reviews, resolved to their shelf book for cover/title/nav.
  // ponytail: reviews for books removed from the shelf are dropped (no book to link).
  const bookById = new Map(userBooks.map((ub) => [ub.book.id, ub]));
  const writtenReviews = myReviews
    .filter((r) => r.body?.trim() && bookById.has(r.bookId))
    .map((r) => ({ review: r, book: bookById.get(r.bookId)! }));
  const scopeWord = scope === 'year' ? 'this year' : 'all time';

  return (
    <ScreenBackground>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 6, paddingBottom: insets.bottom + 28 }]}
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader
          title="Profile"
          right={
            <Pressable
              onPress={() => router.push('/(tabs)/profile/settings' as Href)}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Settings"
              style={({ pressed }) => [styles.headerBtn, { backgroundColor: t.bgSec, borderColor: t.border }, pressed && { opacity: 0.7 }]}
            >
              <Ionicons name="settings-outline" size={20} color={t.text} />
            </Pressable>
          }
        />

        {/* Identity — social-style header: avatar left, identity beside it */}
        <Reveal index={0}>
          <View style={styles.identityRow}>
            <View style={[styles.avatar, { backgroundColor: t.accentMuted, borderColor: t.accent }]}>
              {profile.avatarUrl ? (
                <Image source={{ uri: profile.avatarUrl }} style={styles.avatarImg} contentFit="cover" />
              ) : (
                <Text style={[styles.avatarText, { color: t.accentText }]}>{initials}</Text>
              )}
            </View>
            <View style={styles.identityCol}>
              <Text style={[styles.name, { color: t.text }]} numberOfLines={1}>{profile.displayName ?? 'Reader'}</Text>
              {profile.username ? <Text style={[styles.handle, { color: t.textSec }]}>@{profile.username}</Text> : null}
              <LevelNameBadge levelName={profile.levelName} context="home" />
            </View>
          </View>
        </Reveal>

        {profile.bio ? (
          <Reveal index={1}>
            <Text style={[styles.bio, { color: t.textSec }]}>{profile.bio}</Text>
          </Reveal>
        ) : null}

        {/* Currently reading — shelf of in-progress books */}
        {currentlyReading.length > 0 ? (
          <Reveal index={1}>
            <View style={styles.block}>
              <Kicker style={styles.blockLabel}>Currently reading</Kicker>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.currentRow}>
                {currentlyReading.map((ub) => (
                  <Pressable
                    key={ub.id}
                    onPress={() => router.push(`/(tabs)/library/${ub.id}` as Href)}
                    accessibilityRole="button"
                    accessibilityLabel={`${ub.book.title}, currently reading`}
                    style={styles.currentItem}
                  >
                    <BookCover url={ub.book.coverUrl} title={ub.book.title} format={ub.format} showFormatBadge width={84} />
                    <Text style={[styles.currentTitle, { color: t.text }]} numberOfLines={2}>{ub.book.title}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          </Reveal>
        ) : null}

        {/* XP — the same card Stats leads with; the level name is already in the
            identity row above, so it is left off here. */}
        <Reveal index={2}>
          <XpLevelCard
            levelName={profile.levelName}
            level={profile.level}
            totalXp={profile.totalXp}
            prevLevelXp={home.prevLevelXp}
            xpToNextLevel={home.xpToNextLevel}
            showLevelName={false}
          />
        </Reveal>

        {/* ── Scoped reading dashboard ─────────────────────────────────────── */}
        <Reveal index={3}>
          <SectionHeader
            title="Your reading"
            right={
              <View style={[styles.toggle, { borderColor: t.border, backgroundColor: t.bgSec }]}>
                {(['year', 'all'] as Scope[]).map((s) => {
                  const active = scope === s;
                  return (
                    <Pressable
                      key={s}
                      onPress={() => { Haptics.selectionAsync(); setScope(s); }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      style={[styles.toggleBtn, active && { backgroundColor: t.accent }]}
                    >
                      <Text style={[styles.toggleText, { color: active ? t.onAccent : t.textSec }]}>
                        {s === 'year' ? 'This year' : 'All time'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            }
          />
        </Reveal>

        {/* Most-read author + genre */}
        <Reveal index={4}>
          <View style={styles.twoUp}>
            <InfoCard
              icon="person"
              label="Most-read author"
              value={author?.label ?? '—'}
              sub={author ? `${author.count} book${author.count > 1 ? 's' : ''}` : 'No finished books yet'}
              t={t}
            />
            <InfoCard
              icon="pricetag"
              label="Top genre"
              value={genre?.label ?? '—'}
              sub={genre ? `${genre.count} book${genre.count > 1 ? 's' : ''}` : `Finished ${scopeWord}`}
              t={t}
            />
          </View>
        </Reveal>

        {/* Books finished chart */}
        <Reveal index={5}>
          <View style={styles.block}>
            <Kicker style={styles.blockLabel}>Books finished · {scope === 'year' ? 'by month' : 'by year'}</Kicker>
            <MonthlyChart bars={chart} />
          </View>
        </Reveal>

        {/* Achievement stickers */}
        {earnedBadges.length > 0 ? (
          <Reveal index={6}>
            <View style={styles.block}>
              <SectionHeader title="Achievements" actionLabel="See all" onAction={() => router.push('/(tabs)/stats' as Href)} />
              <Card padded>
                <BadgeGrid badges={earnedBadges} />
              </Card>
            </View>
          </Reveal>
        ) : null}

        {/* Your reviews — a compilation of the reviews you've written */}
        {writtenReviews.length > 0 ? (
          <Reveal index={7}>
            <View style={styles.block}>
              <SectionHeader title="Your reviews" />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.reviewsRow}>
                {writtenReviews.map(({ review, book }) => (
                  <ReviewQuoteCard
                    key={review.id}
                    bookTitle={book.book.title}
                    coverUrl={book.book.coverUrl}
                    format={book.format}
                    rating={review.rating}
                    body={review.body ?? ''}
                    author={book.book.authors[0] ?? ''}
                    onPress={() => router.push(`/(tabs)/library/${book.id}` as Href)}
                  />
                ))}
              </ScrollView>
            </View>
          </Reveal>
        ) : null}
      </ScrollView>
    </ScreenBackground>
  );
}


function ProfileSkeleton({ topInset }: { topInset: number }) {
  return (
    <ScrollView contentContainerStyle={[styles.content, { paddingTop: topInset, paddingBottom: 40 }]} showsVerticalScrollIndicator={false} scrollEnabled={false}>
      <View style={styles.skelBar}>
        <Skeleton width={HEADER_BUTTON} height={HEADER_BUTTON} radius={RADIUS.md} />
        <Skeleton width={HEADER_BUTTON} height={HEADER_BUTTON} radius={RADIUS.md} />
      </View>
      <View style={styles.skelIdentity}>
        <Skeleton width={76} height={76} radius={RADIUS.md} />
        <Skeleton width={170} height={28} />
        <Skeleton width={220} height={14} />
      </View>
      <Skeleton width="100%" height={150} radius={RADIUS.card} />
      <Skeleton width="100%" height={110} radius={RADIUS.md} />
      <Skeleton width="100%" height={260} radius={RADIUS.md} />
    </ScrollView>
  );
}

function InfoCard({ icon, label, value, sub, t }: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string; sub: string; t: ReturnType<typeof useTheme> }) {
  return (
    <View style={[styles.infoCard, { backgroundColor: t.bgSec, borderColor: t.border }]}>
      <AppIcon name={icon} tint="accent" size={18} color={t.accentText} />
      <Kicker color={t.textTer} style={styles.infoLabel}>{label}</Kicker>
      <Text style={[styles.infoValue, { color: t.text }]} numberOfLines={2}>{value}</Text>
      <Text style={[styles.infoSub, { color: t.textSec }]} numberOfLines={1}>{sub}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 18, gap: SPACING[4] },
  skelBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  skelIdentity: { alignItems: 'center', gap: 10, paddingTop: SPACING[1], paddingBottom: SPACING[2] },
  // Mirrors ScreenHeader's back button so the bar stays symmetric.
  headerBtn: { width: HEADER_BUTTON, height: HEADER_BUTTON, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center' },

  identityRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: SPACING[1] },
  identityCol: { flex: 1, gap: 5, alignItems: 'flex-start' },
  avatar: { width: 76, height: 76, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImg: { width: '100%', height: '100%' },
  avatarText: { fontFamily: FONTS.uiBold, fontSize: 30 },
  name: { fontFamily: FONTS.displayBold, fontSize: 26, lineHeight: 30 },
  handle: { fontFamily: FONTS.uiMedium, fontSize: FONT_SIZE.md },
  bio: { fontFamily: FONTS.uiRegular, fontSize: FONT_SIZE.md, lineHeight: LINE_HEIGHT.md },

  toggle: { flexDirection: 'row', borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, overflow: 'hidden' },
  toggleBtn: { paddingHorizontal: SPACING[3], paddingVertical: 7 },
  toggleText: { fontFamily: FONTS.monoBold, fontSize: 11, letterSpacing: 0.5 },

  twoUp: { flexDirection: 'row', gap: SPACING[3] },
  infoCard: { flex: 1, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, padding: 14, gap: SPACING[1], minHeight: 110 },
  infoLabel: { marginTop: 2 },
  infoValue: { fontFamily: FONTS.displayBold, fontSize: FONT_SIZE.lg, lineHeight: 22 },
  infoSub: { fontFamily: FONTS.mono, fontSize: 11, marginTop: 'auto' },

  block: { gap: SPACING[2] },
  blockLabel: { marginLeft: 2 },
  currentRow: { gap: SPACING[3], paddingRight: SPACING[1], paddingVertical: 2 },
  currentItem: { width: 84, gap: 6 },
  currentTitle: { fontFamily: FONTS.uiMedium, fontSize: FONT_SIZE.sm, lineHeight: 15 },

  // paddingBottom covers ReviewQuoteCard's 4px hard shadow plus its 2px pressed
  // translate; a horizontal ScrollView would otherwise shear both off.
  reviewsRow: { gap: SPACING[3], paddingRight: SPACING[1], paddingTop: 2, paddingBottom: SPACING[2] },
});
