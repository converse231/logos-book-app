import { forwardRef, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Share, StyleSheet, Text, View, type HostInstance, type LayoutChangeEvent } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Sharing from 'expo-sharing';
import * as MediaLibrary from 'expo-media-library';
import * as Haptics from 'expo-haptics';
import { captureRef } from 'react-native-view-shot';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS } from '@/theme/tokens';
import { CENTER_COLUMN_FILL } from '@/theme/layout';
import { PrimaryButton } from '@/components/shared/PrimaryButton';
import { HeaderIconButton } from '@/components/shared/ScreenHeader';
import { LevelNameBadge } from '@/components/shared/LevelNameBadge';
import { Bookcase, CASE, computeCase } from '@/components/shelf/Bookcase';
import { useShelf, pagesOf, type ShelfData } from '@/components/shelf/useShelf';
import { wallById } from '@/components/shelf/finishes';
import { inkOn } from '@/lib/shelf/shelf';

// The shelf as a picture: the whole case, or one shelf of it, on the reader's
// wall, plain paper, or nothing (a transparent PNG to lay over a story).

type Layout = 'whole' | 'one';
type Bg = 'wall' | 'paper' | 'clear';

const INK = '#241E19';
const PAPER = '#F6EEDF';
const CAPTURE_WIDTH = 1080;
const RATIO = 1.25;
/** The case is laid out at this width and scaled into the card. */
const CASE_W = 340;
const H = 148;

export default function ShareShelf() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const shelf = useShelf({ colours: false });
  const [layout, setLayout] = useState<Layout>('whole');
  const [bg, setBg] = useState<Bg>('wall');
  const [row, setRow] = useState(0);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const [status, setStatus] = useState<'idle' | 'working' | 'saved' | 'denied' | 'error'>('idle');
  const shotRef = useRef<HostInstance>(null);
  const [perm, requestPerm] = MediaLibrary.usePermissions({ writeOnly: true, granularPermissions: ['photo'] });

  const geo = shelf.books ? computeCase(shelf, CASE_W, H) : null;
  const booked = geo ? geo.rows.map((r, i) => (r.items.length ? i : -1)).filter((i) => i >= 0) : [];
  const firstBooked = booked[0] ?? 0;
  useEffect(() => setStatus('idle'), [layout, bg, row]);
  // Start "one shelf" on a shelf that has books on it.
  useEffect(() => setRow(firstBooked), [firstBooked]);

  const previewW = area.w && area.h ? Math.max(140, Math.min(area.w - 40, (area.h - 20) / RATIO, 320)) : 0;

  const capture = () => captureRef(shotRef, { format: 'png', quality: 1, result: 'tmpfile' });
  const save = async () => {
    if (status === 'working') return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setStatus('working');
    let step: 'render' | 'save' = 'render';
    try {
      const granted = perm?.granted ? perm : await requestPerm();
      if (!granted.granted) return setStatus('denied');
      const uri = await capture();
      step = 'save';
      await MediaLibrary.Asset.create(uri);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setStatus('saved');
    } catch (e) {
      console.warn(`[share-shelf] ${step} failed:`, e);
      setStatus('error');
    }
  };
  const share = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      const uri = await capture();
      if (Platform.OS === 'ios') await Share.share({ url: uri, message: 'My shelf on Quire. Track every page you read.' });
      else await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Share your shelf' });
    } catch (e) {
      console.warn('[share-shelf] share failed', e);
    }
  };

  const note = {
    idle: bg === 'clear' ? 'A transparent PNG you can drop over your story.' : 'Saves a picture of your shelf.',
    working: 'Saving…',
    saved: 'Saved to Photos.',
    denied: 'Photo access is off. Enable it in Settings to save.',
    error: 'Could not save. Try again.',
  }[status];

  const card = (w: number) => <ShelfCard shelf={shelf} width={w} layout={layout} row={row} bg={bg} />;

  return (
    <View style={[styles.root, { backgroundColor: t.bg, paddingTop: insets.top + 8 }]}>
      <View style={styles.column}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: t.text }]}>Share your shelf</Text>
          <HeaderIconButton icon="close" accessibilityLabel="Close" onPress={() => router.back()} />
        </View>

        <View style={styles.preview} onLayout={(e: LayoutChangeEvent) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
          {previewW && shelf.books ? (
            <View style={[styles.previewBox, { borderColor: t.border, backgroundColor: bg === 'clear' ? t.bgTer : 'transparent' }]}>
              {card(previewW)}
            </View>
          ) : (
            <Text style={[styles.note, { color: t.textSec }]}>{shelf.loadFailed ? 'Couldn’t load your shelf.' : 'Setting out your books…'}</Text>
          )}
        </View>

        <View style={styles.controls}>
          <Picker
            options={[{ id: 'whole', name: 'Whole case' }, { id: 'one', name: 'One shelf' }]}
            value={layout}
            onPick={setLayout}
          />
          {layout === 'one' && booked.length > 1 ? (
            <Picker options={booked.map((i, n) => ({ id: i, name: `Shelf ${n + 1}` }))} value={row} onPick={setRow} />
          ) : null}
          <Picker
            options={[{ id: 'wall', name: 'Your wall' }, { id: 'paper', name: 'Paper' }, { id: 'clear', name: 'Clear' }]}
            value={bg}
            onPick={setBg}
          />
        </View>

        <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
          <PrimaryButton
            label={status === 'saved' ? 'Saved' : 'Save to Photos'}
            icon={status === 'saved' ? 'checkmark' : 'download-outline'}
            onPress={save}
            loading={status === 'working'}
            disabled={!shelf.books}
            accessibilityLabel="Save to Photos"
          />
          <PrimaryButton label="Share" icon="share-social-outline" variant="secondary" size="md" onPress={share} disabled={!shelf.books} />
          <Text style={[styles.note, { color: status === 'denied' || status === 'error' ? t.danger : t.textTer }]}>{note}</Text>
        </View>
      </View>

      {/* Full-size capture target, off screen. */}
      {shelf.books ? (
        <View style={styles.offscreen} pointerEvents="none">
          <ShelfCard ref={shotRef} shelf={shelf} width={CAPTURE_WIDTH} layout={layout} row={row} bg={bg} />
        </View>
      ) : null}
    </View>
  );
}

