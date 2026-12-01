import { useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, BORDER_WIDTH, BORDER_WIDTH_THICK, RADIUS } from '@/theme/tokens';
import { CENTER_COLUMN, useIsWideScreen } from '@/theme/layout';
import { useKeyboardLift } from '@/components/shared/KeyboardLift';
import { DURATION, EASE, glide } from '@/theme/motion';

interface SheetScaffoldProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  /** Hide the default header (title + close) when a screen wants full control. */
  hideHeader?: boolean;
  /** Wrap the content in a ScrollView so long forms (e.g. a long review) stay
   *  fully reachable and scrollable above the keyboard. Leave off for sheets that
   *  manage their own list/scroll (add-book, filter-sort). */
  scroll?: boolean;
  /** Pinned under the (scrolling) body: the primary action stays on screen however
   *  tall the content gets, and rides above the keyboard with the sheet. */
  footer?: React.ReactNode;
}

// Bottom-sheet chrome shared by the library modals (add-book, review,
// filter-sort, goal-edit, feedback). A plain dimmed scrim (no blur) closes on tap.
// Keyboard avoidance is driven by Reanimated's useAnimatedKeyboard — the sheet is
// lifted by the live keyboard height on BOTH iOS and Android. This is the reliable
// cross-platform path in Expo Go: a plain KeyboardAvoidingView is a no-op on
// Android, and app.json's softwareKeyboardLayoutMode doesn't apply inside Expo Go
// (and never resizes a transparent modal window anyway). With `scroll`, content
// also scrolls inside the height-capped sheet so a long form never strands its
// submit button under the keyboard.
export function SheetScaffold({ title, onClose, children, hideHeader = false, scroll = false, footer }: SheetScaffoldProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const wide = useIsWideScreen();

  // One value drives the sheet's position: in from below on mount, out the same
  // way on close (faster than it came in), and 1:1 with the finger while the
  // handle/header is dragged. The scrim fades with it. Closing used to leave via
  // the route's fade, so the sheet dissolved in place instead of going back down,
  // and the grab handle did nothing when grabbed.
  const { height: screenH } = useWindowDimensions();
  const sheetH = useRef(screenH);
  const y = useSharedValue(reduce ? 0 : screenH);
  const closing = useRef(false);
  useEffect(() => {
    if (!reduce) y.value = glide(0, DURATION.base);
  }, [reduce, y]);

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    if (reduce) return onClose();
    y.value = withTiming(sheetH.current + insets.bottom, { duration: 220, easing: EASE.inOut }, (done) => {
      if (done) runOnJS(onClose)();
    });
  };

  const pan = Gesture.Pan()
    .onUpdate((e) => {
      // Down tracks the finger; up resists (friction, not a wall).
      y.value = e.translationY > 0 ? e.translationY : e.translationY * 0.2;
    })
    .onEnd((e) => {
      if (e.translationY > sheetH.current * 0.3 || e.velocityY > 500) runOnJS(close)();
      else y.value = glide(0, DURATION.release);
    });

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: Math.max(y.value, -40) }] }));
  const scrimStyle = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(1, Math.max(0, y.value) / Math.max(1, sheetH.current)),
  }));

  // Lift the whole (flex-end) sheet by the keyboard height. Padding on the root
  // pushes the anchored sheet up without disturbing the full-screen scrim.
  const liftStyle = useKeyboardLift();

  const body = scroll ? (
    <ScrollView
      style={styles.scrollBody}
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  ) : (
    children
  );

  return (
    <Animated.View style={[styles.root, liftStyle]}>
      <Animated.View style={[StyleSheet.absoluteFill, scrimStyle]}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: t.scrim }]}
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={close}
        />
      </Animated.View>
      <Animated.View
        onLayout={(e) => {
          sheetH.current = e.nativeEvent.layout.height;
        }}
        style={[
          styles.sheet,
          { backgroundColor: t.bgSec, borderColor: t.border, paddingBottom: insets.bottom + 16 },
          // Tablet: a full-width sheet spanning 1024dp reads as a broken phone
          // layout. Clamp it to the reading column and lift it off the bottom edge
          // as a fully-bordered floating card — the safe-area inset moves from
          // padding to margin so the internal spacing stays as designed.
          wide && [styles.sheetWide, { paddingBottom: 16, marginBottom: insets.bottom + 20 }],
          sheetStyle,
        ]}
      >
        {/* The grab zone: handle + header drag the sheet down to dismiss. */}
        <GestureDetector gesture={pan}>
        <View>
        <View style={[styles.handle, { backgroundColor: t.bgTer }]} />
        {!hideHeader ? (
          <View style={styles.header}>
            <Text style={[styles.title, { color: t.text }]}>{title}</Text>
            <Pressable
              onPress={close}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={[styles.closeBtn, { backgroundColor: t.bgTer, borderColor: t.border }]}
            >
              <Ionicons name="close" size={20} color={t.text} />
            </Pressable>
          </View>
        ) : null}
        </View>
        </GestureDetector>
        {body}
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: RADIUS.xl,
    borderTopRightRadius: RADIUS.xl,
    // Uniform borderWidth on purpose. A per-side border (borderTopWidth alone)
    // combined with a corner radius drops RN onto its path-drawing border
    // renderer, which paints the corner arcs into the top edge — that's the
    // thick black cap that appeared above every sheet. One width all round
    // keeps the fast, correct path; the side rules read as the same ink frame
    // every other surface has, and the bottom edge sits off-screen.
    borderWidth: BORDER_WIDTH_THICK,
    paddingHorizontal: 20,
    paddingTop: 10,
    maxHeight: '92%',
  },
  sheetWide: {
    ...CENTER_COLUMN,
    borderRadius: RADIUS.xl,
    borderWidth: BORDER_WIDTH_THICK,
    maxHeight: '86%',
  },
  // flexShrink lets the ScrollView collapse (and scroll) once the sheet hits its
  // maxHeight, instead of pushing the submit button off the bottom.
  scrollBody: { flexShrink: 1 },
  // (No shadow slack needed here any more — the buttons now carry their own.)
  scrollContent: {},
  footer: { paddingTop: 16 },
  handle: { alignSelf: 'center', width: 44, height: 4, borderRadius: RADIUS.md, marginBottom: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  title: { fontFamily: FONTS.uiBold, fontSize: 20, textTransform: 'uppercase', letterSpacing: 0.5 },
  closeBtn: { width: 34, height: 34, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center' },
});
