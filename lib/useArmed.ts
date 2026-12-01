import { useEffect, useState } from 'react';

/**
 * Props for a block of controls that fades in late (celebration footers): until
 * `ms` has passed it ignores touches and is hidden from screen readers, so a
 * button nobody can see yet cannot act. Streak-broken's invisible RESTORE once
 * spent a restore on a tap aimed at where the previous screen's Finish had been.
 * Arm it when the fade is mostly done (delay + about half the fade), not at the
 * start. Reduced motion shows everything at once, so it arms immediately.
 */
export function useArmed(ms: number, reduce: boolean) {
  const [armed, setArmed] = useState(reduce);
  useEffect(() => {
    if (reduce) return setArmed(true);
    const id = setTimeout(() => setArmed(true), ms);
    return () => clearTimeout(id);
  }, [ms, reduce]);
  return {
    pointerEvents: armed ? ('auto' as const) : ('none' as const),
    accessibilityElementsHidden: !armed,
    importantForAccessibility: armed ? ('auto' as const) : ('no-hide-descendants' as const),
  };
}
