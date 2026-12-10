import AsyncStorage from '@react-native-async-storage/async-storage';
// ─────────────────────────────────────────────────────────────────────────────
// Push-notification client helper (B5 / blueprint §16).
//
// Requests permission, obtains the Expo push token, and hands it to the API so
// the server can target this device. Everything is wrapped defensively: in Expo
// Go (where remote push is unsupported on SDK 53+) or on a simulator/web, this
// no-ops instead of throwing — so it's safe to call now and "just works" once a
// real dev/preview build runs it.
// ─────────────────────────────────────────────────────────────────────────────

import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import type { QuireApi } from '@/services/api';

// Foreground behavior: show the banner + play sound even when the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// Running inside Expo Go? Remote push isn't available there, so skip registration.
const isExpoGo = Constants.appOwnership === 'expo';
// A free-Apple-ID build (app.config.js) is signed without aps-environment, so
// asking APNs for a token can only fail.
const isFreeSigned = Constants.expoConfig?.extra?.freeSigning === true;

function getProjectId(): string | undefined {
  return (
    Constants.expoConfig?.extra?.eas?.projectId ??
    Constants.easConfig?.projectId
  );
}

/** Ask for permission and register this device's Expo push token with the server.
 *  Idempotent and safe to call repeatedly. Returns the token, or null if it
 *  couldn't register (no permission, Expo Go, simulator, etc.).
 *
 *  `prompt: false` registers only when permission was ALREADY granted. A token
 *  isn't a one-time thing — it rotates on reinstall, restore, and app upgrade —
 *  so this has to run on every launch, and a launch is the wrong moment to throw
 *  a system permission dialog at someone. The toggle in Settings is the moment
 *  that earns the prompt, so that's the only caller passing `prompt: true`. */
export async function registerForPushNotifications(
  api: QuireApi,
  { prompt = true }: { prompt?: boolean } = {}
): Promise<string | null> {
  try {
    if (isExpoGo || isFreeSigned || !Device.isDevice) return null; // no push in Expo Go / free builds / simulators

    const existing = await Notifications.getPermissionsAsync();
    let status = existing.status;
    if (status !== 'granted') {
      if (!prompt) return null;
      const req = await Notifications.requestPermissionsAsync();
      status = req.status;
    }
    if (status !== 'granted') return null;

    // After the grant, so a silent launch pass doesn't create the channel for a
    // user who never opted in.
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Reading reminders',
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }

    const projectId = getProjectId();
    const tokenRes = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined
    );
    const token = tokenRes.data;
    if (token) await api.registerPushToken(token);
    return token ?? null;
  } catch (e) {
    console.warn('[push] registration failed', e);
    return null; // never let push registration break a flow
  }
}

/** The OS permission as it stands ('unavailable' in Expo Go / simulators). */
export async function notificationStatus(): Promise<'granted' | 'denied' | 'undetermined' | 'unavailable'> {
  if (!Device.isDevice || isExpoGo || isFreeSigned) return 'unavailable';
  try {
    return (await Notifications.getPermissionsAsync()).status as 'granted' | 'denied' | 'undetermined';
  } catch (e) {
    console.warn('[notifications] permission check failed', e);
    return 'unavailable';
  }
}

const ASKED_KEY = 'quire.pushAsked.v1';
/**
 * The system prompt, once, after the reader's first finished session: launch
 * registers silently (prompt: false) and Settings' switch defaults to on, so
 * without this an Android 13+ reader was never asked and no push ever arrived.
 * Once per install; after that Settings is the way in.
 */
export async function askForPushOnce(api: QuireApi): Promise<void> {
  try {
    if ((await notificationStatus()) !== 'undetermined') return;
    if (await AsyncStorage.getItem(ASKED_KEY)) return;
    await AsyncStorage.setItem(ASKED_KEY, '1');
    await registerForPushNotifications(api);
  } catch (e) {
    console.warn('[notifications] ask failed', e);
  }
}

