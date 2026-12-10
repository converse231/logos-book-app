import { useCallback, useEffect, useState, useRef } from 'react';
import {
  ActivityIndicator, Alert, Linking, Pressable, ScrollView, Share, StyleProp, StyleSheet, Switch,
  Text, View, ViewStyle,
} from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTabBarSpace } from '@/theme/layout';
import { useFabScroll } from '@/components/navigation/fabDock';
import Animated, {
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { EASE } from '@/theme/motion';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon, type IconTint } from '@/components/shared/AppIcon';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { BORDER_WIDTH, FONTS, RADIUS } from '@/theme/tokens';
import * as Application from 'expo-application';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { useApi } from '@/services/ApiContext';
import { useAppStore } from '@/stores/appStore';
import { NotificationSettings, ThemePref, UserProfile } from '@/services/types';
import { notificationStatus, registerForPushNotifications } from '@/lib/notifications';
import { openPrivacyPolicy } from '@/lib/legal';
import { loadReaderPrefs, saveReaderPrefs } from '@/lib/reader/ebooks';
import { resetTips } from '@/lib/tips';
import { ScreenBackground } from '@/components/shared/ScreenBackground';
import { Card } from '@/components/shared/Card';
import { Reveal } from '@/components/shared/Reveal';
import { ScreenHeader } from '@/components/shared/ScreenHeader';
import { Kicker } from '@/components/shared/Kicker';

const THEME_OPTIONS: { key: ThemePref; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'light', label: 'Light', icon: 'sunny-outline' },
  { key: 'dark', label: 'Dark', icon: 'moon-outline' },
  { key: 'system', label: 'System', icon: 'phone-portrait-outline' },
];

// Settings. Order: who you are (one row; editing is its own screen), how it
// looks, how reading behaves, what it tells you, the account, then the one
// destructive action on its own.
//
// Revamped 2026-12-10 after a visual critique: the profile FORM used to fill the
// first screen, so theme and notifications (what people come here for) sat below
// the fold; off switches were ~1.1:1 against the card; the reader's own settings
// lived only inside the reader.
const ROWS_IN = FadeIn.duration(200).easing(EASE.out);
const ROWS_OUT = FadeOut.duration(140);
// A switch's thumb: cream in both modes, so it reads on the coral (on) and on
// the grey (off) track alike.
const THUMB = '#FCF8ED';

