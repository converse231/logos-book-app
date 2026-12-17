import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, BackHandler, FlatList, PanResponder, Pressable, StyleSheet, Text, TextInput, View,
  useWindowDimensions,
} from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import Svg, { Path, Polygon } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useApi } from '@/services/ApiContext';
import type { UserBook } from '@/services/types';
import { FONTS } from '@/theme/tokens';
import { BookCover } from '@/components/shared/BookCover';
import { useImageLab } from '@/components/shelf/ImageLab';
import {
  palette, quadRatio, squareToQuad, turnQuad, uprightQuad, type Pt, type Quad,
} from '@/lib/shelf/shelf';
import { getSpines, saveSpine } from '@/lib/shelf/store';

// Photograph a spine, drag four corners onto it, and get it back straight.
//
// With ?userBookId the spine is for that book and the screen closes when saved.
// Without, it is the shelf-scan flow: one photo of a real shelf, then crop spine
// after spine, choosing the book each one belongs to. The next crop starts
// beside the last, because that is where the next spine is.

const CREAM = '#F7EFE0';
const INK = '#241E19';
const CORAL = '#F0764F';
const OUT_H = 900;
const LOUPE = 112;
const ZOOM = 2.6;

type Step = 'pick' | 'crop' | 'working' | 'result' | 'assign';
interface Photo { src: string; uri: string; w: number; h: number }

const START: Quad = [
  { x: 0.43, y: 0.12 }, { x: 0.57, y: 0.12 }, { x: 0.57, y: 0.88 }, { x: 0.43, y: 0.88 },
];
const clamp = (v: number) => Math.max(0, Math.min(1, v));

