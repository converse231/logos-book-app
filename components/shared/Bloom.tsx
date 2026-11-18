import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';

/**
 * A celebration flash: warm light with a radial falloff and no edge anywhere.
 *
 * Replaces a flat #FFF6E2 disc at 92% opacity, which read as a hard white plate
 * switched on and off rather than as light. Size the parent LARGER than whatever
 * it lights, so the falloff reaches zero before any edge; animate the parent's
 * opacity and scale (grow as it fades) to make it bloom.
 */
export function Bloom({ tint = '#F3C24C' }: { tint?: string }) {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 100 100">
      <Defs>
        <RadialGradient id="bloom" cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor="#FFF3DC" stopOpacity="0.95" />
          <Stop offset="0.3" stopColor="#FFE3B0" stopOpacity="0.55" />
          <Stop offset="0.65" stopColor={tint} stopOpacity="0.14" />
          <Stop offset="1" stopColor={tint} stopOpacity="0" />
        </RadialGradient>
      </Defs>
      <Circle cx="50" cy="50" r="50" fill="url(#bloom)" />
    </Svg>
  );
}
