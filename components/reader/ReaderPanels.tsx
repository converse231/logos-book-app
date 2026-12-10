import { useEffect, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FONTS, PALETTE, RADIUS } from '@/theme/tokens';
import { useKeyboardLift } from '@/components/shared/KeyboardLift';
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
  theme, bottom, onHighlight, onNote, onQuote, onCopy, copied,
}: {
  theme: PanelTheme;
  bottom: number;
  onHighlight: (c: HighlightColor) => void;
  /** Highlight it and write a note on it. */
  onNote: () => void;
  onQuote: () => void;
  onCopy: () => void;
  copied: boolean;
}) {
  // ~371dp with labels: on 360dp Android phones Note/Quote drop to icons (their
  // accessibility labels already say what they do).
  const compact = useWindowDimensions().width < 390;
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
      <BarButton icon="create-outline" label={compact ? '' : 'Note'} onPress={onNote} theme={theme} a11y="Highlight and add a note" />
      <BarButton icon="chatbox-ellipses-outline" label={compact ? '' : 'Quote'} onPress={onQuote} theme={theme} a11y="Share as a quote card" />
      {/* Icon only, so the bar fits a 375pt phone; it says "Copied" when it worked. */}
      <BarButton icon={copied ? 'checkmark' : 'copy-outline'} label={copied ? 'Copied' : ''} onPress={onCopy} theme={theme} a11y="Copy the selected text" />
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
      {label ? <Text style={[styles.barBtnText, { color: theme.fg }]} maxFontSizeMultiplier={1.2}>{label}</Text> : null}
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
            accessibilityLabel={kind === 'bookmark'
              ? `Go to bookmark in ${a.chapter ?? 'the book'}`
              : `Go to highlight: ${a.text ?? ''}${a.note ? `. Your note: ${a.note}` : ''}`}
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
              {a.note ? (
                <View style={styles.noteRow}>
                  <Ionicons name="create-outline" size={13} color={theme.link} style={styles.noteIcon} />
                  <Text style={[styles.note, { color: theme.fg }]} numberOfLines={4}>{a.note}</Text>
                </View>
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

/**
 * Writing or editing the note on a highlight. The passage stays in view above
 * the field so the note is written against what it's about. An empty note
 * saves as no note.
 */
export function NoteSheet({ visible, passage, initial, color = HIGHLIGHT_COLORS.yellow, theme, onSave, onClose }: {
  visible: boolean;
  passage: string;
  initial: string;
  /** The highlight's colour (CSS). */
  color?: string;
  theme: PanelTheme;
  onSave: (note: string) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const lift = useKeyboardLift(insets.bottom + 12);
  const [text, setText] = useState(initial);
  useEffect(() => {
    if (visible) setText(initial);
  }, [visible, initial]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.noteRoot}>
        {/* Scrim as a SIBLING of the sheet, so VoiceOver reaches the field. */}
        <Pressable accessible={false} style={[StyleSheet.absoluteFill, styles.noteScrim]} onPress={onClose} />
        <Animated.View style={[styles.noteSheet, { backgroundColor: theme.chrome }, lift]} accessibilityViewIsModal>
          <View style={styles.noteHead}>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button">
              <Text style={[styles.noteCancel, { color: theme.muted }]}>Cancel</Text>
            </Pressable>
            <Text style={[styles.noteTitle, { color: theme.fg }]} accessibilityRole="header">
              {initial ? 'Edit note' : 'Add a note'}
            </Text>
            <Pressable
              onPress={() => onSave(text)}
              hitSlop={10}
              accessibilityRole="button"
              style={({ pressed }) => [styles.noteSave, pressed && { opacity: 0.8 }]}
            >
              <Text style={styles.noteSaveText}>Save</Text>
            </Pressable>
          </View>
          <View style={styles.notePassage}>
            <View style={[styles.colorBar, { backgroundColor: color }]} />
            <Text style={[styles.quote, styles.notePassageText, { color: theme.muted }]} numberOfLines={4}>{passage}</Text>
          </View>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="What does this make you think?"
            placeholderTextColor={theme.muted}
            multiline
            autoFocus
            maxLength={2000}
            accessibilityLabel="Your note"
            style={[styles.noteInput, { color: theme.fg, borderColor: theme.fg + '33', backgroundColor: theme.bg }]}
          />
          <Text style={[styles.meta, styles.noteCount, { color: theme.muted }]}>
            Only you can see your notes · {text.length}/2000
          </Text>
        </Animated.View>
      </View>
    </Modal>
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
  noteRow: { flexDirection: 'row', gap: 6, alignItems: 'flex-start' },
  noteIcon: { marginTop: 3 },
  note: { flex: 1, fontFamily: FONTS.uiRegular, fontSize: 14, lineHeight: 20 },

  noteRoot: { flex: 1, justifyContent: 'flex-end' },
  noteScrim: { backgroundColor: 'rgba(3,4,6,0.5)' },
  noteSheet: { borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl, paddingHorizontal: 18, paddingTop: 14, gap: 12 },
  noteHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 40 },
  noteCancel: { fontFamily: FONTS.uiSemiBold, fontSize: 15 },
  noteTitle: { fontFamily: FONTS.serifBold, fontSize: 18 },
  noteSave: {
    height: 36, paddingHorizontal: 16, borderRadius: RADIUS.md, alignItems: 'center', justifyContent: 'center',
    backgroundColor: PALETTE.accent, borderColor: PALETTE.ink, borderWidth: 2,
  },
  noteSaveText: { fontFamily: FONTS.uiBold, fontSize: 15, color: PALETTE.onAccent },
  notePassage: { flexDirection: 'row', gap: 12 },
  notePassageText: { flex: 1 },
  noteInput: {
    minHeight: 120, maxHeight: 220, borderWidth: 1, borderRadius: RADIUS.md,
    paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12,
    fontFamily: FONTS.uiRegular, fontSize: 16, lineHeight: 22, textAlignVertical: 'top',
  },
  noteCount: { textAlign: 'right' },
});