export default function ShelfSpineScreen() {
  const api = useApi();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { userBookId } = useLocalSearchParams<{ userBookId?: string }>();
  const lab = useImageLab();

  const [step, setStep] = useState<Step>('pick');
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [quad, setQuad] = useState<Quad>(START);
  const [turned, setTurned] = useState(false);
  const [result, setResult] = useState<{ base64: string; ratio: number; color: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);

  // ── Getting a photo ─────────────────────────────────────────────────────────
  const take = async (from: 'camera' | 'library') => {
    setError(null);
    try {
      if (from === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          setError('Quire needs the camera to photograph spines. You can allow it in Settings, or choose a photo instead.');
          return;
        }
      }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.75, base64: true };
      const r = from === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (r.canceled || !r.assets[0]?.base64) return;
      const a = r.assets[0];
      setPhoto({ src: `data:image/jpeg;base64,${a.base64}`, uri: a.uri, w: a.width, h: a.height });
      setQuad(START);
      setTurned(false);
      setStep('crop');
    } catch (e) {
      console.warn('[shelf-spine] picker failed', e);
      setError('That photo could not be opened. Try another.');
    }
  };

  // ── The crop area: the photo fitted, corners in 0–1 image coordinates ───────
  const area = { w: width - 32, h: height - insets.top - insets.bottom - 210 };
  const fit = useMemo(() => {
    if (!photo) return { x: 0, y: 0, w: 1, h: 1 };
    const s = Math.min(area.w / photo.w, area.h / photo.h);
    const w = photo.w * s;
    const h = photo.h * s;
    return { x: (area.w - w) / 2, y: (area.h - h) / 2, w, h };
  }, [photo, area.w, area.h]);

  // The edge that will become the top of the book (a sideways spine stands up
  // left end first), so the marker never says one thing and the result another.
  const top = photo ? uprightQuad(quad, photo.w, photo.h) : quad;

  const quadRef = useRef(quad);
  quadRef.current = quad;
  const fitRef = useRef(fit);
  fitRef.current = fit;

  const responders = useMemo(
    () =>
      [0, 1, 2, 3].map((i) => {
        let start: Pt = { x: 0, y: 0 };
        return PanResponder.create({
          onStartShouldSetPanResponder: () => true,
          onMoveShouldSetPanResponder: () => true,
          onPanResponderTerminationRequest: () => false,
          onPanResponderGrant: () => {
            start = quadRef.current[i];
            setDragging(i);
            Haptics.selectionAsync();
          },
          onPanResponderMove: (_, g) => {
            const f = fitRef.current;
            const next = [...quadRef.current] as Quad;
            next[i] = { x: clamp(start.x + g.dx / f.w), y: clamp(start.y + g.dy / f.h) };
            setQuad(next);
          },
          onPanResponderRelease: () => setDragging(null),
          onPanResponderTerminate: () => setDragging(null),
        });
      }),
    []
  );

  // ── Straightening ───────────────────────────────────────────────────────────
  const straighten = useCallback(
    async (turn: boolean) => {
      if (!photo) return;
      setStep('working');
      setError(null);
      try {
        const up = uprightQuad(quad, photo.w, photo.h);
        const q = turn ? turnQuad(up) : up;
        const ratio = Math.max(0.03, Math.min(0.6, quadRatio(q, photo.w, photo.h)));
        const w = Math.max(12, Math.round(OUT_H * ratio));
        const { base64, px } = await lab.warp(photo.src, squareToQuad(q), w, OUT_H);
        if (!base64) throw new Error('empty result');
        setResult({ base64, ratio: w / OUT_H, color: palette(px)?.color ?? null });
        setTurned(turn);
        setStep('result');
      } catch (e) {
        console.warn('[shelf-spine] straighten failed', e);
        setError('Could not straighten that. Try the corners again.');
        setStep('crop');
      }
    },
    [photo, quad, lab]
  );

  const keep = async (bookId: string, title: string) => {
    if (!result) return;
    try {
      await saveSpine(bookId, result.base64, result.ratio, result.color);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (userBookId) return router.back();
      // Shelf scan: the next spine is probably just to the right of this one.
      const dx = Math.max(...quad.map((p) => p.x)) - Math.min(...quad.map((p) => p.x));
      setQuad(quad.map((p) => ({ x: clamp(p.x + dx), y: p.y })) as Quad);
      setResult(null);
      setSaved(title);
      setStep('crop');
    } catch (e) {
      console.warn('[shelf-spine] save failed', e);
      setError('Could not save the spine. Is the phone full?');
    }
  };

  // Android back walks the steps backwards before it leaves.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (step === 'assign') setStep('result');
        else if (step === 'result') setStep('crop');
        else if (step === 'crop') setStep('pick');
        else return false;
        return true;
      });
      return () => sub.remove();
    }, [step])
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <StatusBar style="light" />
      {lab.element}

      <View style={styles.top}>
        <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
          <Ionicons name="close" size={28} color={CREAM} />
        </Pressable>
        <Text style={styles.topText} numberOfLines={2} accessibilityRole="header">
          {step === 'crop'
            ? 'Drag the four corners onto one spine'
            : step === 'result'
              ? 'Is it the right way up?'
              : step === 'assign'
                ? 'Which book is this?'
                : 'Photograph a spine'}
        </Text>
      </View>

      {step === 'pick' ? (
        <View style={styles.pick}>
          <View style={styles.hero}>
            <SpineDiagram />
            <Text style={styles.pickTitle}>{userBookId ? 'Photograph the spine' : 'Scan your real shelf'}</Text>
            <Text style={styles.pickBody}>
              {userBookId
                ? 'Stand the book up in good light and shoot its spine straight on.'
                : 'One photo of a row of books fills many spines at once.'}
            </Text>
          </View>
          <View style={styles.steps}>
            {(userBookId
              ? ['Take or choose a photo', 'Drag the four corners onto the spine', 'Check it is the right way up']
              : ['Photograph a row of books', 'Drag the four corners onto one spine', 'Pick the book, then crop the next']
            ).map((line, i) => (
              <View key={i} style={styles.stepRow}>
                <View style={styles.stepNum}><Text style={styles.stepNumText}>{i + 1}</Text></View>
                <Text style={styles.stepText}>{line}</Text>
              </View>
            ))}
          </View>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.actions}>
            <Big label="Take a photo" icon="camera" primary onPress={() => take('camera')} />
            <Big label="Choose from photos" icon="images-outline" onPress={() => take('library')} />
            <Text style={styles.small}>Spine photos stay on this phone.</Text>
          </View>
        </View>
      ) : null}

      {step === 'crop' && photo ? (
        <>
          <View style={{ width: area.w, height: area.h, marginHorizontal: 16 }}>
            <Image source={{ uri: photo.uri }} style={{ position: 'absolute', left: fit.x, top: fit.y, width: fit.w, height: fit.h }} contentFit="fill" transition={0} />
            <Svg width={area.w} height={area.h} style={StyleSheet.absoluteFill} pointerEvents="none">
              <Path
                fillRule="evenodd"
                fill="rgba(0,0,0,0.55)"
                d={`M${fit.x},${fit.y}h${fit.w}v${fit.h}h${-fit.w}Z M${quad.map((p) => `${fit.x + p.x * fit.w},${fit.y + p.y * fit.h}`).join(' L')}Z`}
              />
              <Polygon
                points={quad.map((p) => `${fit.x + p.x * fit.w},${fit.y + p.y * fit.h}`).join(' ')}
                fill="none"
                stroke={CREAM}
                strokeWidth={2}
              />
            </Svg>
            {/* Top edge marker: the side that becomes the top of the book. */}
            <View
              pointerEvents="none"
              style={[styles.topMark, {
                left: fit.x + ((top[0].x + top[1].x) / 2) * fit.w - 16,
                top: fit.y + ((top[0].y + top[1].y) / 2) * fit.h - 26,
              }]}
            >
              <Text style={styles.topMarkText}>TOP</Text>
            </View>
            {quad.map((p, i) => (
              <View
                key={i}
                {...responders[i].panHandlers}
                accessible
                accessibilityLabel={['Top left corner', 'Top right corner', 'Bottom right corner', 'Bottom left corner'][i]}
                accessibilityRole="adjustable"
                style={[styles.handleHit, { left: fit.x + p.x * fit.w - 24, top: fit.y + p.y * fit.h - 24 }]}
              >
                <View style={[styles.handle, dragging === i && styles.handleOn]} />
              </View>
            ))}
            {dragging != null ? (
              <Loupe photo={photo} fit={fit} p={quad[dragging]} left={quad[dragging].x < 0.5} />
            ) : null}
          </View>
          {saved ? <Text style={styles.saved}>{`Saved to ${saved}. Crop the next one, or finish.`}</Text> : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.row}>
            <Pressable onPress={() => (saved ? router.back() : setStep('pick'))} style={styles.ghost} accessibilityRole="button">
              <Text style={styles.ghostText}>{saved ? 'Finish' : 'Retake'}</Text>
            </Pressable>
            <Pressable onPress={() => straighten(false)} style={styles.primary} accessibilityRole="button">
              <Text style={styles.primaryText}>Straighten</Text>
            </Pressable>
          </View>
        </>
      ) : null}

      {step === 'working' ? (
        <View style={styles.center}>
          <ActivityIndicator color={CREAM} size="large" />
          <Text style={styles.small}>Straightening…</Text>
        </View>
      ) : null}

      {step === 'result' && result ? (
        <>
          <View style={styles.center}>
            <Image
              source={{ uri: `data:image/jpeg;base64,${result.base64}` }}
              style={{ height: Math.min(area.h - 20, 520), aspectRatio: result.ratio, borderWidth: 1.5, borderColor: CREAM }}
              contentFit="fill"
              transition={0}
              accessibilityLabel="The straightened spine"
            />
          </View>
          <View style={styles.row}>
            <Pressable onPress={() => setStep('crop')} style={styles.ghost} accessibilityRole="button">
              <Text style={styles.ghostText}>Adjust</Text>
            </Pressable>
            <Pressable onPress={() => straighten(!turned)} style={styles.ghost} accessibilityRole="button" accessibilityLabel="Turn it upside down">
              <Ionicons name="sync" size={18} color={CREAM} />
              <Text style={styles.ghostText}>Turn</Text>
            </Pressable>
            <Pressable
              onPress={() => (userBookId ? keep(userBookId, '') : setStep('assign'))}
              style={styles.primary}
              accessibilityRole="button"
            >
              <Text style={styles.primaryText}>{userBookId ? 'Use it' : 'Choose book'}</Text>
            </Pressable>
          </View>
        </>
      ) : null}

      {step === 'assign' ? <Assign api={api} onPick={(b) => keep(b.id, b.book.title)} /> : null}
    </View>
  );
}

