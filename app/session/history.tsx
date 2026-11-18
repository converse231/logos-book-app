import { useCallback, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, RADIUS, SPACING } from '@/theme/tokens';
import { useApi } from '@/services/ApiContext';
import { ReadingSession, UserBook } from '@/services/types';
import { ScreenBackground } from '@/components/shared/ScreenBackground';
import { Skeleton } from '@/components/shared/Skeleton';
import { SessionRow } from '@/components/session/SessionRow';
import { ErrorState } from '@/components/shared/ErrorState';
import { ScreenHeader } from '@/components/shared/ScreenHeader';

interface Row {
  session: ReadingSession;
  book?: UserBook;
}

// Session history (Strava-style activity feed). Every logged session, newest first,
// with the book it belonged to. Tapping a row opens the per-session detail where
// the reader can review the stats and re-share the card.
export default function SessionHistory() {
  const t = useTheme();
  const api = useApi();
  const insets = useSafeAreaInsets();

  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState(false);
  const [nonce, setNonce] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      setError(false);
      Promise.all([api.getStats(), api.getUserBooks()])
        .then(([stats, books]) => {
          if (!alive) return;
          const byId = new Map<string, UserBook>(books.map((b) => [b.id, b]));
          setRows(stats.sessions.map((s) => ({ session: s, book: byId.get(s.userBookId) })));
        })
        .catch(() => alive && setError(true));
      return () => {
        alive = false;
      };
    }, [api, nonce])
  );

  return (
    <ScreenBackground>
      <ScreenHeader title="Session history" style={[styles.topBar, { paddingTop: insets.top + 6 }]} />

      {error && !rows ? (
        <ErrorState onRetry={() => setNonce((n) => n + 1)} />
      ) : !rows ? (
        <View style={styles.list}>
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} width="100%" height={72} radius={RADIUS.md} />
          ))}
        </View>
      ) : rows.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="book-outline" size={40} color={t.textTer} />
          <Text style={[styles.emptyText, { color: t.textSec }]}>
            No sessions yet. Start reading to build your history.
          </Text>
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.session.id}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 28 }]}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => <SessionRow session={item.session} book={item.book} showDate />}
        />
      )}
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingBottom: 10 },
  list: { paddingHorizontal: 18, gap: 10, paddingTop: SPACING[1] },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: SPACING[3], paddingHorizontal: SPACING[10] },
  emptyText: { fontFamily: FONTS.uiMedium, fontSize: 15, textAlign: 'center', lineHeight: 21 },
});
