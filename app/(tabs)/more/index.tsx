import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTabBarSpace } from '@/theme/layout';
import { useFabScroll } from '@/components/navigation/fabDock';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '@/components/shared/AppIcon';
import { useTour } from '@/components/tour/TourProvider';
import { PressRow } from '@/components/shared/PressRow';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, FONT_SIZE, BORDER_WIDTH, RADIUS, SPACING } from '@/theme/tokens';
import { useApi } from '@/services/ApiContext';
import { UserProfile } from '@/services/types';
import { ScreenBackground } from '@/components/shared/ScreenBackground';
import { Card } from '@/components/shared/Card';
import { LevelNameBadge } from '@/components/shared/LevelNameBadge';
import { Reveal } from '@/components/shared/Reveal';
import { Kicker } from '@/components/shared/Kicker';

interface MenuItem {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  sub: string;
  href?: Href;
  /** Rows that DO something rather than navigate somewhere. */
  action?: 'tour';
  /** Gold marks a reward row (goal, jar); everything else is a neutral chip. */
  tint?: 'gold';
}

const GROUPS: { title: string; items: MenuItem[] }[] = [
  {
    title: 'Your reading',
    items: [
      { icon: 'bar-chart', label: 'Stats', sub: 'Level, reading calendar, achievements', href: '/(tabs)/stats' as Href },
      { icon: 'flag', label: 'Reading goal', sub: 'Set your target for the year', href: '/(modals)/goal-edit' as Href, tint: 'gold' },
      { icon: 'bookmarks', label: 'To be read', sub: 'Books you own, not started yet', href: '/(tabs)/library?status=tbr' as Href },
      { icon: 'sparkles', label: 'Your jar', sub: 'Fireflies you have collected', href: '/jar' as Href, tint: 'gold' },
    ],
  },
  {
    title: 'Account',
    items: [
      { icon: 'settings', label: 'Settings', sub: 'Theme, reading, notifications, account', href: '/(tabs)/profile/settings' as Href },
    ],
  },
  {
    title: 'Help & feedback',
    items: [
      { icon: 'chatbubble-ellipses', label: 'Send feedback', sub: 'Bugs, ideas, or anything on your mind', href: '/(modals)/feedback?kind=feedback' as Href },
      { icon: 'compass', label: 'Take the tour', sub: 'A ten-second look at how Quire works', action: 'tour' },
      { icon: 'book', label: 'Guides', sub: 'Reading, highlights, streaks, curios and more', href: '/guides' as Href },
    ],
  },
  // Dev builds only: prototypes that are not features yet.
  ...(__DEV__
    ? [{ title: 'Prototypes', items: [
          { icon: 'shirt' as const, label: 'Q’s Closet', sub: 'Dress-up prototype · dev only', href: '/dev-closet' as Href },
          { icon: 'sparkles' as const, label: 'Preview celebrations', sub: 'Every flame, badge and level-up · dev only', href: '/dev-celebrations' as Href },
        ] }]
    : []),
];

