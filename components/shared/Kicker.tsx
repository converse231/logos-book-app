import type { ReactNode } from 'react';
import { StyleSheet, Text, type StyleProp, type TextStyle } from 'react-native';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS } from '@/theme/tokens';

interface KickerProps {
  children: ReactNode;
  /** Defaults to textSec. */
  color?: string;
  style?: StyleProp<TextStyle>;
}

// The small uppercase label that introduces a block ("READING ACTIVITY",
// "CURRENTLY READING"). One style, so the app stops mixing uiBold and monoBold
// kickers. Schibsted, not mono (2026-12-01): CLAUDE.md gives structural labels
// to Schibsted uppercase and keeps JetBrains Mono for data, and Home's card
// labels were already Schibsted. For a titled section use SectionHeader instead.
export function Kicker({ children, color, style }: KickerProps) {
  const t = useTheme();
  return <Text style={[styles.kicker, { color: color ?? t.textSec }, style]}>{children}</Text>;
}

const styles = StyleSheet.create({
  // ponytail: 11 has no FONT_SIZE step (xs 10 / sm 12); it is the size every kicker already uses.
  kicker: { fontFamily: FONTS.uiBold, fontSize: 11, letterSpacing: 1.2, textTransform: 'uppercase' },
});