const ShelfCard = forwardRef<HostInstance, { shelf: ShelfData; width: number; layout: Layout; row: number; bg: Bg }>(
  function ShelfCard({ shelf, width, layout, row, bg }, ref) {
    const W = width;
    const h = W * RATIO;
    const k = W / 360;
    const wall = wallById(shelf.doc.wall).color;
    const face = bg === 'wall' ? wall : bg === 'paper' ? PAPER : null;
    const fg = face ? inkOn(face) : '#FCF8ED';
    const geo = computeCase(shelf, CASE_W, H);
    const caseH = layout === 'one' ? CASE.crown + geo.air + H + CASE.board + CASE.base : geo.height;
    // Room for the case between the nameplate and the footer.
    const top = 96 * k;
    const foot = 44 * k;
    const s = Math.min((W - 36 * k) / CASE_W, (h - top - foot) / caseH);
    const floorY = top + caseH * s;
    const visible = shelf.visible;
    const pages = visible.reduce((n, b) => n + (b.format === 'audiobook' ? 0 : pagesOf(b) ?? 0), 0);
    const name = shelf.profile?.displayName || shelf.profile?.username || null;
    const shadow = face ? undefined : { textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 6 * k };

    return (
      <View ref={ref} collapsable={false} style={{ width: W, height: h, backgroundColor: face ?? 'transparent', overflow: 'hidden' }}>
        {face ? <View style={[styles.cardFloor, { top: floorY - 2 * k, borderTopWidth: 2 * k, backgroundColor: shade(face) }]} /> : null}
        <View style={{ position: 'absolute', left: 22 * k, right: 22 * k, top: 22 * k, gap: 6 * k }}>
          <Text style={[{ fontFamily: FONTS.serifBold, fontSize: 26 * k, color: fg, letterSpacing: -0.3 }, shadow]} numberOfLines={1}>
            {name ? `${name}’s shelf` : 'My shelf'}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 * k }}>
            {shelf.profile && k < 1.5 ? <LevelNameBadge levelName={shelf.profile.levelName} size="sm" /> : null}
            <Text style={[{ fontFamily: FONTS.monoMedium, fontSize: 10.5 * k, letterSpacing: 0.6, color: fg, opacity: 0.85 }, shadow]}>
              {`${visible.length} ${visible.length === 1 ? 'BOOK' : 'BOOKS'}${pages ? ` · ${pages.toLocaleString()} PAGES` : ''}`}
              {shelf.profile && k >= 1.5 ? ` · ${shelf.profile.levelName.toUpperCase()}` : ''}
            </Text>
          </View>
        </View>
        <View
          style={{
            position: 'absolute', left: (W - CASE_W * s) / 2, top, width: CASE_W, height: caseH,
            transformOrigin: 'left top', transform: [{ scale: s }],
          }}
        >
          <Bookcase shelf={shelf} width={CASE_W} H={H} only={layout === 'one' ? row : undefined} />
        </View>
        <Text style={[styles.brand, { bottom: 16 * k, fontSize: 10 * k, color: face ? inkOn(shade(face)) : fg }, shadow]}>
          QUIRE · TRACK EVERY PAGE
        </Text>
      </View>
    );
  }
);

function shade(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return '#' + [16, 8, 0].map((b) => Math.round(((n >> b) & 255) * 0.86).toString(16).padStart(2, '0')).join('');
}

function Picker<T extends string | number>({ options, value, onPick }: { options: { id: T; name: string }[]; value: T; onPick: (v: T) => void }) {
  const t = useTheme();
  return (
    <View style={[styles.seg, { borderColor: t.border, backgroundColor: t.bgTer }]} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o.id === value;
        return (
          <Pressable
            key={String(o.id)}
            onPress={() => {
              if (on) return;
              Haptics.selectionAsync();
              onPick(o.id);
            }}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            style={[styles.segItem, on && { backgroundColor: '#F3C24C', borderColor: t.border, borderWidth: 1.5 }]}
          >
            <Text style={[styles.segText, { color: on ? INK : t.textSec }]} numberOfLines={1}>{o.name}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  column: { ...CENTER_COLUMN_FILL, flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20 },
  title: { fontFamily: FONTS.uiBold, fontSize: 22 },
  preview: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 10 },
  previewBox: { borderWidth: 2, borderRadius: 6, overflow: 'hidden' },
  controls: { paddingHorizontal: 20, gap: 10 },
  seg: { flexDirection: 'row', borderWidth: 2, borderRadius: 12, padding: 2 },
  segItem: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  segText: { fontFamily: FONTS.uiSemiBold, fontSize: 13.5 },
  footer: { paddingHorizontal: 24, paddingTop: 14, gap: 12 },
  note: { fontFamily: FONTS.uiRegular, fontSize: 12, textAlign: 'center', marginTop: 2 },
  offscreen: { position: 'absolute', left: -100000, top: 0 },
  cardFloor: { position: 'absolute', left: 0, right: 0, bottom: 0, borderColor: INK },
  brand: { position: 'absolute', left: 0, right: 0, textAlign: 'center', fontFamily: FONTS.monoMedium, letterSpacing: 1.6, opacity: 0.5 },
});
