import type { HostInstance } from 'react-native';
import { forwardRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BookCover } from './BookCover';
import { CardWordmark } from './CardWordmark';
import { FONTS, PALETTE, RADIUS } from '@/theme/tokens';
import { BookFormat } from '@/services/types';
import { CardTextColor, cardInk } from '@/services/cardColors';

export type ReviewCardLayout = 'cover' | 'minimal';

export interface ReviewCardStats {
  rating: number;
  body: string;
  bookTitle: string;
  author: string;
  coverUrl: string | null;
  reviewerName: string;
  format?: BookFormat;
}

interface ReviewShareCanvasProps {
  mode: 'transparent' | 'dark';
  layout?: ReviewCardLayout;
  review: ReviewCardStats;
  width: number; // render width; height derived 4:5
  /** Type colour, so the overlay can be read over any story background. */
  textColor?: CardTextColor;
}

// Review share card (4:5, captured at 1080×1350). Two layouts:
//   • cover   — book cover up top, then stars + the quote + attribution.
//   • minimal — no cover; the review quote is the hero, stars larger.
// Centered, with a halo so it reads over any background in overlay mode. The type
// colour is the reader's choice (white / black / vermilion); the STARS stay gold
// either way — they're a rating, not typography, and gold is what a rating means
// across the app.
export const ReviewShareCanvas = forwardRef<HostInstance, ReviewShareCanvasProps>(
  ({ mode, layout = 'cover', review, width, textColor = 'white' }, ref) => {
    const height = width * 1.25;
    const isDark = mode === 'dark';
    const withCover = layout === 'cover';
    // Colour AND halo travel together — black type needs a light halo, not the
    // dark one white and vermilion use (see services/cardColors).
    const ink = cardInk(textColor);
    const textShadow = ink.shadow;

    return (
      <View
        ref={ref}
        collapsable={false}
        style={[
          styles.card,
          { width, height, padding: width * 0.07 },
          isDark ? styles.darkBg : styles.transparentBg,
        ]}
      >
        {isDark ? <View style={styles.glow} pointerEvents="none" /> : null}

        <View style={[styles.inner, { gap: width * 0.045 }]}>
          {withCover ? (
            <View style={styles.coverWrap}>
              <BookCover url={review.coverUrl} title={review.bookTitle} format={review.format} width={width * 0.3} />
            </View>
          ) : null}

          <StarRow rating={review.rating} size={withCover ? width * 0.075 : width * 0.095} />

          {review.body ? (
            <Text allowFontScaling={false}
              style={[
                styles.quote,
                textShadow,
                { color: ink.primary },
                {
                  fontSize: withCover ? width * 0.05 : width * 0.062,
                  lineHeight: withCover ? width * 0.07 : width * 0.086,
                },
              ]}
              numberOfLines={withCover ? 6 : 9}
            >
              {`“${review.body}”`}
            </Text>
          ) : null}

          <View style={styles.attribution}>
            <Text allowFontScaling={false} style={[styles.reviewer, textShadow, { color: ink.primary, fontSize: width * 0.044 }]} numberOfLines={1}>
              {`— ${review.reviewerName}`}
            </Text>
            <Text allowFontScaling={false} style={[styles.bookMeta, textShadow, { color: ink.secondary, fontSize: width * 0.04 }]} numberOfLines={2}>
              {review.bookTitle}
              {review.author ? ` · ${review.author}` : ''}
            </Text>
          </View>
        </View>

        {/* Centred on the same axis as everything above it. `inner` takes the
            remaining height, so this sits on the bottom padding line. */}
        <CardWordmark cardWidth={width} color={textColor} style={styles.mark} />
      </View>
    );
  }
);
ReviewShareCanvas.displayName = 'ReviewShareCanvas';

function StarRow({ rating, size }: { rating: number; size: number }) {
  return (
    <View style={[styles.starRow, { gap: size * 0.14 }]} accessibilityLabel={`Rated ${rating} of 5`}>
      {[1, 2, 3, 4, 5].map((i) => {
        const name = rating >= i ? 'star' : rating >= i - 0.5 ? 'star-half' : 'star-outline';
        const lit = rating >= i - 0.5;
        return (
          <Ionicons
            key={i}
            name={name as keyof typeof Ionicons.glyphMap}
            size={size}
            color={lit ? PALETTE.gold : 'rgba(255,197,61,0.35)'}
            style={starShadow}
          />
        );
      })}
    </View>
  );
}

const starShadow = {
  textShadowColor: 'rgba(0,0,0,0.5)',
  textShadowOffset: { width: 0, height: 1 },
  textShadowRadius: 5,
} as const;

const styles = StyleSheet.create({
  card: { borderRadius: RADIUS.md, overflow: 'hidden' },
  darkBg: { backgroundColor: '#241E19' },
  transparentBg: { backgroundColor: 'transparent' },
  glow: {
    position: 'absolute', top: '20%', left: '15%', right: '15%', height: '50%',
    borderRadius: RADIUS.md, backgroundColor: 'rgba(255,61,31,0.10)',
  },
  inner: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  mark: { alignSelf: 'center' },
  coverWrap: {
    borderRadius: RADIUS.md,
    shadowColor: '#000000', shadowOpacity: 0.45, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
  starRow: { flexDirection: 'row', alignItems: 'center' },
  quote: { fontFamily: FONTS.uiMedium, textAlign: 'center' },
  attribution: { alignItems: 'center', gap: 4 },
  reviewer: { fontFamily: FONTS.uiBold, textAlign: 'center' },
  bookMeta: { fontFamily: FONTS.mono, textAlign: 'center', letterSpacing: 0.3 },
});
