import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, INK, PALETTE, BORDER_WIDTH, BORDER_WIDTH_THICK, RADIUS } from '@/theme/tokens';

// "Mark as finished", offered once the page is near the end (nearTheEnd). Short of
// the listed length it says what finishing will do: that page becomes the end.
export function FinishToggle({
  checked,
  onToggle,
  endPage,
  maxPage,
}: {
  checked: boolean;
  onToggle: () => void;
  endPage: number;
  maxPage: number;
}) {
  const t = useTheme();
  const early = endPage < maxPage;
  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync();
        onToggle();
      }}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel="Mark this book as finished"
      style={[styles.row, { backgroundColor: checked ? t.accentMuted : t.bgSec, borderColor: t.border }]}
    >
      <View style={[styles.checkbox, { borderColor: t.border, backgroundColor: checked ? t.accent : 'transparent' }]}>
        {checked ? <Ionicons name="checkmark" size={14} color={PALETTE.onAccent} /> : null}
      </View>
      <View style={styles.copy}>
        <Text style={[styles.title, { color: t.text }]}>Mark as finished</Text>
        <Text style={[styles.sub, { color: t.textSec }]}>
          {early
            ? `The rest is extras? Page ${endPage} will count as the end of this book.`
            : 'You’re on the last page. Move it to your finished shelf.'}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, padding: 13,
    borderWidth: BORDER_WIDTH_THICK, borderRadius: RADIUS.md, marginTop: 4,
    boxShadow: `3px 3px 0px ${INK}`,
  },
  checkbox: { width: 22, height: 22, borderRadius: 7, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1 },
  title: { fontFamily: FONTS.uiBold, fontSize: 14 },
  sub: { fontFamily: FONTS.uiRegular, fontSize: 12, lineHeight: 16, marginTop: 2 },
});
