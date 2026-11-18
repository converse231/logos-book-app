import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '@/components/shared/AppIcon';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, BORDER_WIDTH, RADIUS } from '@/theme/tokens';
import { badgeLook } from '@/components/badges/badgeArt';
import type { Badge } from '@/services/types';

/**
 * A painted achievement: tier frame, subject inside it, the number stamped on.
 *
 * Locked badges draw the same subject as an ink SILHOUETTE in a faded frame, the
 * way locked curios do on the shelf: you can see the shape of what you are
 * working toward without being handed it.
 */
export function BadgeMedallion({
  badge,
  size,
  locked = false,
}: {
  badge: Pick<Badge, 'slug' | 'kind' | 'unlockThreshold' | 'iconName'>;
  size: number;
  locked?: boolean;
}) {
  const t = useTheme();
  const look = badgeLook(badge);
  const inner = size * 0.6;

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Image
        source={look.frame}
        style={[StyleSheet.absoluteFill, { opacity: locked ? 0.4 : 1 }]}
        contentFit="contain"
        transition={0}
      />
      {look.subject ? (
        <Image
          source={look.subject}
          style={{ width: inner, height: inner, opacity: locked ? 0.42 : 1 }}
          contentFit="contain"
          transition={0}
          tintColor={locked ? t.text : undefined}
        />
      ) : (
        // No painting for this subject yet: the painted ink glyph, on cream.
        <View
          style={[
            styles.fallback,
            { width: inner, height: inner, borderRadius: inner / 2, backgroundColor: t.bgSec, opacity: locked ? 0.55 : 1 },
          ]}
        >
          <AppIcon
            name={badge.iconName as keyof typeof Ionicons.glyphMap}
            tint="ink"
            size={inner * 0.5}
            color={t.text}
          />
        </View>
      )}
      {look.numeral ? (
        <View
          style={[
            styles.stamp,
            {
              bottom: -size * 0.02,
              backgroundColor: locked ? t.bgTer : t.bgSec,
              borderColor: t.border,
              minWidth: size * 0.34,
              paddingHorizontal: size * 0.05,
            },
          ]}
        >
          <Text
            style={[styles.stampText, { color: locked ? t.textSec : t.text, fontSize: Math.max(10, size * 0.15) }]}
            allowFontScaling={false}
          >
            {look.numeral}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: { alignItems: 'center', justifyContent: 'center' },
  stamp: {
    position: 'absolute',
    alignItems: 'center',
    borderWidth: BORDER_WIDTH,
    borderRadius: RADIUS.sm,
    paddingVertical: 1,
  },
  stampText: { fontFamily: FONTS.monoBold, fontVariant: ['tabular-nums'], includeFontPadding: false },
});
