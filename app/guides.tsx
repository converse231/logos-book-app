import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS } from '@/theme/tokens';
import { CENTER_COLUMN } from '@/theme/layout';
import { DURATION, EASE } from '@/theme/motion';
import { ScreenBackground } from '@/components/shared/ScreenBackground';
import { ScreenHeader } from '@/components/shared/ScreenHeader';
import { Card } from '@/components/shared/Card';
import { Q } from '@/components/shared/Q';
import { Reveal } from '@/components/shared/Reveal';
import { guides } from '@/lib/tips';

// Guides (More → Help): every first-time tip in one place, for whoever dismissed
// one too quickly or wants to look something up. Closed by default so the list
// scans as a table of contents; one tap opens a topic. Content: lib/tips.ts.
export default function Guides() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const [open, setOpen] = useState<string | null>(null);
  const list = guides();

  return (
    <ScreenBackground>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 6, paddingBottom: insets.bottom + 32 }]}
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader title="Guides" subtitle="How Quire works, one topic at a time" style={styles.header} />
        {list.map((g, i) => {
          const isOpen = open === g.id;
          return (
            <Reveal key={g.id} index={i}>
              <Card padded={false}>
                <Pressable
                  onPress={() => {
                    Haptics.selectionAsync();
                    setOpen(isOpen ? null : g.id);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isOpen }}
                  accessibilityLabel={`${g.title}. ${g.summary}`}
                  style={({ pressed }) => [styles.head, pressed && { opacity: 0.7 }]}
                >
                  <Q expression={g.q} size={52} animated={false} decorative />
                  <View style={styles.headText}>
                    <Text style={[styles.title, { color: t.text }]}>{g.title}</Text>
                    <Text style={[styles.summary, { color: t.textSec }]} numberOfLines={2}>{g.summary}</Text>
                  </View>
                  <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={20} color={t.textTer} />
                </Pressable>
                {isOpen ? (
                  <Animated.View
                    entering={reduce ? undefined : FadeIn.duration(DURATION.base).easing(EASE.out)}
                    style={[styles.body, { borderTopColor: t.border }]}
                  >
                    {g.points.map((p) => (
                      <View key={p.text} style={styles.point}>
                        <View style={[styles.dot, { backgroundColor: t.accent }]} />
                        <Text style={[styles.pointText, { color: t.textSec }]}>
                          {p.head ? <Text style={{ color: t.text, fontFamily: FONTS.uiSemiBold }}>{p.head}. </Text> : null}
                          {p.text}
                        </Text>
                      </View>
                    ))}
                  </Animated.View>
                ) : null}
              </Card>
            </Reveal>
          );
        })}
      </ScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  content: { ...CENTER_COLUMN, paddingHorizontal: 18, gap: 12 },
  header: { marginBottom: 8 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingLeft: 12, paddingRight: 16 },
  headText: { flex: 1, gap: 2 },
  title: { fontFamily: FONTS.serifBold, fontSize: 18 },
  summary: { fontFamily: FONTS.uiRegular, fontSize: 13, lineHeight: 18 },
  body: { gap: 12, paddingHorizontal: 18, paddingTop: 14, paddingBottom: 18, borderTopWidth: StyleSheet.hairlineWidth },
  point: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 8 },
  pointText: { flex: 1, fontFamily: FONTS.uiRegular, fontSize: 14.5, lineHeight: 21 },
});
