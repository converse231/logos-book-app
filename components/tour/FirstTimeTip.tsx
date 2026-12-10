import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { BORDER_WIDTH_THICK, FONTS, INK, NO_FONT_PAD, PALETTE, RADIUS } from '@/theme/tokens';
import { TIPS, hasSeenTip, markTipSeen, type TipId } from '@/lib/tips';
import { PressBlock } from '@/components/shared/PressBlock';
import { Q } from '@/components/shared/Q';

/**
 * A screen's first-visit guide: a short sheet with Q, a title and a few points,
 * shown once (lib/tips.ts remembers). Drop `<FirstTimeTip id="…" />` anywhere in
 * the screen; it renders nothing after the first time.
 *
 * A sheet rather than an inline card so it fits every screen the same way,
 * including the painted ones (collection, jar) where a themed card would sit
 * badly. `delay` lets the screen's own entrance finish first.
 */
export function FirstTimeTip({ id, delay = 600 }: { id: Exclude<TipId, 'reader'>; delay?: number }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [show, setShow] = useState(false);

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(async () => {
      if (alive && !(await hasSeenTip(id))) setShow(true);
    }, delay);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [id, delay]);

  const done = () => {
    Haptics.selectionAsync();
    setShow(false);
    markTipSeen(id);
  };

  const tip = TIPS[id];
  return (
    <Modal visible={show} transparent animationType="fade" onRequestClose={done} statusBarTranslucent>
      <View style={styles.root}>
        {/* Scrim as a SIBLING of the sheet, so VoiceOver reaches what's inside. */}
        <Pressable accessible={false} style={[StyleSheet.absoluteFill, { backgroundColor: t.scrim }]} onPress={done} />
        <View
          accessibilityViewIsModal
          style={[styles.sheet, { backgroundColor: t.bgSec, borderColor: t.border, paddingBottom: insets.bottom + 20 }]}
        >
          <Q expression={tip.q} size={104} animated={false} decorative />
          <Text style={[styles.title, { color: t.text }]} accessibilityRole="header">{tip.title}</Text>
          {/* Scrolls at large text sizes instead of pushing the title off-screen. */}
          <ScrollView style={styles.pointsScroll} contentContainerStyle={styles.points} bounces={false}>
            {tip.points.map((p) => (
              <View key={p} style={styles.point}>
                <View style={[styles.dot, { backgroundColor: t.accent }]} />
                <Text style={[styles.pointText, { color: t.textSec }]}>{p}</Text>
              </View>
            ))}
          </ScrollView>
          <PressBlock
            emphasis="primary"
            onPress={done}
            accessibilityLabel="Got it"
            radius={RADIUS.md}
            containerStyle={styles.btnWrap}
            style={[styles.btn, { backgroundColor: t.accent, borderColor: INK }]}
          >
            <Text style={styles.btnText}>GOT IT</Text>
          </PressBlock>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    alignItems: 'center', maxHeight: '92%',
    // Uniform border + top-only radii, as SheetScaffold explains: a top-only
    // border with a radius draws a thick cap, and the bottom corners sat rounded
    // at the screen edge.
    borderWidth: BORDER_WIDTH_THICK, borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl,
    marginBottom: -BORDER_WIDTH_THICK, // the bottom rule sits off-screen
    paddingHorizontal: 22, paddingTop: 14,
  },
  title: { fontFamily: FONTS.serifBold, fontSize: 23, textAlign: 'center', marginTop: 4, ...NO_FONT_PAD },
  pointsScroll: { alignSelf: 'stretch', flexGrow: 0, flexShrink: 1, marginTop: 14, marginBottom: 20 },
  points: { gap: 10 },
  point: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 8 },
  pointText: { flex: 1, fontFamily: FONTS.uiRegular, fontSize: 14.5, lineHeight: 21 },
  btnWrap: { alignSelf: 'stretch' },
  btn: {
    minHeight: 54, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16,
    borderWidth: BORDER_WIDTH_THICK, borderRadius: RADIUS.md,
  },
  btnText: { fontFamily: FONTS.uiBold, fontSize: 15, letterSpacing: 1, color: PALETTE.onAccent, ...NO_FONT_PAD },
});
