import { Stack } from 'expo-router';

// Nested stack so the Discover route registers as a single tab named `discover`
// (matching the Tabs.Screen options), consistent with home/library/profile.
// Browse can be opened from outside the tab (author → subject): keep the
// Discover index underneath it, or back would leave the tab.
export const unstable_settings = { initialRouteName: 'index' };

export default function DiscoverStackLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
