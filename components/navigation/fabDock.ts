import { useCallback, useRef } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { makeMutable, useReducedMotion, withTiming } from 'react-native-reanimated';
import { EASE } from '@/theme/motion';

/**
 * Where the record FAB sits: 0 = raised above the tab bar, 1 = docked inside it.
 * Shared by every tab screen (one FAB, many scrollers), so it lives at module
 * level rather than in a context.
 */
export const fabDock = makeMutable(0);

/** How small the tab bar gets while docked (scaled from its bottom edge, IG-style). */
export const BAR_SCALE = 0.84;
let target = 0;

function setDock(to: 0 | 1, reduce: boolean) {
  if (to === target) return;
  target = to;
  // The bar and FAB MOVE on screen (shrink, drop), so ease-in-out, not the house
  // ease-out: ease-out's fast front made a 200ms shrink read as a snap. No
  // spring either; this runs on every scroll reversal and must not ring.
  fabDock.value = reduce
    ? to
    : withTiming(to, { duration: to === 0 ? 420 : 380, easing: EASE.inOut });
}

/**
 * Spread onto a tab screen's main scroller: scrolling down docks the FAB in the
 * bar, scrolling up (or reaching the top) pops it back out. Focusing a screen
 * pops it out too, so a tab never opens with the button hidden.
 */
export function useFabScroll() {
  const reduce = useReducedMotion();
  const lastY = useRef(0);
  useFocusEffect(
    useCallback(() => {
      setDock(0, reduce);
    }, [reduce])
  );
  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = e.nativeEvent.contentOffset.y;
      const dy = y - lastY.current;
      lastY.current = y;
      if (y < 40) setDock(0, reduce);
      else if (dy > 6) setDock(1, reduce);
      else if (dy < -6) setDock(0, reduce);
    },
    [reduce]
  );
  return { onScroll, scrollEventThrottle: 16 } as const;
}
