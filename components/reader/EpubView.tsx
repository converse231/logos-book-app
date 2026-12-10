import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { File } from 'expo-file-system';
import { READER_HTML } from '@/lib/reader/readerHtml';
import { isPdfFile } from '@/lib/reader/ebooks';

// The reading engine: foliate-js running in a WebView (lib/reader/readerHtml.ts,
// built from scripts/reader/page.js). This is the ONLY file that knows the
// engine exists, so swapping to Readium later means replacing this component.
//
// The book reaches the page as base64 chunks over postMessage: WKWebView cannot
// fetch a file:// URL from an HTML string page, and one multi-megabyte message
// is the kind of thing that stalls a bridge.

export interface ReaderStyle {
  fg: string;
  bg: string;
  link: string;
  dark: boolean;
  fontSize: number;
  lineHeight: number;
  /** null keeps the publisher's font. */
  fontFamily: string | null;
}

export interface TocEntry {
  label: string;
  href: string;
  depth: number;
}

export interface ReaderLocation {
  cfi: string;
  fraction: number;
  tocLabel: string | null;
  /** The print page number, when the EPUB carries a page list. */
  pageLabel: string | null;
  sectionMinutesLeft: number | null;
  /** foliate locations (~1,500 characters each), for counting pages read. */
  loc: number | null;
  locTotal: number | null;
  /** Where a bookmark for the visible page goes (the page's start). */
  startCfi: string | null;
  /** The bookmark already on the visible page, if any. */
  bookmark: string | null;
}

export interface ReaderAnnotations {
  highlights: { value: string; color: string }[];
  bookmarks: string[];
}

export interface EpubViewHandle {
  left(): void;
  right(): void;
  goTo(target: string): void;
  goToFraction(fraction: number): void;
  setAnnotations(a: ReaderAnnotations): void;
  clearSelection(): void;
}

interface Props {
  fileUri: string;
  name: string;
  initialCfi: string | null;
  style: ReaderStyle;
  onOpened: (meta: { title: string; author: string; toc: TocEntry[]; hasPageList: boolean; isPdf: boolean }) => void;
  onRelocate: (loc: ReaderLocation) => void;
  onMiddleTap: () => void;
  onError: (code: 'drm' | 'open' | 'runtime' | 'read', message: string) => void;
  /** Text selected in the book (null when the selection is cleared). */
  onSelection?: (sel: { cfi: string; text: string } | null) => void;
  /** A highlight was tapped; its CFI. */
  onAnnotationTap?: (cfi: string) => void;
  /** The bookmark on the visible page after the bookmark list changed. */
  onBookmark?: (cfi: string | null) => void;
}

const CHUNK = 512 * 1024; // characters of base64 per message
// A fixed, never-requested origin: blob: iframes need a real one to load.
const BASE_URL = 'https://reader.localhost/';

export const EpubView = forwardRef<EpubViewHandle, Props>(function EpubView(
  { fileUri, name, initialCfi, style, onOpened, onRelocate, onMiddleTap, onError, onSelection, onAnnotationTap, onBookmark },
  ref,
) {
  // WebView<P> types its props as `WebViewProps & P` with P = undefined, which
  // TypeScript 6 reduces to never. An explicit empty P keeps the real prop types.
  const web = useRef<WebView<object>>(null);
  // Bumped when Android kills the renderer: that WebView can never draw again,
  // so a new one is mounted; its 'ready' re-sends the book at lastCfi.
  const [generation, setGeneration] = useState(0);
  // Where to reopen if iOS kills the web content process (memory pressure).
  const lastCfi = useRef<string | null>(initialCfi);
  const styleRef = useRef(style);
  styleRef.current = style;
  // Re-sent after a (re)open, so a reloaded web process keeps its highlights.
  const annotations = useRef<ReaderAnnotations>({ highlights: [], bookmarks: [] });

  const send = useCallback((msg: object) => web.current?.postMessage(JSON.stringify(msg)), []);

  useImperativeHandle(ref, () => ({
    left: () => send({ type: 'left' }),
    right: () => send({ type: 'right' }),
    goTo: (target) => send({ type: 'goTo', target }),
    goToFraction: (value) => send({ type: 'fraction', value }),
    setAnnotations: (a) => {
      annotations.current = a;
      send({ type: 'annotations', ...a });
    },
    clearSelection: () => send({ type: 'clearSelection' }),
  }), [send]);

  useEffect(() => {
    send({ type: 'style', style });
  }, [style, send]);

  const sendBook = useCallback(async () => {
    try {
      const b64 = await new File(fileUri).base64();
      for (let i = 0; i < b64.length; i += CHUNK) send({ type: 'chunk', data: b64.slice(i, i + CHUNK) });
      send({ type: 'open', name, cfi: lastCfi.current, style: styleRef.current });
      send({ type: 'annotations', ...annotations.current });
    } catch (e) {
      console.warn('[reader] could not read the file', e);
      onError('read', String((e as Error)?.message ?? e));
    }
  }, [fileUri, name, send, onError]);

  const onMessage = (e: WebViewMessageEvent) => {
    let m: any;
    try {
      m = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    switch (m.type) {
      case 'ready':
        sendBook();
        break;
      case 'opened':
        onOpened({ title: m.title, author: m.author, toc: m.toc ?? [], hasPageList: !!m.hasPageList, isPdf: !!m.isPdf });
        break;
      case 'relocate':
        lastCfi.current = m.cfi;
        onRelocate(m as ReaderLocation);
        break;
      case 'selection':
        onSelection?.(m.cfi ? { cfi: m.cfi, text: m.text ?? '' } : null);
        break;
      case 'annotationTap':
        onAnnotationTap?.(m.value);
        break;
      case 'bookmark':
        onBookmark?.(m.cfi ?? null);
        break;
      case 'tap':
        onMiddleTap();
        break;
      case 'error':
        console.warn('[reader]', m.code, m.message);
        onError(m.code, m.message);
        break;
    }
  };

  return (
    <WebView<object>
      key={generation}
      ref={web}
      source={{
        // 2.2 MB (pdf.js + worker + decoders): loaded only for PDFs, so an EPUB
        // never pays for it.
        html: isPdfFile(fileUri) ? require('@/lib/reader/readerPdfHtml').READER_PDF_HTML : READER_HTML,
        baseUrl: BASE_URL,
      }}
      originWhitelist={['*']}
      onMessage={onMessage}
      // Only the page itself and the book's own blob: frames. External links do
      // not navigate the reader away.
      onShouldStartLoadWithRequest={(r: { url: string }) => /^(about:|blob:|data:)/.test(r.url) || r.url.startsWith(BASE_URL)}
      setSupportMultipleWindows={false}
      scrollEnabled={false}
      bounces={false}
      overScrollMode="never"
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      onContentProcessDidTerminate={() => web.current?.reload()}
      onRenderProcessGone={() => {
        console.warn('[reader] Android renderer gone, remounting');
        setGeneration((g) => g + 1);
      }}
      // The reader has its own type size; Android's system font scale on top of
      // it would also shift a PDF's text layer off its canvas (highlights drift).
      textZoom={100}
      webviewDebuggingEnabled={__DEV__}
      style={[styles.web, { backgroundColor: style.bg }]}
      containerStyle={{ backgroundColor: style.bg }}
    />
  );
});

const styles = StyleSheet.create({
  web: { flex: 1 },
});
