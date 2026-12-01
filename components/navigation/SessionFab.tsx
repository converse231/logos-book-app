import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useApi } from '@/services/ApiContext';
import { useTheme } from '@/theme/ThemeContext';
import { BORDER_WIDTH_THICK, RADIUS } from '@/theme/tokens';
import { PressBlock } from '@/components/shared/PressBlock';
import { useTourTarget } from '@/components/tour/TourProvider';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { FAB_RISE, TAB_BAR_HEIGHT, tabBarBottom } from '@/theme/layout';
import { BAR_SCALE, fabDock } from '@/components/navigation/fabDock';

/** The active book as Home last saw it (undefined = Home hasn't loaded yet). */
let activeBookHint: string | null | undefined;
export const setActiveBookHint = (id: string | null) => {
  activeBookHint = id;
};

// Raised center action on the tab bar (Strava / Duolingo pattern): the core
// habit — start a reading session — is one tap from anywhere in the app. Floats
// above the tab bar's centre line; with the active book it deep-links straight
// into the tracker (which now opens on a confirmation screen, never auto-start),
// otherwise routes to the library to pick one. Uses the shared PressBlock so it
// presses into its hard shadow exactly like every other block button.
export function SessionFab() {
  const router = useRouter();
  const api = useApi();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(false);
  const tour = useTourTarget('record', 14);
  const dockStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: fabDock.value * DOCK_DROP },
      { scale: 1 - fabDock.value * (1 - DOCK_SCALE) },
    ],
  }));

  const go = (activeId: string | null) =>
    router.push((activeId ? `/session/${activeId}` : '/(tabs)/library') as Href);

  const onPress = async () => {
    if (loading) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    // Home already knows the active book; go now instead of waiting on a round
    // trip. A stale hint is harmless: the tracker opens on its own shelf picker.
    if (activeBookHint !== undefined) return go(activeBookHint);
    setLoading(true);
    try {
      const home = await api.getHomeData();
      go(home.activeBook?.id ?? null);
    } catch (e) {
      console.warn('SessionFab: getHomeData failed, opening Library', e);
      go(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: tabBarBottom(insets.bottom) + TAB_BAR_HEIGHT + FAB_RISE - FAB_SIZE }]}>
      {/* Raised, the FAB's centre is DOCK_DROP above the bar's centre; docked, it
          drops onto it and shrinks to fit inside the bar's border. Wrapper also
          lets the tour measure where the FAB is. */}
      <Animated.View ref={tour.ref} onLayout={tour.onLayout} collapsable={false} style={dockStyle}>
      <PressBlock
        onPress={onPress}
        haptic="none"
        accessibilityLabel="Start a reading session"
        hitSlop={10}
        style={[styles.fab, { backgroundColor: t.accent, borderColor: t.border }]}
      >
        {loading ? (
          <ActivityIndicator color={t.onAccent} />
        ) : (
          <Ionicons name="play" size={26} color={t.onAccent} style={styles.glyph} />
        )}
      </PressBlock>
      </Animated.View>
    </View>
  );
}

const FAB_SIZE = 62;
/** Raised centre minus the SHRUNK bar's centre (it scales from its bottom edge). */
const DOCK_DROP = TAB_BAR_HEIGHT + FAB_RISE - FAB_SIZE / 2 - (TAB_BAR_HEIGHT * BAR_SCALE) / 2;
/** Docked size: 46dp inside the full bar's 60dp between borders, shrunk with it. */
const DOCK_SCALE = (46 * BAR_SCALE) / FAB_SIZE;

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  fab: {
    width: FAB_SIZE,
    height: FAB_SIZE,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH_THICK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // play glyph reads optically centred when nudged right a hair
  glyph: { marginLeft: 3 },
});
