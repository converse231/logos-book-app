// Bundles the reader WebView page (scripts/reader/page.js + foliate-js) into
// self-contained HTML strings so Metro ships them with no build step. Run after
// changing page.js or the pinned foliate-js:
//
//   node scripts/build-reader.mjs
//
// Two outputs:
//   lib/reader/readerHtml.ts     EPUB (and MOBI/AZW3, FB2, CBZ): ~150 KB, pdf.js stubbed out
//   lib/reader/readerPdfHtml.ts  the same page WITH pdf.js + its image decoders (~2.2 MB), loaded only for PDFs
//
// foliate-js is pinned to one commit in package.json (its README asks for that:
// no releases, API may change). The npm package named "foliate-js" is a
// third-party republish and is deliberately NOT used.
//
// foliate's pdf.js adapter expects pdf.js's worker, two stylesheets and the font
// maps at URLs beside itself (import.meta.url), which one inline script cannot
// have. For the PDF build the adapter is rewritten on load: the stylesheets are
// inlined, the worker is embedded as text and started from a blob: URL
// (window.__PDF_WORKER_URL__, set before the bundle runs), and the CMap /
// standard-font URLs are dropped. Without them pdf.js still renders PDFs that
// embed their fonts (nearly every book); PDFs relying on the 14 standard fonts or
// some CJK encodings fall back to substitute fonts.
//
// pdf.js 5 decodes JBIG2 / CCITT (black-and-white scans) and JPEG 2000 (colour
// scans) with WebAssembly it fetches at runtime, and foliate does not vendor it:
// without these a scanned book opens with its invisible OCR text and no page
// image. The two decoders come from pdfjs-dist (devDependency, pinned to the
// version foliate vendors; the build fails on a mismatch), embedded as base64
// and handed over through a custom WasmFactory. qcms (ICC colour profiles) is
// left out: pdf.js only loads it when the worker fetches files itself, and
// without it colours are converted the plain way.
import { build, transform } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const FOLIATE = 'node_modules/foliate-js';
const commit = JSON.parse(readFileSync('package.json', 'utf8')).devDependencies['foliate-js'].split('#')[1];

const stubPdf = {
  name: 'stub-pdf',
  setup(b) {
    b.onResolve({ filter: /\/pdf\.js$/ }, (args) =>
      args.importer.includes('foliate-js') ? { path: 'pdf', namespace: 'stub' } : undefined);
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
      contents: 'export const makePDF = () => { throw new Error("PDF is not supported") }',
    }));
  },
};

const inlinePdf = {
  name: 'inline-pdf',
  setup(b) {
    b.onLoad({ filter: /foliate-js[\\/]pdf\.js$/ }, (args) => {
      let src = readFileSync(args.path, 'utf8');
      const css = (f) => JSON.stringify(readFileSync(`${FOLIATE}/vendor/pdfjs/${f}`, 'utf8'));
      const swap = (from, to) => {
        if (!src.includes(from)) throw new Error(`foliate pdf.js changed; cannot find: ${from}`);
        src = src.replace(from, to);
      };
      swap(`pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsPath('pdf.worker.mjs')`,
        `pdfjsLib.GlobalWorkerOptions.workerSrc = globalThis.__PDF_WORKER_URL__`);
      swap(`await fetchText(pdfjsPath('text_layer_builder.css'))`, css('text_layer_builder.css'));
      swap(`await fetchText(pdfjsPath('annotation_layer_builder.css'))`, css('annotation_layer_builder.css'));
      // foliate re-renders a page on every resize into the SAME text layer, and
      // pdf.js appends: the spans pile up (84 → 126 → …), duplicating selectable
      // text and shifting every CFI into the page, so highlights and bookmarks
      // stop resolving. Render into a fresh layer and swap it in, only if no
      // newer render started meanwhile.
      swap(`    const container = doc.querySelector('.textLayer')
    const textLayer = new pdfjsLib.TextLayer({
        textContentSource: await page.streamTextContent(),
        container, viewport,
    })
    await textLayer.render()`, `    const token = doc.__quireRender = (doc.__quireRender ?? 0) + 1
    const container = doc.createElement('div')
    container.className = 'textLayer'
    const textLayer = new pdfjsLib.TextLayer({
        textContentSource: await page.streamTextContent(),
        container, viewport,
    })
    await textLayer.render()
    if (token !== doc.__quireRender) return
    doc.querySelector('.textLayer').replaceWith(container)`);
      swap(`    const div = doc.querySelector('.annotationLayer')`, `    const div = doc.querySelector('.annotationLayer')
    div.replaceChildren()`);
      // On a zoom the iframe grows at once but the sharp canvas takes a moment:
      // stretch the old one to the new size meanwhile, or the page snaps back to
      // its old size for a beat and the zoom looks like a jolt.
      swap(`    const viewport = page.getViewport({ scale })
`, `    const viewport = page.getViewport({ scale })
    const stale = doc.querySelector('#canvas canvas')
    if (stale) Object.assign(stale.style, { width: viewport.width + 'px', height: viewport.height + 'px' })
`);
      swap(`cMapUrl: pdfjsPath('cmaps/'),`, ``);
      swap(`standardFontDataUrl: pdfjsPath('standard_fonts/'),`, `WasmFactory: class {
            async fetch({ filename }) {
                const b64 = globalThis.__PDF_WASM__?.[filename]
                if (!b64) throw new Error('no wasm ' + filename)
                return Uint8Array.from(atob(b64), c => c.charCodeAt(0))
            }
        },`);
      return { contents: src, loader: 'js', resolveDir: FOLIATE };
    });
  },
};

