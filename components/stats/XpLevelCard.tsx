import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, FONT_SIZE, PALETTE } from '@/theme/tokens';
import { LevelName } from '@/services/types';
import { Card } from '@/components/shared/Card';
import { ProgressBar } from '@/components/shared/ProgressBar';
import { LevelNameBadge } from '@/components/shared/LevelNameBadge';

interface XpLevelCardProps {
  levelName: LevelName | string;
  level: number;
  totalXp: number;
  prevLevelXp: number;
  xpToNextLevel: number; // absolute total XP at which the next level unlocks
  /** Off where the screen already shows the LevelNameBadge (Profile's identity row). */
  showLevelName?: boolean;
}

// Identity + XP progress (blueprint #5). The level name is read-only identity;
// the bar shows progress within the current level toward the next.
export function XpLevelCard({ levelName, level, totalXp, prevLevelXp, xpToNextLevel, showLevelName = true }: XpLevelCardProps) {
  const t = useTheme();
  const span = Math.max(1, xpToNextLevel - prevLevelXp);
  const into = Math.max(0, totalXp - prevLevelXp);
  const remaining = Math.max(0, xpToNextLevel - totalXp);

  return (
    <Card glow padded style={styles.card}>
      <View style={styles.head}>
        {showLevelName ? <LevelNameBadge levelName={levelName} context="home" /> : null}
        <Text style={[styles.level, { color: t.textSec }]}>LEVEL {level}</Text>
      </View>

      <Text style={[styles.xp, { color: t.text }]}>
        {totalXp.toLocaleString()}
        <Text style={[styles.xpUnit, { color: t.textSec }]}> XP</Text>
      </Text>

      <ProgressBar value={into} max={span} height={10} accent={PALETTE.gold} />
      <Text style={[styles.caption, { color: t.textSec }]}>
        {remaining.toLocaleString()} XP TO LEVEL {level + 1}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  level: { fontFamily: FONTS.monoBold, fontSize: FONT_SIZE.sm, letterSpacing: 0.5 },
  xp: { fontFamily: FONTS.monoBold, fontSize: 34, fontVariant: ['tabular-nums'] },
  xpUnit: { fontFamily: FONTS.monoMedium, fontSize: FONT_SIZE.lg },
  caption: { fontFamily: FONTS.mono, fontSize: FONT_SIZE.sm, letterSpacing: 0.3 },
});
