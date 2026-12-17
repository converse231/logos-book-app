import { useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View, useWindowDimensions, type HostInstance } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { useTheme } from '@/theme/ThemeContext';
import { BORDER_WIDTH, FONTS, NO_FONT_PAD, RADIUS, hardShadow } from '@/theme/tokens';

// One button for how the Library looks: grid, list, or the bookshelf. Three
// header buttons crowded "Add book"; this folds them into one that says what
// you are looking at now.

type View3 = 'grid' | 'list';
const MENU_W = 250;
const ICON = { grid: 'grid-outline', list: 'list-outline' } as const;

export function ViewMenu({ view, onView, onShelf }: { view: View3; onView: (v: View3) => void; onShelf: () => void }) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const { width } = useWindowDimensions();
  const btn = useRef<HostInstance>(null);
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);

  const open = () => {
    Haptics.selectionAsync();
    // Right-aligned under the button, but never past either screen edge.
    btn.current?.measureInWindow((x, y, w, h) =>
      setAt({ top: y + h + 8, left: Math.max(12, Math.min(x + w - MENU_W, width - MENU_W - 12)) })
    );
  };
  const pick = (fn: () => void) => {
    Haptics.selectionAsync();
    setAt(null);
    fn();
  };

  const Row = ({ icon, label, sub, on, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; sub: string; on?: boolean; onPress: () => void }) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="menuitem"
      accessibilityState={{ selected: !!on }}
      accessibilityLabel={`${label}. ${sub}`}
      style={({ pressed }) => [styles.row, on && { backgroundColor: t.accentMuted }, pressed && { backgroundColor: t.bgTer }]}
    >
      <View style={[styles.rowIcon, { borderColor: t.border, backgroundColor: t.bg }]}>
        <Ionicons name={icon} size={18} color={t.text} />
      </View>
      <View style={styles.rowText}>
        <Text style={[styles.rowLabel, { color: t.text }]}>{label}</Text>
        <Text style={[styles.rowSub, { color: t.textSec }]} numberOfLines={1}>{sub}</Text>
      </View>
      {on ? <Ionicons name="checkmark" size={18} color={t.accentText} /> : null}
    </Pressable>
  );

  return (
    <>
      <Pressable
        ref={btn}
        onPress={open}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`View: ${view}. Change how your library looks`}
        style={({ pressed }) => [styles.btn, { backgroundColor: t.bgSec, borderColor: t.border }, pressed && { opacity: 0.8 }]}
      >
        <Ionicons name={ICON[view]} size={19} color={t.text} />
        <Ionicons name="chevron-down" size={13} color={t.textSec} />
      </Pressable>

      <Modal visible={!!at} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => setAt(null)}>
        {/* The scrim is a sibling of the menu, never its parent. */}
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setAt(null)} accessibilityRole="button" accessibilityLabel="Close menu" />
        {at ? (
          <Animated.View
            entering={reduce ? undefined : FadeIn.duration(120)}
            style={[styles.menu, { top: at.top, left: at.left, backgroundColor: t.bgSec, borderColor: t.border }, hardShadow(t.shadow, 4)]}
            accessibilityRole="menu"
          >
            <Text style={[styles.head, { color: t.textSec }]}>VIEW</Text>
            <Row icon="grid-outline" label="Grid" sub="Covers, side by side" on={view === 'grid'} onPress={() => pick(() => onView('grid'))} />
            <Row icon="list-outline" label="List" sub="Titles with progress" on={view === 'list'} onPress={() => pick(() => onView('list'))} />
            <View style={[styles.rule, { backgroundColor: t.border }]} />
            <Row icon="library-outline" label="Bookshelf" sub="Your books in a bookcase" onPress={() => pick(onShelf)} />
          </Animated.View>
        ) : null}
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  btn: {
    flexDirection: 'row', alignItems: 'center', gap: 3, height: 42, paddingLeft: 11, paddingRight: 9,
    borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH,
  },
  menu: { position: 'absolute', width: MENU_W, borderWidth: BORDER_WIDTH, borderRadius: RADIUS.lg, padding: 6 },
  head: { fontFamily: FONTS.uiBold, fontSize: 11, letterSpacing: 0.9, paddingHorizontal: 10, paddingTop: 6, paddingBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 8, borderRadius: RADIUS.md },
  rowIcon: { width: 34, height: 34, borderRadius: 10, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1 },
  rowLabel: { fontFamily: FONTS.uiSemiBold, fontSize: 15, ...NO_FONT_PAD },
  rowSub: { fontFamily: FONTS.uiRegular, fontSize: 12.5, marginTop: 1 },
  rule: { height: 1, opacity: 0.25, marginVertical: 4, marginHorizontal: 8 },
});
