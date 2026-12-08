// The page that runs INSIDE the reader WebView (components/reader/EpubView.tsx).
// scripts/build-reader.mjs bundles this with foliate-js into one HTML string,
// lib/reader/readerHtml.ts. Edit here, then run `node scripts/build-reader.mjs`.
//
// Protocol (JSON strings both ways):
//   app → page  chunk {data}            base64 slice of the EPUB file
//               open  {name, cfi, style} decode the chunks and open the book
//               left / right            turn a page (respects right-to-left books)
//               goTo  {target}          a TOC href or a CFI
//               fraction {value}        jump to 0–1 through the book
//               style {style}           {fg, bg, link, dark, fontSize, lineHeight,
//                                       fontFamily | null = the publisher's}
//               annotations {highlights: [{value, color (CSS)}], bookmarks: [cfi]}
//               clearSelection          drop the reader's text selection
//   page → app  ready                   script loaded, send the file
//               opened {title, author, toc, hasPageList}
//               relocate {cfi, fraction, tocLabel, pageLabel, sectionMinutesLeft,
//                         loc, locTotal, startCfi, bookmark}
//               bookmark {cfi}          the bookmark on this page (or null), after
//                                       the bookmark list changes
//               selection {cfi, text}   text selected (cfi null when cleared)
//               annotationTap {value}   a highlight was tapped
//               tap {zone: 'middle'}    show / hide the reader chrome
//               error {code, message}   code: 'drm' | 'open' | 'runtime'
import 'foliate-js/view.js'
import { Overlayer } from 'foliate-js/overlayer.js'
import * as CFI from 'foliate-js/epubcfi.js'

const post = (msg) => window.ReactNativeWebView?.postMessage(JSON.stringify(msg))

window.addEventListener('error', (e) => post({ type: 'error', code: 'runtime', message: String(e.message) }))
window.addEventListener('unhandledrejection', (e) =>
  post({ type: 'error', code: 'runtime', message: String(e.reason?.message ?? e.reason) }))

let view = null
let chunks = []
let currentStyle = null

// ── Bookmarks + highlights ──────────────────────────────────────────────────
let highlights = new Map() // CFI → colour key
let bookmarks = [] // point CFIs
let lastRange = null // the visible page, as a range CFI
let annotationTapAt = 0
let hasSelection = false

const collapse = (cfi, toEnd) => {
  try { return CFI.collapse(cfi, toEnd) } catch { return null }
}
// The bookmark that falls on the visible page, if any.
const bookmarkOn = (range) => {
  if (!range || !bookmarks.length) return null
  const a = collapse(range), b = collapse(range, true)
  if (!a || !b) return null
  try {
    return bookmarks.find((x) => CFI.compare(x, a) >= 0 && CFI.compare(x, b) <= 0) ?? null
  } catch { return null }
}

function setAnnotations({ highlights: list = [], bookmarks: marks = [] }) {
  const next = new Map(list.map((h) => [h.value, h.color]))
  if (view?.book) {
    for (const value of highlights.keys())
      if (!next.has(value)) view.deleteAnnotation({ value }).catch(() => {})
    for (const [value, color] of next)
      if (highlights.get(value) !== color) view.addAnnotation({ value, color }).catch(() => {})
  }
  highlights = next
  bookmarks = marks
  if (lastRange) post({ type: 'bookmark', cfi: bookmarkOn(lastRange) })
}

// A selection is reported once it settles, as a range CFI plus its text.
function attachSelection(doc, index) {
  let timer
  doc.addEventListener('selectionchange', () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      const sel = doc.getSelection()
      const picked = sel && !sel.isCollapsed ? sel.toString().replace(/\s+/g, ' ').trim() : ''
      if (!picked) {
        if (hasSelection) {
          hasSelection = false
          post({ type: 'selection', cfi: null })
        }
        return
      }
      try {
        const cfi = view.getCFI(index, sel.getRangeAt(0))
        hasSelection = true
        post({ type: 'selection', cfi, text: picked.slice(0, 2000) })
      } catch (e) {
        console.warn('selection', e)
      }
    }, 350)
  })
}

function clearSelection() {
  for (const { doc } of view?.renderer?.getContents?.() ?? []) doc?.getSelection?.()?.removeAllRanges()
  hasSelection = false
}

// ── Styles ─────────────────────────────────────────────────────────────────
// Injected into every section's document. !important on colour and size only:
// publishers set both, and a reader's choice of theme has to win. Everything
// else (alignment, spacing, headings) stays the publisher's.
const cssFor = ({ fg, bg, link, dark, fontSize, lineHeight, fontFamily }) => `
  @namespace epub "http://www.idpf.org/2007/ops";
  html { color-scheme: ${dark ? 'dark' : 'light'}; }
  html, body { background: ${bg} !important; color: ${fg} !important; }
  html { font-size: ${fontSize}px !important; }
  ${fontFamily ? `body { font-family: ${fontFamily} !important; }` : ""}
  body * { color: inherit; }
  a:link, a:visited { color: ${link} !important; }
  p, li, blockquote, dd {
    line-height: ${lineHeight};
    -webkit-hyphens: auto; hyphens: auto;
    widows: 2; orphans: 2;
  }
  img, svg, video { max-width: 100%; height: auto; }
  pre { white-space: pre-wrap !important; }
  aside[epub|type~="footnote"], aside[epub|type~="endnote"],
  aside[epub|type~="note"], aside[epub|type~="rearnote"] { display: none; }
`

function applyStyle(style) {
  if (!style) return
  currentStyle = style
  document.documentElement.style.background = style.bg
  if (view?.renderer) {
    view.renderer.setStyles?.(cssFor(style))
  }
}