// foliate's fixed-layout renderer centres the page with justify-content/align-items:
// center inside an overflow:auto host. Once a zoomed page is bigger than the
// screen, flex centring pushes its left and top edges off-screen where no scroll
// can reach. Auto margins centre the same way but overflow only to the end side.
const safeCenter = {
  name: 'safe-center',
  setup(b) {
    b.onLoad({ filter: /foliate-js[\\/]fixed-layout\.js$/ }, (args) => {
      let src = readFileSync(args.path, 'utf8');
      for (const [from, to] of [
        [`justify-content: center;
            align-items: center;`, `justify-content: flex-start;
            align-items: flex-start;`],
        [`marginBlock: 'auto',`, `margin: 'auto',`],
      ]) {
        if (!src.includes(from)) throw new Error(`foliate fixed-layout.js changed; cannot find: ${from}`);
        src = src.replace(from, to);
      }
      return { contents: src, loader: 'js', resolveDir: FOLIATE };
    });
  },
};

const bundle = async (plugins) =>
  (await build({
    entryPoints: ['scripts/reader/page.js'],
    bundle: true,
    format: 'iife',
    minify: true,
    write: false,
    target: ['safari16.4', 'chrome100'],
    plugins,
    legalComments: 'none',
    logLevel: 'warning',
  })).outputFiles[0].text;

// A literal "</script" inside a bundle would end its inline script early.
const safe = (js) => js.replace(/<\/script/gi, '<\\/script');

// Content-Security-Policy: only OUR inline scripts run (by hash). The book's
// sections load in blob: iframes, which inherit this policy, and foliate has
// to give them allow-scripts, so without it an EPUB's own JavaScript could run,
// talk to the app over the bridge and send the book (and highlights) anywhere.
// No network at all: images, fonts and styles come from the book as blob:/data:.
// 'wasm-unsafe-eval' is for pdf.js's decoders; blob: workers for its worker.
const csp = (bodies) => [
  "default-src 'none'",
  `script-src ${bodies.map((b) => `'sha256-${createHash('sha256').update(b).digest('base64')}'`).join(' ')} 'wasm-unsafe-eval'`,
  'worker-src blob:',
  "style-src 'unsafe-inline' blob: data:",
  'img-src blob: data:',
  'font-src blob: data:',
  'media-src blob: data:',
  'connect-src blob: data:',
  'frame-src blob: about:',
].join('; ');

const page = (bodies) => `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp(bodies)}">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; -webkit-tap-highlight-color: transparent; }
  foliate-view { display: block; height: 100%; }
</style></head>
<body>${bodies.map((b) => `<script>${b}</script>`).join('')}</body></html>`;

const write = (file, name, html) => {
  writeFileSync(
    file,
    `// GENERATED by scripts/build-reader.mjs from scripts/reader/page.js. Do not edit.
// Includes foliate-js (MIT License, Copyright (c) 2022 John Factotum) at commit ${commit}.${name === 'READER_PDF_HTML' ? `
// Includes PDF.js (Apache License 2.0, Copyright Mozilla Foundation), as vendored by foliate-js.` : ''}
export const ${name} = ${JSON.stringify(html)};
`,
  );
  console.log(`${name}: ${(html.length / 1024).toFixed(0)} KB`);
};

// EPUB reader.
write('lib/reader/readerHtml.ts', 'READER_HTML', page([safe(await bundle([stubPdf, safeCenter]))]));

// PDF reader: the worker first (as text → blob: URL), then the page.
const worker = (await transform(readFileSync(`${FOLIATE}/vendor/pdfjs/pdf.worker.mjs`, 'utf8'), {
  minify: true, format: 'esm', target: 'es2022', legalComments: 'none',
})).code;
const vendored = readFileSync(`${FOLIATE}/vendor/pdfjs/pdf.mjs`, 'utf8').match(/version = "([\d.]+)"/)?.[1];
const dist = JSON.parse(readFileSync('node_modules/pdfjs-dist/package.json', 'utf8')).version;
if (vendored !== dist) throw new Error(`pdfjs-dist ${dist} does not match foliate's pdf.js ${vendored}`);
const wasm = Object.fromEntries(['jbig2.wasm', 'openjpeg.wasm'].map((f) =>
  [f, readFileSync(`node_modules/pdfjs-dist/wasm/${f}`).toString('base64')]));
const bootWorker = `window.__PDF_WASM__ = ${JSON.stringify(wasm)};
window.__PDF_WORKER_URL__ = URL.createObjectURL(new Blob([${JSON.stringify(worker)}], { type: 'text/javascript' }));`;
write(
  'lib/reader/readerPdfHtml.ts',
  'READER_PDF_HTML',
  page([safe(bootWorker), safe(await bundle([inlinePdf, safeCenter]))]),
);