// More hub — the overflow destination for everything that isn't a primary tab.
export default function More() {
  const t = useTheme();
  const router = useRouter();
  const { start: startTour } = useTour();
  const api = useApi();
  const insets = useSafeAreaInsets();
  const tabSpace = useTabBarSpace();
  const fabScroll = useFabScroll();
  const [profile, setProfile] = useState<UserProfile | null>(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      api.getProfile().then((p) => alive && setProfile(p)).catch(() => {});
      return () => {
        alive = false;
      };
    }, [api])
  );

  // Same confirmation as Settings. This entry point used to sign out on a single
  // tap, so one mis-tap on the bottom row cost an email reader their password.
  const signOut = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert('Sign out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          await api.signOut();
          router.replace('/(auth)/sign-in' as Href);
        },
      },
    ]);
  };

  const initials = (profile?.displayName ?? 'R').trim().charAt(0).toUpperCase();

  return (
    <ScreenBackground>
      <ScrollView {...fabScroll}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 10, paddingBottom: tabSpace }]}
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.title, { color: t.text }]} accessibilityRole="header">More</Text>

        {/* Identity */}
        <Reveal index={0}>
          <Pressable onPress={() => router.push('/(tabs)/profile' as Href)} accessibilityRole="button" accessibilityLabel="Open profile">
            <Card padded glow style={styles.identity}>
              <View style={[styles.avatar, { backgroundColor: t.accentMuted, borderColor: t.border }]}>
                {profile?.avatarUrl ? (
                  <Image source={{ uri: profile.avatarUrl }} style={styles.avatarImg} contentFit="cover" />
                ) : (
                  <Text style={[styles.avatarText, { color: t.accentText }]}>{initials}</Text>
                )}
              </View>
              <View style={styles.identityInfo}>
                <Text style={[styles.name, { color: t.text }]} numberOfLines={1}>
                  {profile?.displayName ?? 'Reader'}
                </Text>
                {profile?.username ? (
                  <Text style={[styles.handle, { color: t.textSec }]} numberOfLines={1}>
                    @{profile.username}
                  </Text>
                ) : null}
                {profile ? (
                  <View style={styles.badgeWrap}>
                    <LevelNameBadge levelName={profile.levelName} context="home" size="sm" />
                  </View>
                ) : null}
              </View>
              <Ionicons name="chevron-forward" size={20} color={t.textTer} />
            </Card>
          </Pressable>
        </Reveal>

        {GROUPS.map((group, gi) => (
          <Reveal index={gi + 1} key={group.title}>
            <View style={styles.group}>
              <Kicker style={styles.groupTitle}>{group.title}</Kicker>
              {/* overflow:hidden is load-bearing. RN doesn't clip children to a
                  parent's border radius, and each row now paints its own opaque
                  fill (that's what animates on press) — so without this the square
                  row corners sit on top of the card's rounded ink border and the
                  first and last rows visibly poke out of it. */}
              <Card padded={false} style={styles.rowCard}>
                {group.items.map((item, idx) => (
                  <PressRow
                    key={item.label}
                    onPress={() => {
                      Haptics.selectionAsync();
                      if (item.action === 'tour') {
                        // Two of the three targets (the record button and the
                        // Library tab) live in the tab bar, and the third is on
                        // Home — so get there first. The delay lets the tab
                        // transition settle; startTour re-measures on the way in,
                        // so it doesn't need the frames to be warm.
                        router.navigate('/(tabs)/home' as Href);
                        setTimeout(startTour, 400);
                        return;
                      }
                      if (item.href) router.push(item.href);
                    }}
                    accessibilityLabel={item.label}
                    style={[
                      styles.row,
                      idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border },
                    ]}
                  >
                    <View
                      style={[
                        styles.iconChip,
                        // Neutral chips; gold only where the row is a reward (goal, jar).
                        { backgroundColor: item.tint === 'gold' ? t.goldMuted : t.bgTer },
                      ]}
                    >
                      <AppIcon name={item.icon} tint={item.tint === 'gold' ? 'gold' : 'ink'} size={19} color={item.tint === 'gold' ? t.gold : t.text} />
                    </View>
                    <View style={styles.rowText}>
                      <Text style={[styles.rowLabel, { color: t.text }]}>{item.label}</Text>
                      <Text style={[styles.rowSub, { color: t.textSec }]} numberOfLines={1}>
                        {item.sub}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={t.textTer} />
                  </PressRow>
                ))}
              </Card>
            </View>
          </Reveal>
        ))}

        <Reveal index={GROUPS.length + 1}>
          <Pressable
            onPress={signOut}
            accessibilityRole="button"
            accessibilityLabel="Sign out"
            style={({ pressed }) => [
              styles.signOut,
              { backgroundColor: t.bgSec, borderColor: t.border },
              pressed && { opacity: 0.7 },
            ]}
          >
            <Ionicons name="log-out-outline" size={18} color={t.text} />
            <Text style={[styles.signOutText, { color: t.text }]}>Sign out</Text>
          </Pressable>
        </Reveal>
      </ScrollView>
    </ScreenBackground>
  );
}

// Module-level so the menu groups don't re-animate when the profile loads in.

const styles = StyleSheet.create({
  content: { paddingHorizontal: 18, gap: SPACING[4] },
  // Same tab-root title as Library / Stats / Discover.
  title: { fontFamily: FONTS.serifBold, fontSize: 38, lineHeight: 40 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 56, height: 56, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImg: { width: '100%', height: '100%' },
  avatarText: { fontFamily: FONTS.uiBold, fontSize: 22 },
  identityInfo: { flex: 1, gap: 3 },
  name: { fontFamily: FONTS.displayBold, fontSize: 22, lineHeight: 26 },
  handle: { fontFamily: FONTS.uiMedium, fontSize: 13 },
  badgeWrap: { flexDirection: 'row', marginTop: SPACING[1] },
  group: { gap: 10 },
  rowCard: { overflow: 'hidden' },
  groupTitle: { marginLeft: SPACING[1] },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: SPACING[4] },
  iconChip: { width: 40, height: 40, borderRadius: RADIUS.md, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { fontFamily: FONTS.uiSemiBold, fontSize: FONT_SIZE.base },
  rowSub: { fontFamily: FONTS.uiRegular, fontSize: 13 },
  signOut: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 52, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, marginTop: 4 },
  signOutText: { fontFamily: FONTS.uiSemiBold, fontSize: 15 },
});