export default function Settings() {
  const t = useTheme();
  const router = useRouter();
  const api = useApi();
  const insets = useSafeAreaInsets();
  const tabSpace = useTabBarSpace();
  const fabScroll = useFabScroll();
  const reduce = useReducedMotion();

  const themePref = useAppStore((s) => s.theme);
  const setThemePref = useAppStore((s) => s.setTheme);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [notif, setNotif] = useState<NotificationSettings | null>(null);
  const [permission, setPermission] = useState<Awaited<ReturnType<typeof notificationStatus>>>('unavailable');
  const blocked = permission === 'denied';
  const [autoTrack, setAutoTrack] = useState(false);
  const [tipsReset, setTipsReset] = useState(false);
  const [busy, setBusy] = useState<'export' | 'delete' | null>(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      api.getProfile().then((p) => alive && setProfile(p)).catch(() => {});
      api.getNotificationSettings().then((n) => alive && setNotif(n)).catch(() => {});
      // Re-checked on every focus: the fix happens in the phone's Settings app.
      notificationStatus().then((p) => alive && setPermission(p));
      loadReaderPrefs().then((p) => alive && setAutoTrack(p.autoTrack));
      return () => { alive = false; };
    }, [api])
  );

  // Optimistic preference write (revert on failure). Turning the master switch ON
  // also prompts for OS permission + registers this device's push token.
  const patchNotif = async (patch: Partial<NotificationSettings>) => {
    if (!notif) return;
    const prev = notif;
    setNotif({ ...notif, ...patch });
    Haptics.selectionAsync();
    try {
      if (patch.enabled === true) {
        registerForPushNotifications(api).finally(() => notificationStatus().then(setPermission));
      }
      await api.updateNotificationSettings(patch);
    } catch {
      setNotif(prev);
    }
  };

  const toggleAutoTrack = async (v: boolean) => {
    Haptics.selectionAsync();
    setAutoTrack(v);
    saveReaderPrefs({ ...(await loadReaderPrefs()), autoTrack: v });
  };

  const showTipsAgain = async () => {
    Haptics.selectionAsync();
    await resetTips();
    setTipsReset(true);
  };

  const signOut = () => {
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

  const exportData = async () => {
    if (busy) return;
    Haptics.selectionAsync();
    setBusy('export');
    try {
      const json = await api.exportData();
      await Share.share({ message: json });
    } catch (e: any) {
      Alert.alert('Export failed', e?.message ?? 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const deleteAccount = () => {
    if (busy) return;
    Alert.alert(
      'Delete account',
      'This permanently deletes your account and everything in it — books, sessions, streak, XP, and reviews. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete everything',
          style: 'destructive',
          onPress: async () => {
            setBusy('delete');
            try {
              await api.deleteAccount();
              router.replace('/(auth)/sign-in' as Href);
            } catch (e: any) {
              setBusy(null);
              Alert.alert('Could not delete account', e?.message ?? 'Please try again.');
            }
          },
        },
      ]
    );
  };

  // Reminder hour: the screen updates on every tap, the server once the reader
  // stops (600ms). 8 PM -> 7 AM used to be 11 taps AND 11 network writes. A write
  // still pending when the screen goes away is sent then, not dropped.
  const hourTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingHour = useRef<number | null>(null);
  const savedHour = useRef<number | null>(null);
  const flushHour = useCallback(() => {
    if (hourTimer.current) clearTimeout(hourTimer.current);
    hourTimer.current = null;
    const h = pendingHour.current;
    pendingHour.current = null;
    if (h == null) return;
    api.updateNotificationSettings({ dailyReminderHour: h }).then(
      () => { savedHour.current = h; },
      (e) => {
        console.warn('[settings] reminder hour save failed', e);
        const back = savedHour.current;
        if (back != null) setNotif((n) => (n ? { ...n, dailyReminderHour: back } : n));
      }
    );
  }, [api]);
  useEffect(() => flushHour, [flushHour]);
  const stepHour = (delta: number) => {
    if (!notif) return;
    if (savedHour.current == null) savedHour.current = notif.dailyReminderHour;
    const h = (notif.dailyReminderHour + delta + 24) % 24;
    setNotif({ ...notif, dailyReminderHour: h });
    Haptics.selectionAsync();
    pendingHour.current = h;
    if (hourTimer.current) clearTimeout(hourTimer.current);
    hourTimer.current = setTimeout(flushHour, 600);
  };

  const initial = (profile?.displayName ?? 'R').trim().charAt(0).toUpperCase();

  return (
    <ScreenBackground>
      <ScrollView {...fabScroll}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 6, paddingBottom: tabSpace }]}
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader title="Settings" style={styles.topBar} />

        {/* Who you are: one row. The form is its own screen. */}
        <Reveal index={0}>
          <Pressable
            onPress={() => router.push('/(tabs)/profile/edit' as Href)}
            accessibilityRole="button"
            accessibilityLabel="Edit profile"
            accessibilityHint="Photo, name, username and bio"
          >
            {({ pressed }) => (
              <Card padded style={[styles.identity, pressed && { opacity: 0.85 }]}>
                <View style={[styles.avatar, { backgroundColor: t.accentMuted, borderColor: t.border }]}>
                  {profile?.avatarUrl ? (
                    <Image source={{ uri: profile.avatarUrl }} style={styles.avatarImg} contentFit="cover" />
                  ) : (
                    <Text style={[styles.avatarInitial, { color: t.accentText }]}>{initial}</Text>
                  )}
                </View>
                <View style={styles.identityText}>
                  <Text style={[styles.name, { color: t.text }]} numberOfLines={1}>{profile?.displayName ?? ' '}</Text>
                  <Text style={[styles.handle, { color: t.textSec }]} numberOfLines={1}>
                    {profile?.username ? `@${profile.username}` : 'Add a username'}
                  </Text>
                </View>
                <View style={[styles.editPill, { borderColor: t.border }]}>
                  <Text style={[styles.editPillText, { color: t.text }]}>Edit</Text>
                </View>
              </Card>
            )}
          </Pressable>
        </Reveal>

        <Reveal index={1}>
          <SectionTitle label="Appearance" t={t} />
          <Card padded={false}>
            <ThemeSegment value={themePref} onChange={setThemePref} t={t} />
          </Card>
        </Reveal>

        <Reveal index={2}>
          <SectionTitle label="Reading" t={t} />
          <Card padded={false}>
            <ToggleRow
              icon="book-outline"
              title="Always track reads"
              sub="In the reader, skip “Track this read?” and time every read"
              value={autoTrack}
              onToggle={toggleAutoTrack}
              t={t}
            />
            <Pressable
              onPress={showTipsAgain}
              disabled={tipsReset}
              accessibilityRole="button"
              accessibilityLabel="Show tips again"
              accessibilityHint="Each screen’s first-time tip shows once more"
              style={({ pressed }) => [styles.menuRow, { borderBottomWidth: 0 }, pressed && { opacity: 0.7 }]}
            >
              <AppIcon name="help-circle-outline" tint="muted" size={20} color={t.textSec} />
              <View style={styles.rowText}>
                <Text style={[styles.rowTitle, { color: t.text }]}>Show tips again</Text>
                <Text style={[styles.rowSub, { color: t.textSec }]}>
                  {tipsReset ? 'Done. Each screen will explain itself once more.' : 'The first-time tips on each screen'}
                </Text>
              </View>
              {tipsReset ? <Ionicons name="checkmark" size={20} color={t.accentText} /> : null}
            </Pressable>
          </Card>
        </Reveal>

        <Reveal index={3}>
          <SectionTitle label="Notifications" t={t} />
          <Card padded={false}>
            <ToggleRow
              icon="notifications-outline"
              title="Notifications"
              sub="Streak saves, reminders, and your reading wins"
              value={notif?.enabled ?? false}
              onToggle={(v) => patchNotif({ enabled: v })}
              t={t}
              last={!notif?.enabled}
            />
            {/* On in Quire, off in the phone: say so, and offer the way out. */}
            {notif?.enabled && blocked ? (
              <Pressable
                onPress={() => Linking.openSettings()}
                accessibilityRole="button"
                accessibilityLabel="Notifications are blocked for Quire. Open your phone's settings"
                style={({ pressed }) => [styles.blocked, { backgroundColor: t.emberMuted, borderBottomColor: t.border }, pressed && { opacity: 0.8 }]}
              >
                <Ionicons name="alert-circle" size={20} color={t.ember} />
                <Text style={[styles.blockedText, { color: t.text }]}>
                  Your phone is blocking Quire’s notifications. <Text style={{ color: t.accentText, fontFamily: FONTS.uiBold }}>Open settings</Text>
                </Text>
              </Pressable>
            ) : notif?.enabled && permission === 'undetermined' ? (
              // On in Quire, never asked by the phone (the switch defaults to on, so
              // turning it on never happened): one tap shows the system prompt.
              <Pressable
                onPress={() => registerForPushNotifications(api).finally(() => notificationStatus().then(setPermission))}
                accessibilityRole="button"
                accessibilityLabel="Notifications aren't allowed yet. Allow notifications"
                style={({ pressed }) => [styles.blocked, { backgroundColor: t.emberMuted, borderBottomColor: t.border }, pressed && { opacity: 0.8 }]}
              >
                <Ionicons name="notifications-outline" size={20} color={t.ember} />
                <Text style={[styles.blockedText, { color: t.text }]}>
                  Quire can’t notify you yet. <Text style={{ color: t.accentText, fontFamily: FONTS.uiBold }}>Allow notifications</Text>
                </Text>
              </Pressable>
            ) : null}
            {/* The per-type rows fade in (200ms) and out (140ms, faster) with the
                master switch, instead of the card resizing in one frame. */}
            {notif?.enabled ? (
              <Animated.View entering={reduce ? undefined : ROWS_IN} exiting={reduce ? undefined : ROWS_OUT}>
                <ToggleRow
                  icon="alarm-outline"
                  title="Daily reminder"
                  sub={notif.dailyReminder ? 'A nudge if you haven’t read yet' : 'A nudge to keep your streak'}
                  value={notif.dailyReminder}
                  onToggle={(v) => patchNotif({ dailyReminder: v })}
                  t={t}
                  nested={notif.dailyReminder}
                />
                {notif.dailyReminder ? (
                  <Animated.View
                    entering={reduce ? undefined : ROWS_IN}
                    exiting={reduce ? undefined : ROWS_OUT}
                    style={[styles.hourRow, { borderBottomColor: t.border }]}
                  >
                    <Text style={[styles.hourLabel, { color: t.textSec }]}>Remind me at</Text>
                    {/* One adjustable element for screen readers (swipe up/down),
                        two buttons for everyone else. */}
                    <View
                      style={styles.hourStepper}
                      accessible
                      accessibilityRole="adjustable"
                      accessibilityLabel="Reminder time"
                      accessibilityValue={{ text: formatHour(notif.dailyReminderHour) }}
                      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                      onAccessibilityAction={(e) => stepHour(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
                    >
                      <Pressable onPress={() => stepHour(-1)} hitSlop={6} style={[styles.hourBtn, { borderColor: t.border }]}>
                        <Ionicons name="remove" size={18} color={t.text} />
                      </Pressable>
                      <Text style={[styles.hourValue, { color: t.text }]}>{formatHour(notif.dailyReminderHour)}</Text>
                      <Pressable onPress={() => stepHour(1)} hitSlop={6} style={[styles.hourBtn, { borderColor: t.border }]}>
                        <Ionicons name="add" size={18} color={t.text} />
                      </Pressable>
                    </View>
                  </Animated.View>
                ) : null}
                <ToggleRow
                  icon="flame-outline"
                  // Ember: the streak owns that hue everywhere else in the app.
                  tint="ember"
                  title="Streak at risk"
                  sub="When your streak is about to end tonight"
                  value={notif.atRiskAlerts}
                  onToggle={(v) => patchNotif({ atRiskAlerts: v })}
                  t={t}
                />
                <ToggleRow
                  icon="flash-outline"
                  tint="ember"
                  // Still the `comeback_alerts` column: the toggle outlived the
                  // Comeback Challenge, which streak restores replaced.
                  title="Streak restores"
                  sub="When a streak ends and you can still restore it"
                  value={notif.comebackAlerts}
                  onToggle={(v) => patchNotif({ comebackAlerts: v })}
                  t={t}
                />
                <ToggleRow
                  icon="bulb-outline"
                  title="Reading insights"
                  sub="Personal stats unlocked from your sessions"
                  value={notif.insightAlerts}
                  onToggle={(v) => patchNotif({ insightAlerts: v })}
                  t={t}
                />
                <ToggleRow
                  icon="calendar-outline"
                  title="Weekly digest"
                  sub="Your week in pages and sessions"
                  value={notif.weeklyDigest}
                  onToggle={(v) => patchNotif({ weeklyDigest: v })}
                  t={t}
                  last
                />
              </Animated.View>
            ) : null}
          </Card>
        </Reveal>

        <Reveal index={4}>
          <SectionTitle label="Account" t={t} />
          <Card padded={false}>
            {profile?.email ? (
              <View style={[styles.menuRow, { borderBottomColor: t.border }]}>
                <AppIcon name="mail" tint="muted" size={20} color={t.textSec} />
                <View style={styles.rowText}>
                  <Text style={[styles.rowSub, { color: t.textSec }]}>Signed in as</Text>
                  <Text style={[styles.rowTitle, { color: t.text }]} numberOfLines={1}>{profile.email}</Text>
                </View>
              </View>
            ) : null}
            {/* Moderation queue. The link is hidden for everyone else, but RLS is
                the real gate — this is convenience, not security. */}
            {profile?.isAdmin ? (
              <LinkRow icon="flag-outline" label="Reported reviews" onPress={() => router.push('/(tabs)/profile/moderation' as Href)} t={t} />
            ) : null}
            <LinkRow
              icon="download"
              label={busy === 'export' ? 'Preparing export…' : 'Export my data'}
              onPress={exportData}
              disabled={!!busy}
              trailing={busy === 'export' ? <ActivityIndicator size="small" color={t.textSec} /> : null}
              t={t}
            />
            <LinkRow
              icon="reader"
              label="Privacy policy"
              onPress={openPrivacyPolicy}
              hint="Opens in your browser"
              trailing={<Ionicons name="open-outline" size={17} color={t.textTer} />}
              role="link"
              t={t}
            />
            <LinkRow icon="log-out" label="Sign out" onPress={signOut} trailing={null} t={t} last />
          </Card>
        </Reveal>

        {/* The one irreversible action, apart and in danger red. */}
        <Reveal index={5}>
          <Card padded={false} style={styles.dangerCard}>
            <Pressable
              onPress={deleteAccount}
              disabled={!!busy}
              accessibilityRole="button"
              accessibilityLabel="Delete account"
              accessibilityHint="Permanently deletes your account, shelf, sessions and reviews"
              style={({ pressed }) => [styles.menuRow, { borderBottomWidth: 0 }, pressed && { opacity: 0.7 }]}
            >
              <AppIcon name="trash" tint="danger" size={20} />
              <View style={styles.rowText}>
                <Text style={[styles.rowTitle, { color: t.danger }]}>
                  {busy === 'delete' ? 'Deleting…' : 'Delete account'}
                </Text>
                <Text style={[styles.rowSub, { color: t.textSec }]}>Permanently deletes your account, shelf, sessions and reviews</Text>
              </View>
              {busy === 'delete' ? <ActivityIndicator size="small" color={t.danger} /> : null}
            </Pressable>
          </Card>
        </Reveal>

        <Reveal index={6}>
          <Text style={[styles.version, { color: t.textTer }]}>{VERSION_LABEL}</Text>
        </Reveal>
      </ScrollView>
    </ScreenBackground>
  );
}

