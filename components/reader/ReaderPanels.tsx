import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FONTS, RADIUS } from '@/theme/tokens';
import type { Annotation, HighlightColor } from '@/services/types';

// The reader's bookmark + highlight UI: the bar that appears over a text
// selection, and the Bookmarks / Highlights lists in the contents sheet.
// Colours follow the reader's own theme (passed in), not the app's.

export interface PanelTheme {
  bg: string;
  fg: string;
  muted: string;
  link: string;
  chrome: string;
}

/** Highlight colours: the reward palette's warm/cool pairs, readable under text. */
export const HIGHLIGHT_COLORS: Record<HighlightColor, string> = {
  yellow: '#F3C24C',
  coral: '#F0764F',
  green: '#7FB77E',
  lilac: '#9A7BD6',
};
const COLOR_NAMES: Record<HighlightColor, string> = { yellow: 'Yellow', coral: 'Coral', green: 'Green', lilac: 'Lilac' };

/** Over a text selection: highlight in a colour, share as a quote card, or copy. */
export function SelectionBar({
  theme, bottom, onHighlight, onQuote, onCopy, copied,
}: {
  theme: PanelTheme;
  bottom: number;
  onHighlight: (c: HighlightColor) => void;
  onQuote: () => void;
  onCopy: () => void;
  copied: boolean;
}) {
  return (
    <View style={[styles.bar, { bottom, backgroundColor: theme.chrome, borderColor: theme.fg + '33' }]}>
      {(Object.keys(HIGHLIGHT_COLORS) as HighlightColor[]).map((c) => (
        <Pressable
          key={c}
          onPress={() => onHighlight(c)}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel={`Highlight in ${COLOR_NAMES[c]}`}
          style={({ pressed }) => [styles.swatch, { backgroundColor: HIGHLIGHT_COLORS[c], borderColor: theme.fg + '55' }, pressed && { opacity: 0.7 }]}
        />
      ))}
      <View style={[styles.divider, { backgroundColor: theme.fg + '22' }]} />
      <BarButton icon="chatbox-ellipses-outline" label="Quote" onPress={onQuote} theme={theme} a11y="Share as a quote card" />
      <BarButton icon={copied ? 'checkmark' : 'copy-outline'} label={copied ? 'Copied' : 'Copy'} onPress={onCopy} theme={theme} a11y="Copy the selected text" />
    </View>
  );
}

function BarButton({ icon, label, onPress, theme, a11y }: {
  icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; theme: PanelTheme; a11y: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      hitSlop={4}
      style={({ pressed }) => [styles.barBtn, pressed && { opacity: 0.6 }]}
    >
      <Ionicons name={icon} size={18} color={theme.fg} />
      <Text style={[styles.barBtnText, { color: theme.fg }]}>{label}</Text>
    </Pressable>
  );
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** Bookmarks or highlights, oldest-to-newest in book order. */
export function AnnotationList({
  items, kind, theme, onOpen, onDelete,
}: {
  items: Annotation[];
  kind: 'bookmark' | 'highlight';
  theme: PanelTheme;
  onOpen: (a: Annotation) => void;
  onDelete: (a: Annotation) => void;
}) {
  const sorted = [...items].sort((a, b) => (a.fraction ?? 0) - (b.fraction ?? 0));
  if (!sorted.length) {
    return (
      <Text style={[styles.empty, { color: theme.muted }]}>
        {kind === 'bookmark'
          ? 'No bookmarks yet. Tap the ribbon at the top while reading to mark a page.'
          : 'No highlights yet. Select text in the book to highlight it.'}
      </Text>
    );
  }
  return (
    <FlatList
      data={sorted}
      keyExtractor={(a) => a.id}
      renderItem={({ item: a }) => (
        <View style={styles.row}>
          <Pressable
            onPress={() => onOpen(a)}
            accessibilityRole="button"
            accessibilityLabel={kind === 'bookmark' ? `Go to bookmark in ${a.chapter ?? 'the book'}` : `Go to highlight: ${a.text ?? ''}`}
            style={({ pressed }) => [styles.rowMain, pressed && { opacity: 0.6 }]}
          >
            {kind === 'highlight' ? (
              <View style={[styles.colorBar, { backgroundColor: HIGHLIGHT_COLORS[a.color] }]} />
            ) : (
              <Ionicons name="bookmark" size={16} color={theme.link} style={styles.ribbon} />
            )}
            <View style={styles.rowText}>
              {kind === 'highlight' && a.text ? (
                <Text style={[styles.quote, { color: theme.fg }]} numberOfLines={3}>{a.text}</Text>
              ) : null}
              <Text style={[styles.meta, { color: kind === 'bookmark' ? theme.fg : theme.muted }]} numberOfLines={1}>
                {[a.chapter, a.fraction != null ? `${Math.round(a.fraction * 100)}%` : null, shortDate(a.createdAt)].filter(Boolean).join(' · ')}
              </Text>
            </View>
          </Pressable>
          <Pressable
            onPress={() => onDelete(a)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={kind === 'bookmark' ? 'Remove bookmark' : 'Remove highlight'}
            style={({ pressed }) => [styles.trash, pressed && { opacity: 0.5 }]}
          >
            <Ionicons name="trash-outline" size={18} color={theme.muted} />
          </Pressable>
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute', alignSelf: 'center',
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingHorizontal: 14, paddingVertical: 10,
    borderRadius: RADIUS.full, borderWidth: 1,
    boxShadow: '0 8px 24px rgba(0,0,0,0.2)',
  },
  swatch: { width: 28, height: 28, borderRadius: 14, borderWidth: 1 },
  divider: { width: 1, height: 26, marginHorizontal: 2 },
  barBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 36, paddingHorizontal: 4 },
  barBtnText: { fontFamily: FONTS.uiSemiBold, fontSize: 14 },

  empty: { fontFamily: FONTS.uiRegular, fontSize: 14, lineHeight: 20, paddingHorizontal: 20, paddingVertical: 24 },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 12, minHeight: 56 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 10 },
  colorBar: { width: 4, alignSelf: 'stretch', borderRadius: 2 },
  ribbon: { marginTop: 2 },
  rowText: { flex: 1, gap: 4 },
  quote: { fontFamily: FONTS.serifMedium, fontSize: 15, lineHeight: 21 },
  meta: { fontFamily: FONTS.mono, fontSize: 11.5, letterSpacing: 0.3 },
  trash: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
});
