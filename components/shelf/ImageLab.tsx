import { useCallback, useMemo, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

// Image work the app has no native module for: straightening a spine photo
// (a perspective warp) and sampling a cover's colours. A hidden WebView with a
// canvas does both, so it runs in Expo Go and costs no new dependency — Skia
// would be ~6MB of native code for two loops.
//
// The page is ours and holds no remote content: CSP allows only its own inline
// script and data: images. Jobs run one at a time because the image arrives in
// chunks into one buffer (WKWebView chokes on single multi-MB messages, same
// reason components/reader/EpubView.tsx chunks).

const PAGE = `<!doctype html><html><head>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; img-src data:">
</head><body><script>
var buf = '';
function post(o) { window.ReactNativeWebView.postMessage(JSON.stringify(o)); }
function load(src) {
  return new Promise(function (res, rej) {
    var im = new Image();
    im.onload = function () { res(im); };
    im.onerror = function () { rej(new Error('decode')); };
    im.src = src;
  });
}
function canvasOf(im, max) {
  var s = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
  var c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(im.naturalWidth * s));
  c.height = Math.max(1, Math.round(im.naturalHeight * s));
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  return c;
}
function sample(c) {
  var t = document.createElement('canvas'); t.width = 16; t.height = 16;
  var x = t.getContext('2d'); x.drawImage(c, 0, 0, 16, 16);
  var d = x.getImageData(0, 0, 16, 16).data, px = [];
  for (var i = 0; i < d.length; i += 4) if (d[i + 3] > 127) px.push(d[i], d[i + 1], d[i + 2]);
  return px;
}
async function run(msg) {
  var im = await load(buf); buf = '';
  if (msg.op === 'sample') { post({ id: msg.id, px: sample(canvasOf(im, 96)) }); return; }
  // 2400px is under every WebView canvas limit and still ~3x the output height.
  var src = canvasOf(im, 2400), W = src.width, H = src.height;
  var sd = src.getContext('2d').getImageData(0, 0, W, H).data;
  var w = msg.w, h = msg.h, m = msg.m;
  var out = document.createElement('canvas'); out.width = w; out.height = h;
  var ox = out.getContext('2d'), img = ox.createImageData(w, h), od = img.data;
  for (var j = 0; j < h; j++) {
    var v = (j + 0.5) / h;
    for (var i = 0; i < w; i++) {
      var u = (i + 0.5) / w, den = m[6] * u + m[7] * v + 1;
      var x = ((m[0] * u + m[1] * v + m[2]) / den) * W - 0.5;
      var y = ((m[3] * u + m[4] * v + m[5]) / den) * H - 0.5;
      var x0 = Math.max(0, Math.min(W - 2, Math.floor(x))), y0 = Math.max(0, Math.min(H - 2, Math.floor(y)));
      var fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0));
      var a = (y0 * W + x0) * 4, b = a + 4, c = a + W * 4, e = c + 4, o = (j * w + i) * 4;
      for (var k = 0; k < 3; k++) {
        od[o + k] = (sd[a + k] * (1 - fx) + sd[b + k] * fx) * (1 - fy) + (sd[c + k] * (1 - fx) + sd[e + k] * fx) * fy;
      }
      od[o + 3] = 255;
    }
  }
  ox.putImageData(img, 0, 0);
  post({ id: msg.id, data: out.toDataURL('image/jpeg', 0.86), px: sample(out) });
}
function on(e) {
  var msg; try { msg = JSON.parse(e.data); } catch (_) { return; }
  if (msg.op === 'chunk') { buf += msg.data; return; }
  run(msg).catch(function (err) { buf = ''; post({ id: msg.id, error: String((err && err.message) || err) }); });
}
document.addEventListener('message', on);
window.addEventListener('message', on);
post({ ready: true });
</script></body></html>`;

const CHUNK = 512 * 1024;

type Reply = { id?: number; ready?: boolean; error?: string; data?: string; px?: number[] };

export interface ImageLab {
  /** Mount this once, anywhere; it renders nothing visible. */
  element: React.ReactElement;
  /** Warp the image (a data: URL) through `m` (lib/shelf squareToQuad, in 0–1
   *  image coordinates) into a w×h JPEG. Returns its base64 and a colour sample. */
  warp(src: string, m: number[], w: number, h: number): Promise<{ base64: string; px: number[] }>;
  /** A 16×16 colour sample of an image (data: URL), flat RGB. */
  sample(src: string): Promise<number[]>;
}

export function useImageLab(): ImageLab {
  const web = useRef<WebView<object>>(null);
  const [generation, setGeneration] = useState(0);
  const ready = useRef<{ promise: Promise<void>; resolve: () => void } | null>(null);
  const pending = useRef(new Map<number, { resolve: (r: Reply) => void; reject: (e: Error) => void }>());
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const nextId = useRef(1);

  if (!ready.current) {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => (resolve = r));
    ready.current = { promise, resolve };
  }

  const onMessage = useCallback((e: WebViewMessageEvent) => {
    let r: Reply;
    try {
      r = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (r.ready) return ready.current?.resolve();
    const job = r.id != null ? pending.current.get(r.id) : undefined;
    if (!job) return;
    pending.current.delete(r.id!);
    if (r.error) job.reject(new Error(r.error));
    else job.resolve(r);
  }, []);

  // One job at a time: the image buffer in the page is shared.
  const run = useCallback((src: string, msg: object): Promise<Reply> => {
    const job = queue.current.then(async () => {
      await ready.current!.promise;
      const id = nextId.current++;
      const reply = new Promise<Reply>((resolve, reject) => pending.current.set(id, { resolve, reject }));
      const send = (o: object) => web.current?.postMessage(JSON.stringify(o));
      for (let i = 0; i < src.length; i += CHUNK) send({ op: 'chunk', data: src.slice(i, i + CHUNK) });
      send({ ...msg, id });
      return reply;
    });
    queue.current = job.catch(() => undefined);
    return job;
  }, []);

  const element = useMemo(
    () => (
      <WebView<object>
        key={generation}
        ref={web}
        source={{ html: PAGE }}
        originWhitelist={['*']}
        onMessage={onMessage}
        style={styles.hidden}
        // The library wraps the page in a flex: 1 container: left alone it took
        // half of every screen that mounted the lab.
        containerStyle={styles.hidden}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        // A dead renderer would leave every later job waiting forever: fail the
        // ones in flight and start a fresh page.
        onRenderProcessGone={() => {
          for (const j of pending.current.values()) j.reject(new Error('renderer gone'));
          pending.current.clear();
          ready.current = null;
          setGeneration((g) => g + 1);
        }}
        onContentProcessDidTerminate={() => {
          for (const j of pending.current.values()) j.reject(new Error('renderer gone'));
          pending.current.clear();
          ready.current = null;
          setGeneration((g) => g + 1);
        }}
      />
    ),
    [generation, onMessage]
  );

  return useMemo(
    () => ({
      element,
      warp: async (src: string, m: number[], w: number, h: number) => {
        const r = await run(src, { op: 'warp', m, w, h });
        return { base64: (r.data ?? '').replace(/^data:image\/jpeg;base64,/, ''), px: r.px ?? [] };
      },
      sample: async (src: string) => (await run(src, { op: 'sample' })).px ?? [],
    }),
    [element, run]
  );
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0, left: -10, top: -10 },
});
