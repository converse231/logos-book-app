import { Stack } from 'expo-router';

// Nested stack so profile/settings pushes WITHIN the Profile tab.
// Home, More and Profile link straight to a screen in here (a book, Settings).
// Without this that screen became the stack's ONLY route: back left the tab and
// the tab's own index was unreachable until the app restarted.
export const unstable_settings = { initialRouteName: 'index' };

export default function ProfileStackLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
