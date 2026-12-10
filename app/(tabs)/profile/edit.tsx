import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect, usePreventRemove, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { BORDER_WIDTH, FONTS, INK, PALETTE, RADIUS } from '@/theme/tokens';
import { CENTER_COLUMN, useTabBarSpace } from '@/theme/layout';
import { useApi } from '@/services/ApiContext';
import { ErrorState } from '@/components/shared/ErrorState';
import type { UserProfile } from '@/services/types';
import { ScreenBackground } from '@/components/shared/ScreenBackground';
import { ScreenHeader } from '@/components/shared/ScreenHeader';
import { Card } from '@/components/shared/Card';
import { KeyboardLift } from '@/components/shared/KeyboardLift';
import { AppIcon } from '@/components/shared/AppIcon';

// Edit profile: photo, display name, username, bio. Split out of Settings
// (2026-12-10), where the form took the whole first screen and pushed every
// actual setting below the fold. Save lives in the header, always in reach,
// instead of appearing mid-page only once something changed.
export default function EditProfile() {
  const t = useTheme();
  const router = useRouter();
  const api = useApi();
  const insets = useSafeAreaInsets();
  const tabSpace = useTabBarSpace();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [saving, setSaving] = useState(false);
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const filled = useRef(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      setLoadFailed(false);
      api.getProfile().then((p) => {
        if (!alive) return;
        // Fill the fields once. Refilling on every focus overwrote whatever the
        // reader had typed before switching tabs (usePreventRemove can't see that).
        if (!filled.current) {
          filled.current = true;
          setDisplayName(p.displayName ?? '');
          setUsername(p.username ?? '');
          setBio(p.bio ?? '');
        }
        setProfile(p);
      }).catch((e) => {
        console.warn('[edit-profile] not loaded', e);
        if (alive) setLoadFailed(true);
      });
      return () => { alive = false; };
    }, [api, reload])
  );

  const dirty = !!profile && (
    displayName.trim() !== (profile.displayName ?? '') ||
    username.trim() !== (profile.username ?? '') ||
    bio.trim() !== (profile.bio ?? '')
  );

  const save = async () => {
    if (saving || !dirty) return;
    if (!displayName.trim()) {
      Alert.alert('Add a name', 'Your display name can’t be empty.');
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setSaving(true);
    try {
      await api.updateProfile({ displayName: displayName.trim(), username: username.trim(), bio: bio.trim() || null });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setLeaving(true);
      router.back();
    } catch (e: any) {
      console.warn('[edit-profile] updateProfile failed', e);
      const msg = String(e?.message ?? '');
      if (e?.code === '23505' || (/duplicate|unique/i.test(msg) && /username/i.test(msg))) {
        setUsernameError('That username is taken.');
      } else {
        Alert.alert("Couldn't save", 'Your changes were not saved. Check your connection and try again.');
      }
      setSaving(false);
    }
  };

  // Photo changes save at once (there is nothing to undo), separately from Save.
  const changeAvatar = async () => {
    if (uploadingAvatar) return;
    Haptics.selectionAsync();
    // No permission request: the system photo picker needs none, and asking for
    // library access first prompted on Android 12 and below, where a "Don't
    // allow" blocked photo changes for good (onboarding dropped it for the same reason).
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.5, base64: true,
    });
    if (res.canceled || !res.assets[0]?.base64) return;
    setUploadingAvatar(true);
    try {
      const url = await api.uploadAvatar(res.assets[0].base64);
      const updated = await api.updateProfile({ avatarUrl: url });
      setProfile((p) => (p ? { ...p, avatarUrl: updated.avatarUrl } : updated));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e: any) {
      console.warn('[edit-profile] avatar upload failed', e);
      Alert.alert('Upload failed', e?.message ?? 'Please try again.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  // Every way out (back button, swipe, Android back) asks before dropping edits.
  usePreventRemove(dirty && !leaving, ({ repeat }) => {
    Alert.alert('Discard changes?', 'Your profile edits haven’t been saved.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => { setLeaving(true); repeat(); } },
    ]);
  });

  if (loadFailed && !profile) {
    // Offline: a blank form whose Save never enables looked broken.
    return (
      <ScreenBackground>
        <View style={[styles.flex, { paddingTop: insets.top + 6 }]}>
          <ErrorState onRetry={() => setReload((n) => n + 1)} message="We couldn't load your profile. Check your connection and try again." />
        </View>
      </ScreenBackground>
    );
  }

  return (
    <ScreenBackground>
      <KeyboardLift style={styles.flex}>
        <ScrollView
          contentContainerStyle={[styles.content, { paddingTop: insets.top + 6, paddingBottom: tabSpace }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <ScreenHeader
            title="Edit profile"
            style={styles.header}
            right={
              <Pressable
                onPress={save}
                disabled={!dirty || saving}
                accessibilityRole="button"
                accessibilityLabel="Save profile"
                accessibilityState={{ disabled: !dirty || saving }}
                hitSlop={8}
                style={({ pressed }) => [
                  styles.save,
                  dirty
                    ? { backgroundColor: t.accent, borderColor: INK }
                    : { backgroundColor: 'transparent', borderColor: t.border + '44' },
                  pressed && { opacity: 0.8 },
                ]}
              >
                {saving ? (
                  <ActivityIndicator size="small" color={PALETTE.onAccent} />
                ) : (
                  <Text style={[styles.saveText, { color: dirty ? PALETTE.onAccent : t.textTer }]}>Save</Text>
                )}
              </Pressable>
            }
          />

          <Pressable
            onPress={changeAvatar}
            accessibilityRole="button"
            accessibilityLabel="Change profile photo"
            style={styles.avatarRow}
          >
            <View style={styles.avatarBox}>
              <View style={[styles.avatar, { backgroundColor: t.accentMuted, borderColor: t.border }]}>
                {profile?.avatarUrl ? (
                  <Image source={{ uri: profile.avatarUrl }} style={styles.avatarImg} contentFit="cover" />
                ) : (
                  <AppIcon name="person" tint="accent" size={40} />
                )}
              </View>
              <View style={[styles.avatarBadge, { backgroundColor: t.accent, borderColor: t.border }]}>
                {uploadingAvatar ? (
                  <ActivityIndicator size="small" color={t.onAccent} />
                ) : (
                  <Ionicons name="camera" size={15} color={t.onAccent} />
                )}
              </View>
            </View>
            <Text style={[styles.avatarHint, { color: t.accentText }]}>
              {uploadingAvatar ? 'Uploading…' : 'Change photo'}
            </Text>
          </Pressable>

          <Card padded style={styles.form}>
            <Field label="Display name" t={t}>
              <TextInput
                value={displayName}
                onChangeText={setDisplayName}
                placeholder="Your name"
                placeholderTextColor={t.textTer}
                style={[styles.input, { color: t.text, borderColor: t.border, backgroundColor: t.bgTer }]}
                maxLength={40}
                returnKeyType="next"
                accessibilityLabel="Display name"
              />
            </Field>
            <Field label="Username" hint="Letters, numbers and _ only" t={t}>
              <View style={[styles.input, styles.usernameRow, { borderColor: usernameError ? t.danger : t.border, backgroundColor: t.bgTer }]}>
                <Text style={[styles.atSign, { color: t.textSec }]}>@</Text>
                <TextInput
                  value={username}
                  onChangeText={(v) => {
                    setUsername(v.toLowerCase().replace(/[^a-z0-9_]/g, ''));
                    setUsernameError(null);
                  }}
                  placeholder="username"
                  placeholderTextColor={t.textTer}
                  style={[styles.usernameInput, { color: t.text }]}
                  maxLength={30}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="next"
                  accessibilityLabel="Username"
                />
              </View>
              {usernameError ? (
                <Text style={[styles.fieldError, { color: t.danger }]} accessibilityLiveRegion="polite">{usernameError}</Text>
              ) : null}
            </Field>
            <Field label="Bio" t={t} count={`${bio.length}/160`}>
              <TextInput
                value={bio}
                onChangeText={setBio}
                placeholder="A line about your reading life"
                placeholderTextColor={t.textTer}
                style={[styles.bioInput, { color: t.text, borderColor: t.border, backgroundColor: t.bgTer }]}
                maxLength={160}
                multiline
                accessibilityLabel="Bio"
              />
            </Field>
          </Card>
        </ScrollView>
      </KeyboardLift>
    </ScreenBackground>
  );
}

function Field({ label, hint, count, t, children }: {
  label: string; hint?: string; count?: string; t: ReturnType<typeof useTheme>; children: React.ReactNode;
}) {
  return (
    <View style={styles.field}>
      <View style={styles.labelRow}>
        <Text style={[styles.label, { color: t.text }]}>{label}</Text>
        {count ? <Text style={[styles.count, { color: t.textTer }]}>{count}</Text> : null}
      </View>
      {children}
      {hint ? <Text style={[styles.hint, { color: t.textTer }]}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { ...CENTER_COLUMN, paddingHorizontal: 18, gap: 18 },
  header: { marginBottom: 0 },
  save: {
    minWidth: 68, height: 40, paddingHorizontal: 14, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH,
    alignItems: 'center', justifyContent: 'center',
  },
  saveText: { fontFamily: FONTS.uiBold, fontSize: 15 },

  avatarRow: { alignItems: 'center', alignSelf: 'center', gap: 10 },
  avatarBox: { width: 96, height: 96 },
  avatar: { width: 96, height: 96, borderRadius: RADIUS.lg, borderWidth: 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImg: { width: '100%', height: '100%' },
  avatarBadge: { position: 'absolute', bottom: -4, right: -4, width: 32, height: 32, borderRadius: 16, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  avatarHint: { fontFamily: FONTS.uiSemiBold, fontSize: 14 },

  form: { gap: 20 },
  field: { gap: 8 },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  label: { fontFamily: FONTS.uiSemiBold, fontSize: 14 },
  count: { fontFamily: FONTS.mono, fontSize: 11 },
  hint: { fontFamily: FONTS.uiRegular, fontSize: 12.5 },
  input: {
    fontFamily: FONTS.uiSemiBold, fontSize: 17, minHeight: 50, paddingHorizontal: 14,
    borderWidth: BORDER_WIDTH, borderRadius: RADIUS.md,
  },
  usernameRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  atSign: { fontFamily: FONTS.uiSemiBold, fontSize: 17 },
  usernameInput: { flex: 1, alignSelf: 'stretch', fontFamily: FONTS.uiSemiBold, fontSize: 17, padding: 0 },
  fieldError: { fontFamily: FONTS.uiMedium, fontSize: 13 },
  bioInput: {
    minHeight: 96, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, paddingHorizontal: 14, paddingVertical: 12,
    fontFamily: FONTS.uiMedium, fontSize: 15, lineHeight: 21, textAlignVertical: 'top',
  },
});
