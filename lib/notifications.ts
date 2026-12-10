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

/** True when the reader has said no to notifications at the OS level, so the
 *  in-app switch alone can't deliver anything. Settings shows a way to fix it.
 *  "undetermined" is not blocked: turning the switch on is what asks. */
export async function notificationsBlocked(): Promise<boolean> {
  if (!Device.isDevice) return false;
  try {
    return (await Notifications.getPermissionsAsync()).status === 'denied';
  } catch (e) {
    console.warn('[notifications] permission check failed', e);
    return false;
  }
}
