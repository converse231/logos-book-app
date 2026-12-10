import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, useReducedMotion } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { FONTS, PALETTE, RADIUS } from '@/theme/tokens';
import { DURATION, EASE } from '@/theme/motion';
import { Q } from '@/components/shared/Q';
import { readerSteps } from '@/lib/tips';
import { HIGHLIGHT_COLORS, type PanelTheme } from '@/components/reader/ReaderPanels';

// "How reading works": the reader's first-open guide, drawn over the real page
// in the reading theme. Shown once (lib/tips.ts, id 'reader') before "Track this
// read?", which its last step explains; replayable from the Aa panel.
//
// The tap zones in step one are the page's own (scripts/reader/page.js: the
// outer 30% on each side turns, the middle toggles the menus). Change them
// there, change them here.
const EDGE = '30%';
const ZONE_INK = '#FCF8ED';

export function ReaderGuide({ theme, isPdf, bottom, onDone }: {
  theme: PanelTheme & { dark: boolean };
  isPdf: boolean;
  /** Bottom safe-area inset. */
  bottom: number;
  onDone: () => void;
}) {
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);

  const steps = readerSteps(isPdf);
  const last = step === steps.length - 1;
  const s = steps[step];

  const next = () => {
    Haptics.selectionAsync();
    if (last) onDone();
    else setStep(step + 1);
  };

  const fade = reduce ? undefined : FadeIn.duration(DURATION.base).easing(EASE.out);
  // Over the scrim, in every theme: cream reads on dimmed paper and on night.
  const line = ZONE_INK + '55';

  return (
    <Animated.View
      style={StyleSheet.absoluteFill}
      entering={fade}
      exiting={reduce ? undefined : FadeOut.duration(DURATION.quick)}
    >
      {/* Swallows touches so the page underneath doesn't turn mid-guide. */}
      <Pressable accessible={false} style={[StyleSheet.absoluteFill, { backgroundColor: theme.dark ? 'rgba(3,4,6,0.62)' : 'rgba(17,19,24,0.4)' }]} />

      {step === 0 ? (
        <View style={styles.zones} pointerEvents="none" importantForAccessibility="no-hide-descendants">
          <Zone width={EDGE} icon="chevron-back" label="BACK" border={{ borderRightWidth: 1, borderColor: line }} />
          <Zone flex icon="menu" label="MENUS" />
          <Zone width={EDGE} icon="chevron-forward" label="NEXT" border={{ borderLeftWidth: 1, borderColor: line }} />
        </View>
      ) : null}

      <View
        accessibilityViewIsModal
        style={[styles.card, { bottom: bottom + 24, backgroundColor: theme.chrome, borderColor: theme.fg + '33' }]}
      >
        <View style={styles.head}>
          <Q expression={s.q} size={56} animated={false} decorative />
          <View style={styles.headText}>
            <Text style={[styles.count, { color: theme.muted }]}>{step + 1} OF {steps.length}</Text>
            <Text style={[styles.title, { color: theme.fg }]} accessibilityRole="header">{s.title}</Text>
          </View>
        </View>

        {step === 1 ? <SelectionSample theme={theme} /> : null}
        {step === 2 ? <MenuSample theme={theme} isPdf={isPdf} /> : null}

        <Text style={[styles.body, { color: theme.muted }]}>{s.body}</Text>

        <View style={styles.row}>
          <View style={styles.dots}>
            {steps.map((x, i) => (
              <View key={x.title} style={[styles.dot, { backgroundColor: i === step ? theme.link : theme.fg + '33' }, i === step && { width: 16 }]} />
            ))}
          </View>
          {!last ? (
            <Pressable onPress={onDone} hitSlop={12} accessibilityRole="button" accessibilityLabel="Skip the guide">
              <Text style={[styles.skip, { color: theme.muted }]}>SKIP</Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={next}
            accessibilityRole="button"
            accessibilityLabel={last ? 'Start reading' : 'Next tip'}
            style={({ pressed }) => [styles.next, pressed && { opacity: 0.8 }]}
          >
            <Text style={styles.nextText}>{last ? 'Start reading' : 'Next'}</Text>
          </Pressable>
        </View>
      </View>
    </Animated.View>
  );
}

function Zone({ width, flex, icon, label, border }: {
  width?: `${number}%`; flex?: boolean; icon: keyof typeof Ionicons.glyphMap; label: string; border?: object;
}) {
  return (
    <View style={[styles.zone, flex ? { flex: 1 } : { width }, border]}>
      <Ionicons name={icon} size={26} color={ZONE_INK} />
      <Text style={[styles.zoneLabel, { color: ZONE_INK }]}>{label}</Text>
    </View>
  );
}

/** A still of the selection bar: what appears over selected text. */
function SelectionSample({ theme }: { theme: PanelTheme }) {
  return (
    <View style={styles.sample} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Text style={[styles.sampleText, { color: theme.fg }]}>
        It was the best of times,{' '}
        <Text style={{ backgroundColor: HIGHLIGHT_COLORS.yellow + '99' }}>it was the worst of times</Text>
      </Text>
      <View style={[styles.bar, { borderColor: theme.fg + '33', backgroundColor: theme.bg }]}>
        {Object.values(HIGHLIGHT_COLORS).map((c) => (
          <View key={c} style={[styles.swatch, { backgroundColor: c, borderColor: theme.fg + '55' }]} />
        ))}
        <View style={[styles.divider, { backgroundColor: theme.fg + '22' }]} />
        <Ionicons name="create-outline" size={18} color={theme.fg} />
        <Text style={[styles.barLabel, { color: theme.fg }]}>Note</Text>
        <Ionicons name="chatbox-ellipses-outline" size={18} color={theme.fg} />
        <Text style={[styles.barLabel, { color: theme.fg }]}>Quote</Text>
        <Ionicons name="copy-outline" size={18} color={theme.fg} />
      </View>
    </View>
  );
}

/** The menu buttons, labelled: the real ones are icon-only. */
function MenuSample({ theme, isPdf }: { theme: PanelTheme; isPdf: boolean }) {
  const items: [keyof typeof Ionicons.glyphMap, string][] = [
    ['bookmark-outline', 'Bookmark'],
    ['list', 'Contents'],
    ['text', isPdf ? 'Theme' : 'Type & theme'],
  ];
  return (
    <View style={styles.menu} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {items.map(([icon, label]) => (
        <View key={label} style={styles.menuItem}>
          <View style={[styles.round, { borderColor: theme.fg + '33' }]}>
            <Ionicons name={icon} size={20} color={theme.fg} />
          </View>
          <Text style={[styles.menuLabel, { color: theme.muted }]}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  zones: { ...StyleSheet.absoluteFill, flexDirection: 'row' },
  zone: { alignItems: 'center', justifyContent: 'center', gap: 6, paddingBottom: 220 },
  zoneLabel: { fontFamily: FONTS.monoBold, fontSize: 12, letterSpacing: 1.4 },

  card: {
    position: 'absolute', left: 16, right: 16,
    borderRadius: RADIUS.lg, borderWidth: 1, padding: 16, gap: 12,
    boxShadow: '0 8px 24px rgba(0,0,0,0.22)',
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headText: { flex: 1, gap: 2 },
  count: { fontFamily: FONTS.mono, fontSize: 11, letterSpacing: 1 },
  title: { fontFamily: FONTS.serifBold, fontSize: 20 },
  body: { fontFamily: FONTS.uiRegular, fontSize: 14.5, lineHeight: 21 },

  sample: { gap: 10 },
  sampleText: { fontFamily: FONTS.serif, fontSize: 16, lineHeight: 24 },
  bar: {
    flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start',
    borderWidth: 1, borderRadius: RADIUS.full, paddingHorizontal: 12, height: 44,
  },
  swatch: { width: 18, height: 18, borderRadius: 9, borderWidth: 1 },
  divider: { width: 1, height: 22 },
  barLabel: { fontFamily: FONTS.uiSemiBold, fontSize: 13, marginLeft: -4 },

  menu: { flexDirection: 'row', justifyContent: 'space-around' },
  menuItem: { alignItems: 'center', gap: 6 },
  round: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  menuLabel: { fontFamily: FONTS.uiMedium, fontSize: 12 },

  row: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 2 },
  dots: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  skip: { fontFamily: FONTS.monoBold, fontSize: 11, letterSpacing: 1.2 },
  next: {
    height: 42, paddingHorizontal: 18, borderRadius: RADIUS.md,
    backgroundColor: PALETTE.accent, borderColor: PALETTE.ink, borderWidth: 2,
    alignItems: 'center', justifyContent: 'center',
  },
  nextText: { fontFamily: FONTS.uiBold, fontSize: 15, color: PALETTE.onAccent },
});
