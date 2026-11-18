import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '@/components/shared/AppIcon';
import { BookCover } from '@/components/shared/BookCover';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, FONT_SIZE, BORDER_WIDTH, RADIUS, SPACING } from '@/theme/tokens';
import type { ReadingSession, UserBook } from '@/services/types';
import { openSessionDetail } from '@/lib/openSessionDetail';

interface SessionRowProps {
  session: ReadingSession;
  /** The shelf entry it belongs to (title + cover). Missing if the book was removed. */
  book?: UserBook;
  /** Defaults to opening the session detail. */
  onPress?: () => void;
  /** Show the session's date on the right (history feed). */
  showDate?: boolean;
}

// One logged session: cover, title, what was read. Used by Home's recent list,
// the Stats day sheet and Session history.
export function SessionRow({ session: s, book, onPress, showDate = false }: SessionRowProps) {
  const t = useTheme();
  const title = book?.book.title ?? 'A book';
  const stats = sessionSummary(s);
  return (
    <Pressable
      onPress={onPress ?? (() => openSessionDetail(s, book))}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${stats}${s.isPersonalBest ? ', personal best' : ''}`}
      style={({ pressed }) => [styles.row, { borderColor: t.border, backgroundColor: t.bgSec }, pressed && styles.pressed]}
    >
      <View style={[styles.coverFrame, { borderColor: t.border }]}>
        <BookCover url={book?.book.coverUrl ?? null} title={title} format={s.format} width={38} />
      </View>
      <View style={styles.info}>
        <Text style={[styles.title, { color: t.text }]} numberOfLines={1}>{title}</Text>
        <Text style={[styles.stats, { color: t.textSec }]} numberOfLines={1}>{stats}</Text>
      </View>
      <View style={styles.right}>
        {s.isPersonalBest ? <AppIcon name="trophy" tint="gold" size={14} /> : null}
        {showDate ? <Text style={[styles.date, { color: t.textTer }]}>{shortDate(s.startedAt)}</Text> : null}
      </View>
      <Ionicons name="chevron-forward" size={16} color={t.textTer} />
    </Pressable>
  );
}

// "12 pages · 18 min · 40 pg/hr" / "30 min listened" / "Reading check-in".
function sessionSummary(s: ReadingSession): string {
  // A check-in ("I read today") carries no pages or duration — say so rather
  // than a misleading "0 pages · 1 min".
  if (s.durationSeconds === 0 && (s.pagesRead ?? 0) === 0 && (s.minutesListened ?? 0) === 0) return 'Reading check-in';
  const minutes = Math.max(1, Math.round(s.durationSeconds / 60));
  if (s.format === 'audiobook') return `${s.minutesListened ?? minutes} min listened`;
  const pages = s.pagesRead ?? 0;
  return `${pages} ${pages === 1 ? 'page' : 'pages'} · ${minutes} min${s.pph != null ? ` · ${s.pph} pg/hr` : ''}`;
}

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING[3], padding: 10, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH },
  pressed: { opacity: 0.75 },
  coverFrame: { borderWidth: BORDER_WIDTH, borderRadius: RADIUS.md },
  info: { flex: 1, gap: 3 },
  title: { fontFamily: FONTS.uiBold, fontSize: 15 },
  stats: { fontFamily: FONTS.mono, fontSize: FONT_SIZE.sm },
  right: { alignItems: 'flex-end', gap: SPACING[1] },
  date: { fontFamily: FONTS.mono, fontSize: 11 },
});