/** A magnified circle around the corner being dragged: a fingertip covers the
 *  very edge it is trying to place. Sits in the opposite top corner. */
function Loupe({ photo, fit, p, left }: { photo: Photo; fit: { x: number; y: number; w: number; h: number }; p: Pt; left: boolean }) {
  return (
    <View pointerEvents="none" style={[styles.loupe, left ? { right: 8 } : { left: 8 }, { width: LOUPE, height: LOUPE, borderRadius: LOUPE / 2 }]}>
      <Image
        source={{ uri: photo.uri }}
        style={{
          position: 'absolute', width: fit.w * ZOOM, height: fit.h * ZOOM,
          left: LOUPE / 2 - p.x * fit.w * ZOOM, top: LOUPE / 2 - p.y * fit.h * ZOOM,
        }}
        contentFit="fill"
        transition={0}
      />
      <View style={styles.crossH} />
      <View style={styles.crossV} />
    </View>
  );
}

function Assign({ api, onPick }: { api: ReturnType<typeof useApi>; onPick: (b: UserBook) => void }) {
  const [books, setBooks] = useState<UserBook[] | null>(null);
  const [has, setHas] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  useEffect(() => {
    api.getUserBooks().then(setBooks).catch((e) => {
      console.warn('[shelf-spine] books', e);
      setBooks([]);
    });
    getSpines().then((s) => setHas(new Set(Object.keys(s))));
  }, [api]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (books ?? [])
      .filter((b) => b.status !== 'want')
      .filter((b) => !needle || b.book.title.toLowerCase().includes(needle) || b.book.authors.join(' ').toLowerCase().includes(needle))
      .sort((a, b) => Number(has.has(a.id)) - Number(has.has(b.id)) || a.book.title.localeCompare(b.book.title));
  }, [books, q, has]);
  if (!books) return <View style={styles.center}><ActivityIndicator color={CREAM} /></View>;
  return (
    <View style={{ flex: 1, paddingHorizontal: 16 }}>
      <TextInput
        value={q}
        onChangeText={setQ}
        placeholder="Search your books"
        placeholderTextColor="#8C8273"
        style={styles.search}
        accessibilityLabel="Search your books"
      />
      <FlatList
        data={list}
        keyExtractor={(b) => b.id}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={<Text style={styles.small}>No books match.</Text>}
        renderItem={({ item }) => (
          <Pressable onPress={() => onPick(item)} style={styles.bookRow} accessibilityRole="button">
            <BookCover url={item.book.coverUrl} title={item.book.title} width={36} />
            <View style={{ flex: 1 }}>
              <Text style={styles.bookTitle} numberOfLines={1}>{item.book.title}</Text>
              <Text style={styles.bookSub} numberOfLines={1}>{item.book.authors[0] ?? ''}</Text>
            </View>
            {has.has(item.id) ? <Ionicons name="camera" size={16} color="#8C8273" accessibilityLabel="Has a spine photo" /> : null}
          </Pressable>
        )}
      />
    </View>
  );
}

