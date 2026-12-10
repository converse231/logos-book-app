import type { HostInstance } from 'react-native';
import * as Sharing from 'expo-sharing';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutChangeEvent,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { captureRef } from 'react-native-view-shot';
import * as MediaLibrary from 'expo-media-library';
import * as Haptics from 'expo-haptics';
import { CENTER_COLUMN_FILL } from '@/theme/layout';
import { CardTextColor } from '@/services/cardColors';
import { CardColorPicker, PreviewChecker } from '@/components/shared/CardColorPicker';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, PALETTE, BORDER_WIDTH, RADIUS } from '@/theme/tokens';
import { BookFormat } from '@/services/types';
import { ReviewShareCanvas, ReviewCardStats, ReviewCardLayout } from '@/components/shared/ReviewShareCanvas';
import { PrimaryButton } from '@/components/shared/PrimaryButton';
import { HeaderIconButton } from '@/components/shared/ScreenHeader';

type Mode = 'transparent' | 'dark';
type SaveStatus = 'idle' | 'working' | 'saved' | 'denied' | 'error';

const CAPTURE_WIDTH = 1080;
const CARD_RATIO = 1.25;

// Review share composer. Mirrors the session share-card flow: one canvas, two
// outputs (transparent overlay PNG / dark card), two layouts (with cover / no
// cover). Capture + save require a dev build (not Expo Go).
export default function ShareReview() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [area, setArea] = useState({ w: 0, h: 0 });

  const p = useLocalSearchParams<{
    rating?: string; body?: string; bookTitle?: string; author?: string;
    cover?: string; reviewer?: string; format?: string;
  }>();

  const mode: Mode = 'transparent'; // overlay only — the dark "Card" option was removed
  const [layout, setLayout] = useState<ReviewCardLayout>('cover');
  const [textColor, setTextColor] = useState<CardTextColor>('white');
  const [status, setStatus] = useState<SaveStatus>('idle');

  const shotRef = useRef<HostInstance>(null);
  const [perm, requestPerm] = MediaLibrary.usePermissions({ writeOnly: true, granularPermissions: ['photo'] });

  useEffect(() => { setStatus('idle'); }, [layout, textColor]);

  const review: ReviewCardStats = {
    rating: Number(p.rating ?? 0),
    body: p.body ?? '',
    bookTitle: p.bookTitle ?? '',
    author: p.author ?? '',
    coverUrl: p.cover || null,
    reviewerName: p.reviewer || 'A reader',
    format: (p.format as BookFormat) || undefined,
  };

  const previewW = useMemo(() => {
    if (!area.w || !area.h) return 0;
    const byWidth = area.w - 28;
    // area.h includes the preview area's own padding (12 + 12) and the card sits
    // in a box with 10 each side: 28 alone sized it 16px too tall, and the
    // overflow cut the card's top and bottom edges off.
    const byHeight = (area.h - 24 - 20 - 4) / CARD_RATIO;
    return Math.max(120, Math.min(byWidth, byHeight, 300));
  }, [area]);

  const onPreviewLayout = (e: LayoutChangeEvent) =>
    setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });

  const capture = () => captureRef(shotRef, { format: 'png', quality: 1, result: 'tmpfile' });

  const saveToPhotos = async () => {
    if (status === 'working') return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setStatus('working');
    // See share-card.tsx — name the step so a failure says which half broke.
    let step: 'render' | 'save' = 'render';
    try {
      const granted = perm?.granted ? perm : await requestPerm();
      if (!granted.granted) { setStatus('denied'); return; }
      const uri = await capture();
      step = 'save';
      // See share-card.tsx — the root `saveToLibraryAsync` throws on SDK 57.
      await MediaLibrary.Asset.create(uri);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setStatus('saved');
    } catch (err) {
      console.warn(`[share-review] ${step} failed:`, err);
      setStatus('error');
    }
  };

  const onShare = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const msg = `${'★'.repeat(Math.round(review.rating))} ${review.bookTitle} — my review on Quire.`;
    try {
      const uri = await capture();
      // RN's Share drops `url` on Android, so the card went out as text only.
      if (Platform.OS === 'ios') await Share.share({ url: uri, message: msg });
      else await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Share your review' });
    } catch (err) {
      console.warn('[share-review] share failed, sending text', err);
      try { await Share.share({ message: msg }); } catch (e) { console.warn('[share-review] text share failed', e); }
    }
  };

  const statusLine: Record<SaveStatus, string> = {
    idle: mode === 'transparent' ? 'Saves a transparent PNG you can drop over your story.' : 'Saves a 1080×1350 card to your photos.',
    working: 'Saving…',
    saved: 'Saved to Photos.',
    denied: 'Photo access is off. Enable it in Settings to save.',
    error: 'Could not save. Try again.',
  };

  return (
    <View style={[styles.root, { backgroundColor: t.bg, paddingTop: insets.top + 8 }]}>
      {/* Clamped to the centred reading column — the preview is sized off the
          measured area, so this also keeps the card from ballooning on a tablet. */}
      <View style={styles.column}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>Share your review</Text>
        <HeaderIconButton icon="close" accessibilityLabel="Close" onPress={() => router.back()} />
      </View>

      <View style={styles.previewArea} onLayout={onPreviewLayout}>
        {previewW > 0 ? (
          <View style={[styles.previewBox, { width: previewW + 20 }]}>
            {mode === 'transparent' ? <PreviewChecker textColor={textColor} /> : null}
            <ReviewShareCanvas mode={mode} layout={layout} review={review} textColor={textColor} width={previewW} />
          </View>
        ) : null}
      </View>

      <View style={styles.controls}>
        <SegGroup
          label="STYLE"
          value={layout}
          options={[{ key: 'cover', label: 'With cover' }, { key: 'minimal', label: 'No cover' }]}
          onChange={(v) => setLayout(v as ReviewCardLayout)}
          t={t}
        />
        <CardColorPicker value={textColor} onChange={setTextColor} />
      </View>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <PrimaryButton
          label={status === 'saved' ? 'Saved' : 'Save to Photos'}
          icon={status === 'saved' ? 'checkmark' : 'download-outline'}
          onPress={saveToPhotos}
          loading={status === 'working'}
          accessibilityLabel="Save to Photos"
        />

        <PrimaryButton
          label="Share"
          icon="share-social-outline"
          variant="secondary"
          size="md"
          onPress={onShare}
          accessibilityLabel="Share your review"
        />

        <Text style={[styles.note, { color: status === 'denied' || status === 'error' ? t.danger : t.textTer }]}>
          {statusLine[status]}
        </Text>
      </View>

      </View>

      {/* Off-screen full-res capture target. Deliberately OUTSIDE the clamped
          column — it must not inherit the column's maxWidth. */}
      <View style={styles.offscreen} pointerEvents="none">
        <ReviewShareCanvas ref={shotRef} mode={mode} layout={layout} review={review} textColor={textColor} width={CAPTURE_WIDTH} />
      </View>
    </View>
  );
}

