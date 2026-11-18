import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BadgeMedallion } from '@/components/badges/BadgeMedallion';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, FONT_SIZE, PALETTE } from '@/theme/tokens';
import { Badge } from '@/services/types';
import { ProgressBar } from '@/components/shared/ProgressBar';

interface BadgeGridProps {
  badges: Badge[];
  onPress?: (badge: Badge) => void;
}

// Achievement medallions (blueprint Stats). Earned badges are painted
// (components/badges); unearned ones are silhouettes with a progress bar toward
// their threshold.
export function BadgeGrid({ badges, onPress }: BadgeGridProps) {
  return (
    <View style={styles.grid}>
      {badges.map((b) => (
        <BadgeCell key={b.id} badge={b} onPress={onPress} />
      ))}
    </View>
  );
}

function BadgeCell({ badge, onPress }: { badge: Badge; onPress?: (b: Badge) => void }) {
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
        <Text style={[styles.status, { color: t.gold }]}>EARNED</Text>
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


const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 18 },
  cell: { width: '30%', alignItems: 'center', gap: 6 },
  pressed: { opacity: 0.7 },
  name: { fontFamily: FONTS.uiBold, fontSize: FONT_SIZE.sm, textAlign: 'center' },
  status: { fontFamily: FONTS.monoMedium, fontSize: 11, letterSpacing: 0.5 },
  progress: { width: '90%', alignItems: 'center', gap: 3 },
  progressText: { fontFamily: FONTS.mono, fontSize: 11, fontVariant: ['tabular-nums'] },
});