// ── Taps ───────────────────────────────────────────────────────────────────
// Swipes are the paginator's own. A tap on the outer thirds turns the page; the
// middle shows the chrome. Links and text selections are left alone.
function attachTaps(doc) {
  doc.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.target?.closest?.('a')) return
    if (doc.getSelection()?.toString()) return
    const frame = doc.defaultView?.frameElement
    const x = (frame?.getBoundingClientRect().left ?? 0) + e.clientX
    const w = window.innerWidth
    // foliate's own click handler reports a tap on a highlight; wait a tick so
    // a highlight tap doesn't also turn the page.
    setTimeout(() => {
      if (Date.now() - annotationTapAt < 300) return
      if (x < w * 0.3) view?.goLeft()
      else if (x > w * 0.7) view?.goRight()
      else post({ type: 'tap', zone: 'middle' })
    }, 0)
  })
}

// ── DRM check ──────────────────────────────────────────────────────────────
// Adobe ADEPT ships META-INF/rights.xml, Apple FairPlay META-INF/sinf.xml,
// Readium LCP META-INF/license.lcpl. File names sit uncompressed in the zip's
// central directory at the end of the file, so the tail is enough. (Plain
// encryption.xml is NOT a signal on its own: legitimate font obfuscation uses it.)
function isDrmProtected(bytes) {
  const tail = bytes.subarray(Math.max(0, bytes.length - 256 * 1024))
  const names = new TextDecoder('latin1').decode(tail)
  return /META-INF\/(rights\.xml|sinf\.xml|license\.lcpl)/.test(names)
}

function decodeBase64(b64) {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}

const text = (x) => {
  if (!x) return ''
  if (typeof x === 'string') return x
  if (Array.isArray(x)) return x.map(text).filter(Boolean).join(', ')
  if (typeof x === 'object') return text(x.name ?? Object.values(x)[0])
  return String(x)
}

const flattenToc = (items, depth = 0, out = []) => {
  for (const item of items ?? []) {
    if (item.label && item.href) out.push({ label: String(item.label).trim(), href: item.href, depth })
    if (item.subitems?.length) flattenToc(item.subitems, depth + 1, out)
  }
  return out
}

async function open({ name, cfi, style }) {
  const bytes = decodeBase64(chunks.join(''))
  chunks = []
  if (isDrmProtected(bytes)) {
    post({ type: 'error', code: 'drm', message: 'This book is protected with DRM.' })
    return
  }
  const file = new File([bytes], name || 'book.epub', { type: 'application/epub+zip' })

  view = document.createElement('foliate-view')
  document.body.append(view)
  view.addEventListener('load', (e) => {
    attachTaps(e.detail.doc)
    attachSelection(e.detail.doc, e.detail.index)
  })
  // Each section gets its own overlay as it loads; draw that section's highlights.
  // addAnnotation resolves the section itself and skips ones not on screen.
  view.addEventListener('create-overlay', () => {
    for (const [value, color] of highlights) view.addAnnotation({ value, color }).catch(() => {})
  })
  view.addEventListener('draw-annotation', (e) => {
    const { draw, annotation } = e.detail
    // The app sends the colour itself (components/reader/ReaderPanels HIGHLIGHT_COLORS).
    draw(Overlayer.highlight, { color: annotation.color })
  })
  view.addEventListener('show-annotation', (e) => {
    annotationTapAt = Date.now()
    post({ type: 'annotationTap', value: e.detail.value })
  })
  view.addEventListener('relocate', (e) => {
    const d = e.detail
    lastRange = d.cfi
    post({
      type: 'relocate',
      cfi: d.cfi,
      fraction: d.fraction ?? 0,
      tocLabel: d.tocItem?.label ? String(d.tocItem.label).trim() : null,
      pageLabel: d.pageItem?.label ?? null,
      sectionMinutesLeft: d.time?.section ?? null,
      // foliate "locations": fixed ~1,500-character steps through the whole book.
      // Unlike screen pages they don't change with type size, so the app counts
      // pages read in these (lib/reader/readSession.ts).
      loc: d.location?.current ?? null,
      locTotal: d.location?.total ?? null,
      // Where a bookmark for this page goes, and the one already here.
      startCfi: collapse(d.cfi),
      bookmark: bookmarkOn(d.cfi),
    })
  })

  try {
    await view.open(file)
  } catch (err) {
    post({ type: 'error', code: 'open', message: String(err?.message ?? err) })
    return
  }
  const r = view.renderer
  r.setAttribute('flow', 'paginated')
  r.setAttribute('max-column-count', '1')
  r.setAttribute('margin', '24px')
  r.setAttribute('gap', '7%')
  applyStyle(style ?? currentStyle)

  const { book } = view
  await view.init({ lastLocation: cfi || null, showTextStart: !cfi })
  post({
    type: 'opened',
    title: text(book.metadata?.title),
    author: text(book.metadata?.author),
    toc: flattenToc(book.toc),
    hasPageList: !!book.pageList?.length,
  })
}

async function handle(m) {
  switch (m.type) {
    case 'chunk': chunks.push(m.data); break
    case 'open': await open(m); break
    case 'left': view?.goLeft(); break
    case 'right': view?.goRight(); break
    case 'goTo': view?.goTo(m.target); break
    case 'fraction': view?.goToFraction(m.value); break
    case 'style': applyStyle(m.style); break
    case 'annotations': setAnnotations(m); break
    case 'clearSelection': clearSelection(); break
  }
}

// react-native-webview delivers on `document` on Android and `window` on iOS.
const onMessage = (e) => {
  let m
  try { m = JSON.parse(e.data) } catch { return }
  handle(m).catch((err) => post({ type: 'error', code: 'runtime', message: String(err?.message ?? err) }))
}
window.addEventListener('message', onMessage)
document.addEventListener('message', onMessage)

post({ type: 'ready' })
