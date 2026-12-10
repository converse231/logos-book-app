import { isIncomingFileUrl, setIncomingEpub } from '@/lib/reader/incomingFile';

// Every URL the system hands the app passes through here first (expo-router).
// An EPUB opened from another app arrives as a file:// or content:// URL, which
// matches no route: park it for Home to claim, and land on the boot route ('/'),
// which sends the reader through sign-in / onboarding as usual. While the app is
// already running, stay where you are (null) and let Home pick the file up.
// Everything else (quire:// links) is untouched.
//
// Throwing here can crash the app at launch, so nothing may escape.
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  try {
    // Google's OAuth redirect (quire://auth-callback?code=…). openAuthSessionAsync
    // reads it itself; on Android the router sees it too and would push
    // +not-found over the sign-in screen. Stay put. On a cold start the attempt
    // that opened the browser is gone, so boot normally and let them tap again.
    if (path.includes('auth-callback')) return initial ? '/' : null;
    if (isIncomingFileUrl(path)) {
      setIncomingEpub(path);
      return initial ? '/' : null;
    }
  } catch (e) {
    console.warn('[native-intent] could not handle', path, e);
  }
  return path;
}
