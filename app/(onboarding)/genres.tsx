import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS } from '@/theme/tokens';
import { MIN_GENRES, TOTAL_STEPS, useOnboardingStore } from '@/stores/onboardingStore';
import { OnboardingScaffold } from '@/components/onboarding/OnboardingScaffold';
import { PrimaryButton } from '@/components/shared/PrimaryButton';
import { GenreChip } from '@/components/onboarding/GenreChip';

// Specific genres only: "Fiction"/"Non-Fiction" sat beside their own subgenres
// (Fantasy, Biography…), which made a pick vaguer, not clearer.
const GENRES = [
  'Fantasy', 'Sci-Fi', 'Romance', 'Thriller',
  'Mystery', 'Literary Fiction', 'Historical', 'Horror', 'Spirituality',
  'Psychology', 'Self-Help', 'Biography', 'Philosophy', 'Poetry',
  'Business', 'Science', 'Young Adult', 'Classics',
];

// RULE 2: mirror the user's picks back in the subtitle so the selection feels
// seen ("You're into Fantasy & Sci-Fi…"). Requires ≥2 genres before continuing.
//
// Buffers to the store only — there is no account yet, and the whole funnel is
// flushed in one transaction at the account step.
export default function Genres() {
  const t = useTheme();
  const router = useRouter();
  const { genres, toggleGenre } = useOnboardingStore();

  // The reflection lives in the counter line, not the subtitle: a subtitle that
  // changed length on every tap moved the whole chip grid under the finger.
  const reflection = useMemo(() => mirrorBack(genres), [genres]);
  const canContinue = genres.length >= MIN_GENRES;

  return (
    <OnboardingScaffold
      step={2}
      totalSteps={TOTAL_STEPS}
      title="What do you love to read?"
      subtitle="Pick at least two. We'll tune your library and recommendations."
      scroll
      footer={
        <>
          <Text style={[styles.counter, { color: canContinue ? t.accentText : t.textSec }]} numberOfLines={1}>
            {reflection}
          </Text>
          <PrimaryButton
            label="Continue"
            onPress={() => router.push('/(onboarding)/goal' as Href)}
            disabled={!canContinue}
          />
        </>
      }
    >
      <View style={styles.grid}>
        {GENRES.map((g) => (
          <GenreChip
            key={g}
            label={g}
            selected={genres.includes(g)}
            onToggle={() => toggleGenre(g)}
          />
        ))}
      </View>
    </OnboardingScaffold>
  );
}

function mirrorBack(genres: string[]): string {
  if (genres.length === 0) return 'Pick 2 to continue';
  if (genres.length === 1) return `${genres[0]} · pick 1 more`;
  if (genres.length === 2) return `${genres[0]} & ${genres[1]}`;
  return `${genres[0]}, ${genres[1]} & ${genres.length - 2} more`;
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 24, paddingTop: 8 },
  counter: { fontFamily: FONTS.uiMedium, fontSize: 13, textAlign: 'center' },
  // (one line, truncated, so the footer never changes height either)
});
