import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, RADIUS, BORDER_WIDTH } from '@/theme/tokens';
import type { FreeBook } from '@/lib/reader/gutenberg';
import { buyLinks, findOnGutenberg, findOpenLibraryLoan, type OpenLibraryLoan } from '@/lib/bookAvailability';

// "Get this book": where a reader can get a copy, shown while they're deciding
// (the catalog preview) and on Wishlist books (wanted, not owned).
//
// A public-domain book on Project Gutenberg reads free in Quire, one tap. For
// anything else Quire says plainly that it can't offer it (likely still under
// copyright) and points to a free library loan when Open Library has one, then
// to shops. Links open in the in-app browser; Quire earns nothing from them.

export function GetThisBook({ title, authors, isbn13 }: { title: string; authors: string[]; isbn13?: string | null }) {
  const t = useTheme();
  const router = useRouter();
  const opening = useRef(0);
  // undefined = checking, null = not on Gutenberg, 'unknown' = the check failed
  // (offline): then no claim either way, just the links.
  const [free, setFree] = useState<FreeBook | null | 'unknown' | undefined>(undefined);
  const [loan, setLoan] = useState<OpenLibraryLoan | null | undefined>(undefined);

  useEffect(() => {
    const ctrl = new AbortController();
    findOnGutenberg(title, authors, ctrl.signal)
      .then(setFree)
      .catch((e) => {
        if (!ctrl.signal.aborted) {
          console.warn('[get-this-book] gutenberg check failed', e);
          setFree('unknown');
        }
      });
    findOpenLibraryLoan(title, authors, isbn13, ctrl.signal)
      .then(setLoan)
      .catch((e) => {
        if (!ctrl.signal.aborted) {
          console.warn('[get-this-book] open library check failed', e);
          setLoan(null);
        }
      });
    return () => ctrl.abort();
    // authors is an array prop; its first entry is what the lookups use.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, authors[0], isbn13]);

  const open = async (url: string) => {
    Haptics.selectionAsync();
    try {
      await WebBrowser.openBrowserAsync(url);
    } catch (e) {
      console.warn('[get-this-book] could not open', url, e);
    }
  };

  const links = buyLinks(title, authors, isbn13);

  return (
    <View style={styles.wrap}>
      <Text style={[styles.kicker, { color: t.textSec }]} accessibilityRole="header">GET THIS BOOK</Text>

      {free === undefined ? (
        <View style={styles.checking}>
          <ActivityIndicator size="small" color={t.accentText} />
          <Text style={[styles.checkingText, { color: t.textSec }]}>Checking where to find it…</Text>
        </View>
      ) : free === 'unknown' ? null : free ? (
        // Public domain: read it right here.
        <Pressable
          onPress={() => {
            if (Date.now() - opening.current < 1000) return; // one sheet, one download
            opening.current = Date.now();
            Haptics.selectionAsync();
            router.push(
              `/(modals)/import-epub?classic=${free.id}&title=${encodeURIComponent(free.title)}&author=${encodeURIComponent(free.author ?? '')}` as Href,
            );
          }}
          accessibilityRole="button"
          accessibilityLabel={`Read ${title} free in Quire. Public domain, from Project Gutenberg`}
          style={({ pressed }) => [styles.freeCard, { borderColor: t.accent, backgroundColor: t.accentMuted }, pressed && { opacity: 0.8 }]}
        >
          <Ionicons name="book" size={22} color={t.accentText} />
          <View style={styles.freeText}>
            <Text style={[styles.freeTitle, { color: t.text }]}>Read it free in Quire</Text>
            <Text style={[styles.freeSub, { color: t.textSec }]}>Public domain · from Project Gutenberg</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={t.accentText} />
        </Pressable>
      ) : (
        // The disclaimer: say what Quire can't do before offering what can be done.
        <View style={[styles.note, { backgroundColor: t.bgTer }]}>
          <Ionicons name="information-circle-outline" size={18} color={t.textSec} />
          <Text style={[styles.noteText, { color: t.textSec }]}>
            <Text style={{ fontFamily: FONTS.uiBold, color: t.text }}>Not free to read here. </Text>
            Quire’s free books are public domain only, and this one is likely still under copyright. Borrow or buy a copy, then track your reading in Quire.
          </Text>
        </View>
      )}

      {free === undefined ? null : (
        <View style={[styles.links, { borderColor: t.border, backgroundColor: t.bgSec }]}>
          {(!free || free === 'unknown') && loan ? (
            <LinkRow
              icon="library-outline"
              label={loan.access === 'borrowable' ? 'Borrow free from Open Library' : 'Read free on Open Library'}
              sub={loan.access === 'borrowable' ? 'Free account · read in their app or browser' : 'Read in your browser'}
              onPress={() => open(loan.url)}
              first
            />
          ) : null}
          <LinkRow
            icon="storefront-outline"
            label="Buy from an independent bookshop"
            sub="Bookshop.org"
            onPress={() => open(links.bookshop)}
            first={(!!free && free !== 'unknown') || !loan}
          />
          <LinkRow icon="cart-outline" label="Buy on Amazon" onPress={() => open(links.amazon)} />
        </View>
      )}
    </View>
  );
}

function LinkRow({ icon, label, sub, onPress, first }: {
  icon: keyof typeof Ionicons.glyphMap; label: string; sub?: string; onPress: () => void; first?: boolean;
}) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={`${label}${sub ? `, ${sub}` : ''}. Opens in a browser`}
      style={({ pressed }) => [
        styles.linkRow,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border },
        pressed && { backgroundColor: t.bgTer },
      ]}
    >
      <Ionicons name={icon} size={19} color={t.accentText} />
      <View style={styles.linkText}>
        <Text style={[styles.linkLabel, { color: t.text }]}>{label}</Text>
        {sub ? <Text style={[styles.linkSub, { color: t.textTer }]}>{sub}</Text> : null}
      </View>
      <Ionicons name="open-outline" size={16} color={t.textTer} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  kicker: { fontFamily: FONTS.monoBold, fontSize: 11, letterSpacing: 1 },
  checking: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  checkingText: { fontFamily: FONTS.uiMedium, fontSize: 13 },
  freeCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 14, paddingVertical: 12,
    borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH,
  },
  freeText: { flex: 1, gap: 2 },
  freeTitle: { fontFamily: FONTS.uiBold, fontSize: 15 },
  freeSub: { fontFamily: FONTS.uiRegular, fontSize: 12.5 },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, borderRadius: RADIUS.md },
  noteText: { flex: 1, fontFamily: FONTS.uiRegular, fontSize: 13, lineHeight: 19 },
  links: { borderRadius: RADIUS.md, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingHorizontal: 14, paddingVertical: 8 },
  linkText: { flex: 1, gap: 1 },
  linkLabel: { fontFamily: FONTS.uiSemiBold, fontSize: 14 },
  linkSub: { fontFamily: FONTS.uiRegular, fontSize: 12 },
});