// The app's version from app.json (expo-constants), not expo-application:
// in Expo Go the latter reports Expo Go's own version. The native build number
// is only meaningful in a real build, so it's appended only there.
const APP_VERSION = Constants.expoConfig?.version;
const VERSION_LABEL = [
  'Quire',
  APP_VERSION,
  Constants.executionEnvironment !== ExecutionEnvironment.StoreClient && Application.nativeBuildVersion
    ? `(${Application.nativeBuildVersion})`
    : null,
]
  .filter(Boolean)
  .join(' ');

function SectionTitle({ label, t }: { label: string; t: ReturnType<typeof useTheme> }) {
  return <Kicker color={t.textSec} style={styles.sectionTitle}>{label}</Kicker>;
}

/**
 * Dark / Light / System, with the selection SLIDING between cells.
 *
 * One shared value drives everything: the coral pill's position and all three
 * cells' colours. That's what keeps them in sync — the label warms up as the pill
 * arrives under it rather than snapping the instant you tap.
 *
 * 170ms ease-out, no overshoot. You can see which direction the selection
 * travelled, which a crossfade never tells you, but the pill doesn't bounce —
 * this is a setting, not a reward.
 *
 * Each icon is drawn TWICE, muted under accent, and cross-faded. A font glyph
 * could have had its colour interpolated instead, but painted art can't be
 * tinted at runtime — so when hand-drawn moon/sun/phone icons land, this needs
 * no rework.
 */
