import type { Href } from 'expo-router';
import { ReturnTo } from '@/components/navigation/ReturnTo';

// Insight history has no screen yet — insights surface on session-complete and in
// Stats. Return there rather than render the old "F4" placeholder, which shipped as
// a live route on quire://insights.
export default function InsightsRedirect() {
  return <ReturnTo href={'/(tabs)/stats' as Href} />;
}