/** What the crop looks like: a row of spines, one framed by four corners. */
function SpineDiagram() {
  const books: [number, string][] = [[0.78, '#2D3E5C'], [0.9, '#7A2E2A'], [1, '#C99A2E'], [0.84, '#3F5A3A'], [0.72, '#5B3A5E']];
  return (
    <View style={styles.diagram} accessible={false} importantForAccessibility="no-hide-descendants">
      <View style={styles.diagramRow}>
        {books.map(([h, c], i) => (
          <View key={i} style={[styles.diagramBook, { height: 96 * h, backgroundColor: c }, i === 2 && styles.diagramPicked]}>
            <View style={styles.diagramBand} />
            {i === 2
              ? [{ left: -6, top: -6 }, { right: -6, top: -6 }, { right: -6, bottom: -6 }, { left: -6, bottom: -6 }].map((p, k) => (
                  <View key={k} style={[styles.diagramCorner, p]} />
                ))
              : null}
          </View>
        ))}
      </View>
      <View style={styles.diagramBoard} />
    </View>
  );
}

function Big({ label, icon, primary, onPress }: { label: string; icon: keyof typeof Ionicons.glyphMap; primary?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.big, primary && styles.bigPrimary]} accessibilityRole="button">
      <Ionicons name={icon} size={20} color={primary ? INK : CREAM} />
      <Text style={[styles.bigText, primary && { color: INK }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0E0C0A' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, height: 60 },
  topText: { flex: 1, fontFamily: FONTS.uiMedium, fontSize: 16, color: CREAM },
  pick: { flex: 1, paddingHorizontal: 24 },
  hero: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  pickTitle: { fontFamily: FONTS.serifBold, fontSize: 26, color: CREAM, textAlign: 'center', marginTop: 14 },
  pickBody: { fontFamily: FONTS.uiRegular, fontSize: 15, lineHeight: 22, color: '#CFC6B6', textAlign: 'center' },
  steps: { gap: 12, paddingVertical: 18, borderTopWidth: 1, borderColor: '#2E2924' },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepNum: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: CORAL, alignItems: 'center', justifyContent: 'center' },
  stepNumText: { fontFamily: FONTS.monoBold, fontSize: 12, color: CORAL },
  stepText: { flex: 1, fontFamily: FONTS.uiMedium, fontSize: 15, color: CREAM },
  actions: { gap: 12, paddingBottom: 8 },
  diagram: { alignItems: 'center' },
  diagramRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 3 },
  diagramBook: { width: 22, borderWidth: 1.5, borderColor: '#0E0C0A', borderTopLeftRadius: 2, borderTopRightRadius: 2 },
  diagramPicked: { width: 30, borderColor: CREAM, borderWidth: 2 },
  diagramBand: { position: 'absolute', left: 0, right: 0, top: 10, height: 2, backgroundColor: 'rgba(247,239,224,0.6)' },
  diagramCorner: { position: 'absolute', width: 12, height: 12, borderRadius: 6, backgroundColor: CREAM, borderWidth: 2, borderColor: CORAL },
  diagramBoard: { width: 170, height: 10, marginTop: -1, borderRadius: 2, backgroundColor: '#8A5A2F', borderWidth: 1.5, borderColor: '#0E0C0A' },
  big: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, alignSelf: 'stretch', height: 54,
    borderRadius: 27, borderWidth: 2, borderColor: CREAM,
  },
  bigPrimary: { backgroundColor: CORAL, borderColor: CORAL },
  bigText: { fontFamily: FONTS.uiBold, fontSize: 16, color: CREAM },
  small: { fontFamily: FONTS.uiRegular, fontSize: 13, color: '#8C8273', textAlign: 'center', marginTop: 2 },
  error: { fontFamily: FONTS.uiMedium, fontSize: 14, color: '#F49A7A', textAlign: 'center', marginTop: 10, paddingHorizontal: 24 },
  saved: { fontFamily: FONTS.uiMedium, fontSize: 14, color: CREAM, textAlign: 'center', marginTop: 10, paddingHorizontal: 24 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  row: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, marginTop: 'auto', marginBottom: 12, paddingTop: 14 },
  ghost: { flex: 1, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
  ghostText: { fontFamily: FONTS.uiSemiBold, fontSize: 16, color: CREAM },
  primary: { flex: 1.4, height: 54, borderRadius: 27, backgroundColor: CREAM, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontFamily: FONTS.uiBold, fontSize: 16, color: INK },
  handleHit: { position: 'absolute', width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  handle: { width: 22, height: 22, borderRadius: 11, backgroundColor: CREAM, borderWidth: 2, borderColor: INK },
  handleOn: { backgroundColor: CORAL, transform: [{ scale: 1.2 }] },
  topMark: { position: 'absolute', width: 32, alignItems: 'center' },
  topMarkText: { fontFamily: FONTS.monoBold, fontSize: 10, letterSpacing: 1, color: CORAL },
  loupe: { position: 'absolute', top: 8, overflow: 'hidden', borderWidth: 2, borderColor: CREAM, backgroundColor: '#000' },
  crossH: { position: 'absolute', left: LOUPE / 2 - 9, top: LOUPE / 2 - 0.5, width: 18, height: 1, backgroundColor: CORAL },
  crossV: { position: 'absolute', top: LOUPE / 2 - 9, left: LOUPE / 2 - 0.5, width: 1, height: 18, backgroundColor: CORAL },
  search: {
    height: 46, borderRadius: 12, borderWidth: 1.5, borderColor: '#4A4239', color: CREAM, paddingHorizontal: 14,
    fontFamily: FONTS.uiRegular, fontSize: 15, marginBottom: 10,
  },
  bookRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  bookTitle: { fontFamily: FONTS.uiSemiBold, fontSize: 15, color: CREAM },
  bookSub: { fontFamily: FONTS.uiRegular, fontSize: 13, color: '#8C8273' },
});
