import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { BadgeMedallion } from '@/components/badges/BadgeMedallion';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, FONT_SIZE, PALETTE } from '@/theme/tokens';
import { Badge } from '@/services/types';
import { ProgressBar } from '@/components/shared/ProgressBar';

interface BadgeGridProps {
  badges: Badge[];
  onPress?: (badge: Badge) => void;
  /** Profile shows only earned badges, so "EARNED" under each is noise there. */
  hideEarned?: boolean;
}

/** Tap handler for a badge: what it's for and, if locked, how far along you are. */
export function explainBadge(b: Badge) {
  const progress = b.unlockedAt ? '' : `\n\nProgress: ${b.progressValue} of ${b.unlockThreshold}`;
  Alert.alert(b.name, `${b.description}${progress}`);
}

// Achievement medallions (blueprint Stats). Earned badges are painted
// (components/badges); unearned ones are silhouettes with a progress bar toward
// their threshold.
export function BadgeGrid({ badges, onPress, hideEarned = false }: BadgeGridProps) {
  return (
    <View style={styles.grid}>
      {badges.map((b) => (
        <BadgeCell key={b.id} badge={b} onPress={onPress} hideEarned={hideEarned} />
      ))}
      {/* space-between would split an incomplete last row to the edges; invisible
          cells fill it out so it sits left-aligned under the full rows. */}
      {Array.from({ length: (COLUMNS - (badges.length % COLUMNS)) % COLUMNS }, (_, i) => (
        <View key={`pad-${i}`} style={styles.cell} />
      ))}
    </View>
  );
}

function BadgeCell({ badge, onPress, hideEarned }: { badge: Badge; onPress?: (b: Badge) => void; hideEarned?: boolean }) {
  const t = useTheme();
  const unlocked = !!badge.unlockedAt;
  const ratio = badge.unlockThreshold > 0 ? Math.min(1, badge.progressValue / badge.unlockThreshold) : 0;

  return (
    <Pressable
      style={({ pressed }) => [styles.cell, pressed && onPress ? styles.pressed : null]}
      onPress={onPress ? () => onPress(badge) : undefined}
      accessibilityRole={onPress ? 'button' : 'image'}
      accessibilityLabel={`${badge.name}. ${unlocked ? 'Unlocked.' : `${badge.progressValue} of ${badge.unlockThreshold}.`}`}
    >
      {/* Painted: tier frame, subject, the number stamped on. Locked badges show
          the subject as an ink silhouette, like locked curios on the shelf. */}
      <BadgeMedallion badge={badge} size={74} locked={!unlocked} />

      <Text style={[styles.name, { color: unlocked ? t.text : t.textSec }]} numberOfLines={1}>
        {badge.name}
      </Text>

      {unlocked ? (
        hideEarned ? null : <Text style={[styles.status, { color: t.gold }]}>EARNED</Text>
      ) : ratio > 0 ? (
        <View style={styles.progress}>
          <ProgressBar value={ratio} max={1} height={6} accent={PALETTE.gold} animateOnMount={false} />
          <Text style={[styles.progressText, { color: t.textTer }]}>
            {badge.progressValue}/{badge.unlockThreshold}
          </Text>
        </View>
      ) : (
        <Text style={[styles.status, { color: t.textTer }]}>LOCKED</Text>
      )}
    </Pressable>
  );
}


const COLUMNS = 3; // matches cell width 30% below

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 18 },
  cell: { width: '30%', alignItems: 'center', gap: 6 },
  pressed: { opacity: 0.7 },
  name: { fontFamily: FONTS.uiBold, fontSize: FONT_SIZE.sm, textAlign: 'center' },
  status: { fontFamily: FONTS.monoMedium, fontSize: 11, letterSpacing: 0.5 },
  progress: { width: '90%', alignItems: 'center', gap: 3 },
  progressText: { fontFamily: FONTS.mono, fontSize: 11, fontVariant: ['tabular-nums'] },
});
