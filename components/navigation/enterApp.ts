import { useRouter, type Href } from 'expo-router';

/*
 * Enter the tab app as the ONLY thing on the stack.
 *
 * A returning reader reaches sign-in by pushing it from onboarding
 * (welcome / account → "Sign in"). A bare `replace` into the tabs from there
 * swaps only the sign-in screen, leaving onboarding mounted underneath the app
 * for the whole session — and a back-swipe from Home returned to the welcome
 * screen. So: pop back to the bottom of the root stack, then replace THAT.
 *
 * This used to be `navigationContainerRef.reset({ routes: [{ name: '(tabs)' }] })`.
 * Under expo-router 58 the container's top navigator is the router's own root
 * wrapper, not our root Stack, so no navigator had a '(tabs)' route and every
 * email sign-in failed with "The action 'RESET' … was not handled by any
 * navigator". The router API targets our stack directly and needs no route names.
 *
 * Use it wherever authentication completes. Correct from any entry point: pushed
 * over onboarding (pop, then replace) or reached after signing out (nothing to
 * pop, just replace). Replace is right here — no (tabs) exists yet to dismissTo.
 */
export function useEnterApp() {
  const router = useRouter();
  return () => {
    if (router.canDismiss()) {
      // Twice: after forgot-password the (auth) stack is [sign-in, forgot], and
      // one POP_TO_TOP only unwinds that inner stack, leaving onboarding under
      // Home. The second one (queued, so it sees the new state) pops the root.
      router.dismissAll();
      router.dismissAll();
    }
    // '/' (the boot redirect), not '/(tabs)/home': it sends a fully onboarded
    // reader to Home, and an account whose sign-up never finished (no profile)
    // back into the funnel instead of into an empty app. Same door Apple and
    // Google sign-in already use.
    router.replace('/' as Href);
  };
}