function ThemeSegment({
  value,
  onChange,
  t,
}: {
  value: ThemePref;
  onChange: (v: ThemePref) => void;
  t: ReturnType<typeof useTheme>;
}) {
  const reduce = useReducedMotion();
  const [width, setWidth] = useState(0);
  const index = Math.max(0, THEME_OPTIONS.findIndex((o) => o.key === value));
  const pos = useSharedValue(index);

  useEffect(() => {
    pos.value = reduce ? index : withTiming(index, { duration: 170, easing: EASE.inOut }); // a thumb moving between options
  }, [index, reduce, pos]);

  const cell = width / THEME_OPTIONS.length;
  const thumbStyle = useAnimatedStyle(() => ({
    width: cell,
    transform: [{ translateX: pos.value * cell }],
  }));

  return (
    // The padding sits on an OUTER view so the row itself is the thumb's
    // containing block — a padded parent makes an absolute child's origin
    // ambiguous, and this pill has to land on an exact third.
    <View style={styles.themePickerPad}>
      <View style={styles.themePicker} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.themeThumb, { backgroundColor: t.accentMuted, borderColor: t.accent }, thumbStyle]}
        />
      ) : null}
      {THEME_OPTIONS.map((opt, i) => (
        <Pressable
          key={opt.key}
          onPress={() => {
            Haptics.selectionAsync();
            onChange(opt.key);
          }}
          accessibilityRole="button"
          accessibilityState={{ selected: i === index }}
          accessibilityLabel={opt.label}
          style={styles.themeOption}
        >
          <View style={styles.themeIcon}>
            {/* One drawing, not two: unlike the label, the icon doesn't change
                colour with selection — the coral pill behind it is what says
                which one is on. Coral art with its own ink outline reads on the
                pill AND on the bare card, which is what let the dark-mode font
                fallback go away. */}
            <AppIcon name={opt.icon} tint="accent" size={22} color={t.textSec} />
          </View>
          <View>
            <Text style={[styles.themeLabel, { color: t.textSec }]}>{opt.label}</Text>
            <Fade pos={pos} i={i} style={StyleSheet.absoluteFill}>
              <Text style={[styles.themeLabel, { color: t.accentText }]}>{opt.label}</Text>
            </Fade>
          </View>
        </Pressable>
      ))}
      </View>
    </View>
  );
}

