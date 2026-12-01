import { useEffect, useRef } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View, Pressable } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,  withTiming,
  useReducedMotion,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '@/components/shared/AppIcon';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, BORDER_WIDTH_THICK, SHADOW, RADIUS, INK } from '@/theme/tokens';
import { glide, DURATION } from '@/theme/motion';
import { InsightType } from '@/services/types';

interface ReadingInsightCardProps {
  insight: { id: string; type: InsightType; text: string };
  onShare: (id: string) => void;
  onSave: (id: string) => void;
  onAutoDismiss: () => void;
  /** Distance from the screen bottom. Session-complete passes the height of its
   *  actions so the card docks ABOVE Finish/Share instead of covering them. */
  bottom?: number;
}

const CARD_H = 200;
const AUTO_MS = 6000;

// Each insight type owns a distinct hue, harmonised to the Paper & Ink palette
// (warm, cozy, still legible as an accent border + text on the card).
const TYPE_COLOR: Record<InsightType, string> = {
  TIME_OF_DAY: '#F2913F',    // amber
  PACE_TREND: '#F0764F',     // coral
  GENRE_SPEED: '#D99A2B',    // marigold
  CONSISTENCY: '#6E9A5E',    // sage
  PAGE_MILESTONE: '#9A7BD6', // lilac
  BEST_SESSION: '#D9730F',   // deep amber
  BOOK_PACE: '#4E9E93',      // dusty teal
};

// Variable-reward reveal (blueprint 4A/6). Slides up from the bottom over the
// celebration, lingers 6s, then auto-dismisses. Swipe up = save, swipe down =
// dismiss early, tap Share = open composer. Accent border keyed to insight type.
export function ReadingInsightCard({ insight, onShare, onSave, onAutoDismiss, bottom = 24 }: ReadingInsightCardProps) {
  const t = useTheme();
  const reduceMotion = useReducedMotion();
  const accent = TYPE_COLOR[insight.type] ?? t.accent;

  const translateY = useSharedValue(reduceMotion ? 0 : CARD_H + bottom + 40);
  const dismissed = useRef(false);
  const autoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismiss = (saved: boolean) => {
    if (dismissed.current) return;
    dismissed.current = true;
    if (autoTimer.current) clearTimeout(autoTimer.current);
    if (saved) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      onSave(insight.id);
    }
    translateY.value = withTiming(CARD_H + bottom + 60, { duration: 280 }, () => {
      runOnJS(onAutoDismiss)();
    });
  };

  // The 6s auto-dismiss pauses while a finger is on the card (it used to fire
  // mid-drag and fight it) and is skipped entirely for screen-reader users, who
  // get the text announced instead; 6s is not enough to reach and read it.
  const screenReader = useRef(false);
  const stopTimer = () => {
    if (autoTimer.current) clearTimeout(autoTimer.current);
    autoTimer.current = null;
  };
  const startTimer = () => {
    stopTimer();
    if (dismissed.current || screenReader.current) return;
    autoTimer.current = setTimeout(() => dismiss(false), AUTO_MS);
  };

  useEffect(() => {
    translateY.value = glide(0, DURATION.base);
    AccessibilityInfo.isScreenReaderEnabled().then((on) => {
      screenReader.current = on;
      if (on) AccessibilityInfo.announceForAccessibility(insight.text);
      startTimer();
    });
    return stopTimer;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pan = Gesture.Pan()
    .onBegin(() => {
      runOnJS(stopTimer)();
    })
    .onUpdate((e) => {
      if (e.translationY < 0) translateY.value = e.translationY * 0.5; // resist upward
      else translateY.value = e.translationY;
    })
    .onEnd((e) => {
      // Distance OR a quick flick: a fast swipe shouldn't have to travel far.
      if (e.translationY < -50 || e.velocityY < -500) {
        runOnJS(dismiss)(true); // swipe up → save
      } else if (e.translationY > 60 || e.velocityY > 500) {
        runOnJS(dismiss)(false); // swipe down → dismiss
      } else {
        translateY.value = glide(0, DURATION.base);
      }
    })
    .onFinalize(() => {
      runOnJS(startTimer)(); // no-op once dismissed
    });

  const cardStyle = useAnimatedStyle(() => ({ transform: [{ translateY: translateY.value }] }));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        style={[
          styles.card,
          { bottom },
          cardStyle,
          { backgroundColor: t.bgSec, borderColor: accent },
        ]}
        accessibilityRole="summary"
        accessibilityLabel={`Reading insight: ${insight.text}. Double-tap to share.`}
      >
        <View style={styles.grabber}>
          <View style={[styles.grabberBar, { backgroundColor: t.border }]} />
        </View>
        <View style={styles.header}>
          <AppIcon name="sparkles" tint="accent" size={16} />
          <Text style={[styles.headerText, { color: accent }]}>READING INSIGHT</Text>
        </View>
        <Text style={[styles.body, { color: t.text }]}>{insight.text}</Text>
        <View style={styles.actions}>
          <Text style={[styles.hint, { color: t.textTer }]}>SWIPE UP TO SAVE</Text>
          <Pressable
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onShare(insight.id);
            }}
            accessibilityRole="button"
            accessibilityLabel="Share this insight"
            style={[styles.shareBtn, { backgroundColor: accent, borderColor: t.border }]}
          >
            <Ionicons name="share-outline" size={16} color={INK} />
            <Text style={styles.shareText}>SHARE</Text>
          </Pressable>
        </View>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    left: 12,
    right: 12,
    minHeight: CARD_H,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH_THICK,
    padding: 18,
    gap: 10,
    ...SHADOW.card,
  },
  grabber: { alignItems: 'center', marginTop: -6, marginBottom: 2 },
  grabberBar: { width: 40, height: 4, borderRadius: RADIUS.md },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerText: { fontFamily: FONTS.monoBold, fontSize: 11, letterSpacing: 1.2 },
  body: { fontFamily: FONTS.displaySemiBold, fontSize: 22, lineHeight: 28, flex: 1 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  hint: { fontFamily: FONTS.mono, fontSize: 11, letterSpacing: 0.5 },
  shareBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 16, minHeight: 40, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH_THICK,
  },
  // Ink on the reward fill (house rule): white on coral/gold was 2.4-2.8:1.
  shareText: { fontFamily: FONTS.uiBold, fontSize: 14, color: INK, letterSpacing: 0.5 },
});
