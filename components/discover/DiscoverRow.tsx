import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS } from '@/theme/tokens';
import { BookSearchResult } from '@/services/types';
import { BookCover } from '@/components/shared/BookCover';
import { Skeleton } from '@/components/shared/Skeleton';
import Animated, { FadeOut, LinearTransition, useReducedMotion } from 'react-native-reanimated';
import { EASE } from '@/theme/motion';

// Rows resolve one by one, and a row that comes back empty leaves. It fades out
// and the rows below SLIDE up into its place, instead of the whole page jumping
// ~200dp mid-scroll the frame its skeleton disappears.
const LEAVE = FadeOut.duration(150);
const SETTLE = LinearTransition.duration(220).easing(EASE.inOut);

const COVER_W = 104;

// A titled horizontal carousel of book covers (For You, Trending, …). Tapping a
// cover bubbles the book up; "See all" is optional. Edge-bleeds to the screen
// edge like the home carousels.
export function DiscoverRow({
  title,
  subtitle,
  books,
  loading,
  onSeeAll,
  onTapBook,
  size = 'lg',
}: {
  /** 'sm' for rows nested under a SectionHeader, so the parent outranks them. */
  size?: 'lg' | 'sm';
  title: string;
  subtitle?: string;
  books: BookSearchResult[];
  loading?: boolean;
  onSeeAll?: () => void;
  onTapBook: (book: BookSearchResult) => void;
}) {
  const t = useTheme();
  const reduce = useReducedMotion();

  if (!loading && books.length === 0) return null;

  return (
    <Animated.View style={styles.wrap} exiting={reduce ? undefined : LEAVE} layout={reduce ? undefined : SETTLE}>
      <View style={styles.head}>
        <View style={styles.headText}>
          <Text accessibilityRole="header" style={[styles.title, size === 'sm' && styles.titleSm, { color: t.text }]}>{title}</Text>
          {subtitle ? <Text style={[styles.subtitle, { color: t.textSec }]} numberOfLines={1}>{subtitle}</Text> : null}
        </View>
        {onSeeAll ? (
          <Pressable onPress={onSeeAll} hitSlop={{ top: 14, bottom: 14, left: 12, right: 8 }} accessibilityRole="button" accessibilityLabel={`See all ${title}`} style={styles.seeAll}>
            <Text style={[styles.seeAllText, { color: t.accentText }]}>SEE ALL</Text>
            <Ionicons name="chevron-forward" size={13} color={t.accentText} />
          </Pressable>
        ) : null}
      </View>

      {loading ? (
        <View style={styles.skelRow}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} width={COVER_W} height={COVER_W * 1.5} radius={14} />
          ))}
        </View>
      ) : (
        <FlatList
          data={books}
          horizontal
          showsHorizontalScrollIndicator={false}
          keyExtractor={(item, i) => `${item.googleBooksId}-${i}`}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => (
            <Pressable
              onPress={() => onTapBook(item)}
              accessibilityRole="button"
              accessibilityLabel={`${item.title} by ${item.authors.join(', ')}`}
              style={({ pressed }) => [styles.item, pressed && { opacity: 0.75 }]}
            >
              <BookCover url={item.coverUrl} title={item.title} width={COVER_W} />
              <Text style={[styles.bookTitle, { color: t.text }]} numberOfLines={1}>{item.title}</Text>
              <Text style={[styles.bookAuthor, { color: t.textSec }]} numberOfLines={1}>{item.authors[0] ?? ''}</Text>
            </Pressable>
          )}
        />
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  head: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingHorizontal: 18 },
  headText: { flex: 1, gap: 1 },
  title: { fontFamily: FONTS.serifBold, fontSize: 26, lineHeight: 28 }, // matches SectionHeader
  titleSm: { fontSize: 20, lineHeight: 23 },
  subtitle: { fontFamily: FONTS.uiRegular, fontSize: 13 },
  seeAll: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingBottom: 2 },
  seeAllText: { fontFamily: FONTS.monoBold, fontSize: 11, letterSpacing: 0.5 },
  listContent: { paddingHorizontal: 18, gap: 12 },
  skelRow: { flexDirection: 'row', gap: 12, paddingHorizontal: 18 },
  item: { width: COVER_W, gap: 5 },
  bookTitle: { fontFamily: FONTS.uiSemiBold, fontSize: 12, lineHeight: 15 },
  bookAuthor: { fontFamily: FONTS.uiRegular, fontSize: 11 },
});