/** Fully visible when the pill is under cell `i`, gone by the time it reaches the
 *  next one — so the two colours cross over exactly as the pill passes. */
function Fade({
  pos,
  i,
  style,
  children,
}: {
  pos: SharedValue<number>;
  i: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const anim = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - Math.abs(pos.value - i)) }));
  return (
    <Animated.View pointerEvents="none" style={[style, anim]}>
      {children}
    </Animated.View>
  );
}

function ToggleRow({
  icon,
  tint,
  title,
  sub,
  value,
  onToggle,
  t,
  last = false,
  nested = false,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  /** Painted variant; muted ink unless the row is about the streak (ember). */
  tint?: IconTint;
  title: string;
  sub: string;
  value: boolean;
  onToggle: (v: boolean) => void;
  t: ReturnType<typeof useTheme>;
  last?: boolean;
  /** A sub-row follows (the reminder time): no divider between them. */
  nested?: boolean;
}) {
  return (
    <View style={[styles.menuRow, { borderBottomColor: t.border }, (last || nested) && { borderBottomWidth: 0 }]}>
      <AppIcon name={icon} tint={tint ?? 'muted'} size={20} color={tint === 'ember' ? t.ember : t.textSec} />
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, { color: t.text }]}>{title}</Text>
        <Text style={[styles.rowSub, { color: t.textSec }]}>{sub}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onToggle}
        accessibilityLabel={title}
        accessibilityHint={sub}
        // Off used to be bgTer on a bgSec card: ~1.1:1, a switch you could not
        // see. textTer clears the 3:1 non-text minimum in both modes.
        trackColor={{ false: t.textTer, true: t.accent }}
        ios_backgroundColor={t.textTer}
        thumbColor={THUMB}
      />
    </View>
  );
}

