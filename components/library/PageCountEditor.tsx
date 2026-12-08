import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, INK, PALETTE, BORDER_WIDTH, BORDER_WIDTH_THICK, RADIUS } from '@/theme/tokens';
import { KeyboardLift } from '@/components/shared/KeyboardLift';
import { PressBlock } from '@/components/shared/PressBlock';
import { PressRow } from '@/components/shared/PressRow';
import { NumberField } from '@/components/session/NumberField';

// "How long is your copy?" — the reader's own page count for a book: their
// edition's real length, or where the story ends before the appendix. Same
// dialog shape as FinishedDatePicker. Saving null goes back to the catalog count.
export function PageCountEditor({
  visible,
  current,
  catalog,
  onClose,
  onSave,
}: {
  visible: boolean;
  /** The length in use now (override or catalog). */
  current: number | null;
  /** The catalog's count, offered as the reset target. */
  catalog: number | null;
  onClose: () => void;
  onSave: (pageCount: number | null) => Promise<void>;
}) {
  const t = useTheme();
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) setValue(current ? String(current) : '');
  }, [visible, current]);

  const n = parseInt(value, 10);
  const valid = Number.isFinite(n) && n >= 1 && n <= 20000;

  const save = async (pageCount: number | null) => {
    if (saving) return;
    setSaving(true);
    try {
      await onSave(pageCount);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardLift style={[styles.scrim, { backgroundColor: t.scrim }]}>
        {/* Scrim is a SIBLING of the panel, never its parent (VoiceOver). */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[styles.panel, { backgroundColor: t.bg, borderColor: t.border }]}>
          <Text style={[styles.title, { color: t.text }]}>How long is your copy?</Text>
          <Text style={[styles.sub, { color: t.textSec }]}>
            Use your edition&rsquo;s page count, or the page where the story ends if the rest is notes and extras.
            Pages you&rsquo;ve read don&rsquo;t change.
          </Text>

          <NumberField
            label="Pages"
            value={value}
            onChange={setValue}
            placeholder={catalog ? String(catalog) : undefined}
            autoFocus
            accessibilityLabel="Number of pages"
          />

          {catalog && current !== catalog ? (
            <Pressable
              onPress={() => save(null)}
              disabled={saving}
              accessibilityRole="button"
              hitSlop={8}
              style={({ pressed }) => [styles.reset, pressed && { opacity: 0.6 }]}
            >
              <Text style={[styles.resetText, { color: t.accentText }]}>Use the listed {catalog} pages</Text>
            </Pressable>
          ) : null}

          <View style={styles.actions}>
            <PressRow
              onPress={onClose}
              accessibilityLabel="Cancel"
              tint={['transparent', t.bgTer]}
              containerStyle={styles.cancelWrap}
              style={[styles.cancelBtn, { borderColor: t.border }]}
            >
              <Text style={[styles.cancelText, { color: t.text }]}>CANCEL</Text>
            </PressRow>
            <PressBlock
              onPress={() => valid && save(n)}
              disabled={!valid || saving}
              emphasis="primary"
              accessibilityLabel="Save page count"
              containerStyle={styles.confirmWrap}
              style={[styles.confirmBtn, { backgroundColor: t.accent, opacity: valid ? 1 : 0.5 }]}
            >
              {saving ? (
                <ActivityIndicator size="small" color={PALETTE.onAccent} />
              ) : (
                <Text style={styles.confirmText}>SAVE</Text>
              )}
            </PressBlock>
          </View>
        </View>
      </KeyboardLift>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  panel: { width: '100%', maxWidth: 380, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH_THICK, padding: 20, gap: 12, boxShadow: `6px 6px 0px ${INK}` },
  title: { fontFamily: FONTS.displayBold, fontSize: 22, letterSpacing: -0.3 },
  sub: { fontFamily: FONTS.uiRegular, fontSize: 14, lineHeight: 20 },
  reset: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' },
  resetText: { fontFamily: FONTS.uiSemiBold, fontSize: 14 },
  actions: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 4 },
  cancelWrap: { flex: 1, borderRadius: RADIUS.md, overflow: 'hidden' },
  cancelBtn: { height: 52, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center' },
  cancelText: { fontFamily: FONTS.uiBold, fontSize: 14, letterSpacing: 0.8 },
  confirmWrap: { flex: 1 },
  confirmBtn: {
    height: 52, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH_THICK, borderColor: INK,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8,
  },
  confirmText: { fontFamily: FONTS.uiBold, fontSize: 14, letterSpacing: 1, color: PALETTE.onAccent },
});