function SegGroup({
  label, value, options, onChange, t,
}: {
  label: string;
  value: string;
  options: { key: string; label: string }[];
  onChange: (key: string) => void;
  t: ReturnType<typeof useTheme>;
}) {
  return (
    <View style={styles.segGroup}>
      <Text style={[styles.segGroupLabel, { color: t.textSec }]}>{label}</Text>
      <View style={[styles.segTrack, { backgroundColor: t.bgSec, borderColor: t.border }]}>
        {options.map((o) => {
          const active = o.key === value;
          return (
            <Pressable
              key={o.key}
              onPress={() => { Haptics.selectionAsync(); onChange(o.key); }}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[styles.segItem, active && { backgroundColor: t.accent }]}
            >
              <Text style={[styles.segItemText, { color: active ? PALETTE.onAccent : t.textSec }]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}


const styles = StyleSheet.create({
  root: { flex: 1 },
  column: CENTER_COLUMN_FILL,
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20 },
  title: { fontFamily: FONTS.uiBold, fontSize: 22 },

  previewArea: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', paddingVertical: 12, marginTop: 12 },
  previewBox: { borderRadius: RADIUS.md, overflow: 'hidden', padding: 10, alignItems: 'center', justifyContent: 'center' },

  controls: { paddingHorizontal: 20, paddingTop: 6, gap: 10 },
  segGroup: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  segGroupLabel: { width: 92, fontFamily: FONTS.monoBold, fontSize: 11, letterSpacing: 1 },
  segTrack: { flex: 1, flexDirection: 'row', height: 42, padding: 3, gap: 3, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH },
  segItem: { flex: 1, borderRadius: RADIUS.md, alignItems: 'center', justifyContent: 'center' },
  segItemText: { fontFamily: FONTS.uiSemiBold, fontSize: 14 },

  footer: { paddingHorizontal: 24, paddingTop: 14, gap: 12 },
  note: { fontFamily: FONTS.uiRegular, fontSize: 12, textAlign: 'center', marginTop: 2 },
  offscreen: { position: 'absolute', left: -100000, top: 0 },
});
