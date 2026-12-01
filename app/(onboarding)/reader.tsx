import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '@/components/shared/AppIcon';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, BORDER_WIDTH, RADIUS } from '@/theme/tokens';
import { TOTAL_STEPS, useOnboardingStore } from '@/stores/onboardingStore';
import { OnboardingScaffold } from '@/components/onboarding/OnboardingScaffold';
import { PrimaryButton } from '@/components/shared/PrimaryButton';
import { KeyboardLift } from '@/components/shared/KeyboardLift';

/* ANY REAL NAME (2026-10-15). This was /^[A-Za-z0-9 _'-]{2,24}$/, which refused
   José, Zoë, Siobhán and every name not written in ASCII - a sign-up blocker
   with an error that blamed the reader. The server stores them fine (verified
   against complete_onboarding). Refuse only markup-ish symbols and a bare
   number, which would read as broken in a greeting. */
const NAME_BAD = /[<>{}[\]\\/|@#$%^*=+~`"]/;
const isValidName = (s: string) => s.length >= 2 && s.length <= 24 && !NAME_BAD.test(s) && !/^\d+$/.test(s);

// Step 6 of 7 — IDENTITY ONLY: who's reading, and (optionally) their face.
//
// This screen used to also collect email, password, Google sign-in AND the theme
// while creating the account — six decisions on the one screen with the highest
// abandon rate in the funnel. Auth moved to its own final step; theme moved out
// entirely (Settings already has the same control, and it's the most deferrable
// choice here). Nothing is written to the server yet: the whole funnel flushes
// in one transaction once an account exists.
export default function Profile() {
  const t = useTheme();
  const router = useRouter();
  const { username, setUsername, avatar, setAvatar } = useOnboardingStore();

  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickAvatar = async () => {
    Haptics.selectionAsync();
    // No permission request: the system picker runs out of process and needs
    // none (expo-image-picker: required on iOS 10 only). Asking first was an
    // extra prompt, and a "Don't allow" left no way to pick a photo at all.
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.5,
      base64: true,
    });
    if (!res.canceled && res.assets[0]?.base64) {
      setError(null);
      setAvatar({ uri: res.assets[0].uri, base64: res.assets[0].base64 });
    }
  };

  const trimmed = username.trim();
  const nameValid = isValidName(trimmed);
  const showError = touched && !nameValid;

  const handleContinue = () => {
    setTouched(true);
    if (!nameValid) return;
    router.push('/(onboarding)/account' as Href);
  };

  return (
    <KeyboardLift style={styles.flex}>
      <OnboardingScaffold
        step={5}
        totalSteps={TOTAL_STEPS}
        title="Who's reading?"
        subtitle="Your name is how Quire greets you. A photo is optional — both can change later in Settings."
        scroll
        // Never disabled: a greyed-out button can't say WHY. Tapping it with no
        // valid name marks the field touched, which shows the reason below it.
        footer={<PrimaryButton label="Continue" onPress={handleContinue} />}
      >
        <View style={styles.body}>
          {/* Profile photo (optional) */}
          <Pressable
            onPress={pickAvatar}
            accessibilityRole="button"
            accessibilityLabel={avatar ? 'Change profile photo' : 'Add a profile photo'}
            style={styles.avatarWrap}
          >
            <View style={styles.avatarBox}>
              <View style={[styles.avatar, { backgroundColor: t.accentMuted, borderColor: t.border }]}>
                {avatar ? (
                  <Image source={{ uri: avatar.uri }} style={styles.avatarImg} contentFit="cover" />
                ) : (
                  <AppIcon name="person" tint="accent" size={42} />
                )}
              </View>
              <View style={[styles.avatarBadge, { backgroundColor: t.accent, borderColor: t.border }]}>
                <Ionicons name="camera" size={15} color={t.onAccent} />
              </View>
            </View>
            <Text style={[styles.avatarHint, { color: t.textSec }]}>
              {avatar ? 'CHANGE PHOTO' : 'ADD A PHOTO (OPTIONAL)'}
            </Text>
          </Pressable>

          {/* Name field */}
          <View style={styles.field}>
            <Text style={[styles.label, { color: t.textSec }]}>YOUR NAME</Text>
            <TextInput
              value={username}
              onChangeText={setUsername}
              onBlur={() => setTouched(true)}
              placeholder="e.g. Alex"
              placeholderTextColor={t.textTer}
              autoCapitalize="words"
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={handleContinue}
              maxLength={24}
              accessibilityLabel="Your name"
              style={[
                styles.input,
                {
                  backgroundColor: t.bgSec,
                  color: t.text,
                  borderColor: showError ? t.danger : t.border,
                },
              ]}
            />
            {showError ? (
              <Text style={[styles.helper, { color: t.danger }]} accessibilityLiveRegion="polite">
                {trimmed.length === 0
                  ? 'Add your name to continue.'
                  : 'Use 2–24 characters, without symbols like @ # / or < >'}
              </Text>
            ) : (
              <Text style={[styles.helper, { color: t.textTer }]}>
                You can change this later.
              </Text>
            )}
          </View>

          {error ? (
            <Text style={[styles.helper, { color: t.danger }]} accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
        </View>
      </OnboardingScaffold>
    </KeyboardLift>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { paddingHorizontal: 24, paddingTop: 20, gap: 28 },
  avatarWrap: { alignItems: 'center', alignSelf: 'center', gap: 8 },
  avatarBox: { width: 96, height: 96 },
  avatar: {
    width: 96, height: 96, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
  },
  avatarImg: { width: '100%', height: '100%' },
  avatarBadge: {
    position: 'absolute', bottom: -6, right: -6, width: 32, height: 32, borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center',
  },
  avatarHint: { fontFamily: FONTS.monoBold, fontSize: 11, letterSpacing: 1 },
  field: { gap: 10 },
  label: { fontFamily: FONTS.uiBold, fontSize: 11, letterSpacing: 1.2 },
  input: {
    minHeight: 52,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    paddingHorizontal: 16,
    fontFamily: FONTS.uiMedium,
    fontSize: 17,
  },
  helper: { fontFamily: FONTS.uiRegular, fontSize: 13 },
});
