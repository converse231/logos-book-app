// An EPUB opened in Quire from another app ("Open in Quire" from Files, Mail,
// Safari, a file manager). app/+native-intent.tsx catches the file:// (iOS) or
// content:// (Android) URL and parks it here instead of navigating: the file can
// arrive before sign-in or onboarding, and adding a book needs an account. Home
// claims it once it is mounted (useIncomingEpub) and opens the import sheet.

let pending: string | null = null;
const listeners = new Set<() => void>();

export const isIncomingFileUrl = (url: string) => /^(file|content):\/\//i.test(url);

export function setIncomingEpub(uri: string) {
  pending = uri;
  listeners.forEach((l) => l());
}

export function takeIncomingEpub(): string | null {
  const uri = pending;
  pending = null;
  return uri;
}

export function onIncomingEpub(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
