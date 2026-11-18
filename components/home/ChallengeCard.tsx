import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '@/components/shared/AppIcon';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, BORDER_WIDTH, BORDER_WIDTH_THICK, SHADOW, RADIUS } from '@/theme/tokens';
import { ProgressBar } from '@/components/shared/ProgressBar';

export interface ChallengeCardProps {
  tone: 'coral' | 'gold' | 'ember' | 'lilac';
  icon: keyof typeof Ionicons.glyphMap;
  kicker: string;
  title: string;
  footer: string;
  progress?: number; // 0–1, omit for status-only cards
  onPress: () => void;
}

// A single challenge in the home carousel — a soft-brutalist block: flat fill,
// thick ink border, hard offset shadow, rounded icon chip. Each tone owns a
// reward colour so the carousel reads as a palette: coral action · gold XP/goal ·
// ember streak · lilac milestone.
export function ChallengeCard({ tone, icon, kicker, title, footer, progress, onPress }: ChallengeCardProps) {
  const t = useTheme();
  // `art` is the tone under the name the icon registry uses — the card's hue and
  // its icon's hue are the same decision, so they can't drift apart.
  // Lilac is the exception: no glyph is painted in lilac except speedometer, so a
  // lilac `art` fell through to a vector ribbon beside painted siblings. Ink art
  // (ribbon/flash/trophy all exist in ink) keeps the carousel one drawing style.
  const TONE = {
    coral: { color: t.accentText, soft: t.accentMuted, art: 'accent' },
    gold: { color: t.gold, soft: t.goldMuted, art: 'gold' },
    ember: { color: t.ember, soft: t.emberMuted, art: 'ember' },
    lilac: { color: t.level, soft: t.levelMuted, art: 'ink' },
  } as const;
  const { color, soft, art } = TONE[tone];

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${kicker}: ${title}`}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: t.bgSec, borderColor: t.border },
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.top}>
        <View style={[styles.iconChip, { backgroundColor: soft, borderColor: t.border }]}>
          <AppIcon name={icon} tint={art} size={18} color={color} />
        </View>
        <Text style={[styles.kicker, { color }]}>{kicker.toUpperCase()}</Text>
      </View>

      <Text style={[styles.title, { color: t.text }]} numberOfLines={2}>
        {title}
      </Text>

      <View style={styles.bottom}>
        {progress !== undefined ? <ProgressBar value={progress} max={1} height={8} accent={color} animateOnMount={false} /> : null}
        <Text style={[styles.footer, { color: t.textSec }]} numberOfLines={1}>
          {footer}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    width: 246,
    minHeight: 158,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH_THICK,
    padding: 16,
    justifyContent: 'space-between',
    ...SHADOW.card,
  },
  pressed: { transform: [{ translateX: 2 }, { translateY: 2 }] },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconChip: { width: 36, height: 36, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center' },
  kicker: { fontFamily: FONTS.monoBold, fontSize: 11, letterSpacing: 1 },
  title: { fontFamily: FONTS.uiBold, fontSize: 17, lineHeight: 22, marginTop: 12 },
  bottom: { gap: 8, marginTop: 14 },
  footer: { fontFamily: FONTS.mono, fontSize: 11, letterSpacing: 0.3 },
});