function LinkRow({ icon, label, onPress, t, hint, trailing, disabled, role = 'button', last = false }: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  t: ReturnType<typeof useTheme>;
  hint?: string;
  /** Defaults to a chevron; null for none. */
  trailing?: React.ReactNode;
  disabled?: boolean;
  role?: 'button' | 'link';
  last?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityHint={hint}
      style={({ pressed }) => [styles.menuRow, { borderBottomColor: t.border }, last && { borderBottomWidth: 0 }, pressed && { opacity: 0.7 }]}
    >
      <AppIcon name={icon} tint="muted" size={20} color={t.textSec} />
      <Text style={[styles.rowTitle, styles.rowFlex, { color: t.text }]}>{label}</Text>
      {trailing === undefined ? <Ionicons name="chevron-forward" size={18} color={t.textTer} /> : trailing}
    </Pressable>
  );
}

// 24h → friendly 12h label, e.g. 20 → "8:00 PM".
function formatHour(h: number): string {
  const period = h < 12 ? 'AM' : 'PM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:00 ${period}`;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 18, gap: 12 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  sectionTitle: { marginTop: 14, marginBottom: 10, marginLeft: 4 },

  identity: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 56, height: 56, borderRadius: RADIUS.md, borderWidth: 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImg: { width: '100%', height: '100%' },
  avatarInitial: { fontFamily: FONTS.serifBold, fontSize: 24 },
  identityText: { flex: 1, gap: 2 },
  name: { fontFamily: FONTS.serifBold, fontSize: 19 },
  handle: { fontFamily: FONTS.mono, fontSize: 12.5 },
  editPill: { height: 34, paddingHorizontal: 14, borderRadius: RADIUS.full, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center' },
  editPillText: { fontFamily: FONTS.uiBold, fontSize: 13 },

  themePickerPad: { padding: 6 },
  // No `gap` here: the pill is positioned in thirds of the row's width, so a gap
  // between cells would put it slightly off-centre on the outer two.
  themePicker: { flexDirection: 'row' },
  themeThumb: { position: 'absolute', top: 0, bottom: 0, left: 0, borderRadius: RADIUS.md, borderWidth: 1 },
  themeOption: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: 14 },
  themeIcon: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center' },
  themeLabel: { fontFamily: FONTS.uiSemiBold, fontSize: 13 },

  menuRow: {
    flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 14, minHeight: 56,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowText: { flex: 1, gap: 2 },
  rowFlex: { flex: 1 },
  rowTitle: { fontFamily: FONTS.uiSemiBold, fontSize: 15 },
  rowSub: { fontFamily: FONTS.uiRegular, fontSize: 13, lineHeight: 18 },

  blocked: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  blockedText: { flex: 1, fontFamily: FONTS.uiMedium, fontSize: 13.5, lineHeight: 19 },

  // Indented to the row text above it: it belongs to "Daily reminder".
  hourRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingLeft: 50, paddingRight: 16, paddingBottom: 14, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  hourLabel: { fontFamily: FONTS.uiMedium, fontSize: 14 },
  hourStepper: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  hourBtn: { width: 40, height: 40, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center' },
  hourValue: { fontFamily: FONTS.mono, fontSize: 14, minWidth: 72, textAlign: 'center', fontVariant: ['tabular-nums'] },

  dangerCard: { marginTop: 22 },
  version: { fontFamily: FONTS.uiRegular, fontSize: 12, textAlign: 'center', marginTop: 8 },
});
