import { useEffect } from 'react';
import { Tabs } from 'expo-router';
import { BottomTabBar } from 'expo-router/js-tabs';
import { BAR_SCALE, fabDock } from '@/components/navigation/fabDock';
import { StyleSheet, View, useWindowDimensions, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  useReducedMotion,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/theme/ThemeContext';
import { BORDER_WIDTH_THICK, FONTS, RADIUS, hardShadow } from '@/theme/tokens';
import { glide } from '@/theme/motion';
import { CONTENT_MAX_WIDTH, TAB_BAR_HEIGHT, TAB_BAR_SIDE, tabBarBottom } from '@/theme/layout';
import { AppIcon } from '@/components/shared/AppIcon';
import { SessionFab } from '@/components/navigation/SessionFab';
import { TourProvider, useTourTarget } from '@/components/tour/TourProvider';
import type { TourTargetKey } from '@/lib/tour';

type IconName = keyof typeof Ionicons.glyphMap;

// Active state = accent glyph + a tinted pill that springs in behind it (state
// transition, reduced-motion gated). Filled glyph when focused, outline when not
// — never colour alone.
function TabIcon({
  name,
  focused,
  color,
  accentMuted,
  tourKey,
}: {
  name: IconName;
  focused: boolean;
  color: ColorValue;
  accentMuted: string;
  /** Set on the one tab the tour spotlights. */
  tourKey?: TourTargetKey;
}) {
  const reduce = useReducedMotion();
  // Always called (hooks can't be conditional); a null key registers nothing, so
  // the other four tabs don't all claim the same target.
  const tour = useTourTarget(tourKey ?? null, 14);
  const p = useSharedValue(focused ? 1 : 0);

  useEffect(() => {
    p.value = reduce
      ? focused
        ? 1
        : 0
      : focused
        ? glide(1, 160)
        : withTiming(0, { duration: 100 }); // the old pill leaves faster than the new one arrives
  }, [focused, reduce, p]);

  const pillStyle = useAnimatedStyle(() => ({
    opacity: p.value,
    transform: [{ scale: 0.82 + p.value * 0.18 }],
  }));

  return (
    <View style={styles.iconWrap} ref={tour.ref} onLayout={tour.onLayout} collapsable={false}>
      <Animated.View style={[styles.iconPill, pillStyle, { backgroundColor: accentMuted }]} />
      {/* AppIcon serves hand-drawn art where it exists and falls back to the font
          glyph otherwise, so the other ~90 Ionicons in the app are untouched. */}
      <AppIcon name={name} focused={focused} size={22} color={color} />
    </View>
  );
}

// Bottom tab bar: Home · Library · [Record] · Discover · More. The centre slot
// is a non-interactive spacer that reserves space for the raised gradient FAB
// (the core "record a session" action) so it never overlaps a real tab. Stats
// and Profile are kept routable (button hidden, see OFF_BAR) and surfaced from the More hub.
// The bar floats (theme/layout.ts: tabBarBottom), so its height is fixed.
const OFF_BAR = { tabBarButton: () => null, tabBarItemStyle: { display: 'none' as const } };

export default function TabsLayout() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  // Tablet: the bar keeps its full-bleed paper + top rule (it's chrome, it should
  // meet the edges), but the tab items are gathered into the same reading column
  // as the content above them — otherwise five items spread across 1024dp leave
  // the icons stranded miles from the centre FAB. Symmetric padding, so the
  // centre spacer (and therefore the FAB) stays exactly centred.
  const side = TAB_BAR_SIDE + Math.max(0, (width - CONTENT_MAX_WIDTH) / 2);
  const barStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - fabDock.value * (1 - BAR_SCALE) }],
  }));

  return (
    <TourProvider>
    <View style={styles.root}>
      <Tabs
        // The bar handles the home indicator itself (it floats above it), so the
        // navigator must not pad it again.
        safeAreaInsets={{ bottom: 0 }}
        // Back from an off-bar tab (Stats, Profile) returns to where the reader came
        // from (More, Home, Profile), not always to Home (the default "firstRoute").
        backBehavior="history"
        // Floating card: an absolute wrapper, so screens run underneath it (they
        // pad with useTabBarSpace). It shrinks from its bottom edge while the FAB
        // is docked (scrolling down) and grows back with it, like Instagram's.
        tabBar={(props) => (
          <Animated.View
            style={[styles.barWrap, { start: side, end: side, bottom: tabBarBottom(insets.bottom) }, barStyle]}
          >
            <BottomTabBar {...props} />
          </Animated.View>
        )}
        screenOptions={{
          headerShown: false,
          // Bordered and hard-shadowed like every other block.
          tabBarStyle: {
            height: TAB_BAR_HEIGHT,
            paddingTop: 8,
            paddingBottom: 6,
            paddingHorizontal: 4,
            backgroundColor: t.bgSec,
            borderWidth: BORDER_WIDTH_THICK,
            borderTopWidth: BORDER_WIDTH_THICK,
            borderColor: t.border,
            borderTopColor: t.border,
            borderRadius: RADIUS.xl,
            elevation: 0,
            ...hardShadow(t.shadow),
          },
          tabBarActiveTintColor: t.accentText,
          tabBarInactiveTintColor: t.textSec,
          // The bar is a fixed 66dp: past ~1.3x the labels clip (the icons carry it).
          tabBarAllowFontScaling: false,
          tabBarLabelStyle: { fontFamily: FONTS.monoMedium, fontSize: 11, letterSpacing: 0.4, textTransform: 'uppercase', marginTop: 2, includeFontPadding: false },
          tabBarItemStyle: { paddingTop: 0 },
        }}
      >
        <Tabs.Screen
          name="home"
          options={{
            title: 'Home',
            tabBarIcon: ({ focused, color }) => (
              <TabIcon name="home" focused={focused} color={color} accentMuted={t.accentMuted} />
            ),
          }}
        />
        <Tabs.Screen
          name="library"
          options={{
            title: 'Library',
            tabBarIcon: ({ focused, color }) => (
              <TabIcon name="library" focused={focused} color={color} accentMuted={t.accentMuted} tourKey="library" />
            ),
          }}
        />
        {/* Centre spacer — reserves the slot the floating FAB sits over. */}
        <Tabs.Screen
          name="record"
          options={{
            title: '',
            tabBarButton: () => <View style={styles.spacer} pointerEvents="none" />,
          }}
        />
        <Tabs.Screen
          name="discover"
          options={{
            title: 'Discover',
            tabBarIcon: ({ focused, color }) => (
              <TabIcon name="compass" focused={focused} color={color} accentMuted={t.accentMuted} />
            ),
          }}
        />
        <Tabs.Screen
          name="more"
          options={{
            title: 'More',
            tabBarIcon: ({ focused, color }) => (
              <TabIcon name="ellipsis-horizontal-circle" focused={focused} color={color} accentMuted={t.accentMuted} />
            ),
          }}
        />
        {/* Routable but off the bar — reached from the More hub. NOT `href: null`:
            since SDK 58, expo-router treats an href-null tab as hidden and, when one
            is focused, replaces it with the initial tab (useVisibleTabsWithRedirect),
            so Stats, Profile and Settings all bounced straight back to Home. Hiding
            only the button keeps the route "visible" to the router. */}
        <Tabs.Screen name="stats" options={OFF_BAR} />
        <Tabs.Screen name="profile" options={OFF_BAR} />
      </Tabs>

      <SessionFab />
    </View>
    </TourProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  iconWrap: { width: 52, height: 30, alignItems: 'center', justifyContent: 'center' },
  iconPill: { position: 'absolute', width: 52, height: 30, borderRadius: RADIUS.md },
  spacer: { flex: 1 },
  barWrap: { position: 'absolute', transformOrigin: 'bottom' },
});
