import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, INK, BORDER_WIDTH, BORDER_WIDTH_THICK, RADIUS, NO_FONT_PAD } from '@/theme/tokens';

// A labelled, digits-only number box with a pencil mark: the editable values on
// session review and the "I read today" details step.
export function NumberField({
  label,
  value,
  onChange,
  hint,
  placeholder,
  autoFocus,
  accessibilityLabel,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  placeholder?: string;
  autoFocus?: boolean;
  accessibilityLabel: string;
}) {
  const t = useTheme();
  return (
    <View style={[styles.field, { backgroundColor: t.bgSec, borderColor: t.border }]}>
      <View style={styles.left}>
        <Text style={[styles.label, { color: t.textSec }]}>{label.toUpperCase()}</Text>
        <View style={styles.valueRow}>
          <TextInput
            value={value}
            onChangeText={(v) => onChange(v.replace(/[^0-9]/g, ''))}
            keyboardType="number-pad"
            returnKeyType="done"
            selectTextOnFocus
            autoFocus={autoFocus}
            maxLength={5}
            placeholder={placeholder}
            placeholderTextColor={t.textTer}
            accessibilityLabel={accessibilityLabel}
            style={[styles.input, { color: t.text }]}
          />
          {hint ? <Text style={[styles.hint, { color: t.textTer }]}>{hint}</Text> : null}
        </View>
      </View>
      <View style={[styles.pencil, { backgroundColor: t.accentMuted, borderColor: t.border }]}>
        <Ionicons name="pencil" size={12} color={t.accentText} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 14, paddingVertical: 11,
    borderWidth: BORDER_WIDTH_THICK, borderRadius: RADIUS.md,
    boxShadow: `3px 3px 0px ${INK}`,
  },
  left: { flex: 1 },
  label: { fontFamily: FONTS.mono, fontSize: 11, letterSpacing: 1.2 },
  valueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 7 },
  input: {
    fontFamily: FONTS.monoBold, fontSize: 24, padding: 0, minWidth: 62,
    fontVariant: ['tabular-nums'], ...NO_FONT_PAD,
  },
  hint: { fontFamily: FONTS.mono, fontSize: 12 },
  pencil: { width: 26, height: 26, borderRadius: RADIUS.sm, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center' },
});
