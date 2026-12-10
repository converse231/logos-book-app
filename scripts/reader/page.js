// The page that runs INSIDE the reader WebView (components/reader/EpubView.tsx).
// scripts/build-reader.mjs bundles this with foliate-js into one HTML string,
// lib/reader/readerHtml.ts. Edit here, then run `node scripts/build-reader.mjs`.
//
// Protocol (JSON strings both ways):
//   app → page  chunk {data}            base64 slice of the book file (EPUB or PDF)
//               open  {name, cfi, style} decode the chunks and open the book
//               left / right            turn a page (respects right-to-left books)
//               goTo  {target}          a TOC href or a CFI
//               fraction {value}        jump to 0–1 through the book
//               style {style}           {fg, bg, link, dark, fontSize, lineHeight,
//                                       fontFamily | null = the publisher's}
//               annotations {highlights: [{value, color (CSS)}], bookmarks: [cfi]}
//               clearSelection          drop the reader's text selection
//   page → app  ready                   script loaded, send the file
//               opened {title, author, toc, hasPageList, isPdf}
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
// PDFs need the PDF build (lib/reader/readerPdfHtml.ts); the EPUB build throws
// "PDF is not supported". They render as fixed pages (no reflow, so no type
// size), and highlights are drawn by this page (below), not by foliate.
let isPdf = false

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

// ── PDF highlights ─────────────────────────────────────────────────────────
// foliate's fixed-layout renderer has no overlay layer, so for PDFs the page
// draws highlights itself: a layer appended AFTER pdf.js's canvas / text /
// annotation layers (appending keeps every CFI path into the text layer valid),
// one translucent box per line rect of the highlight's range.
const pdfDocs = new Map() // section index → its document

const pdfRange = (doc, index, value) => {
  try {
    const { index: i, anchor } = view.resolveCFI(value)
    return i === index ? anchor(doc) : null
  } catch { return null }
}

function drawPdfHighlights(doc, index) {
  if (!doc?.body) return
  let layer = doc.getElementById('q-highlights')
  if (!layer) {
    layer = doc.createElement('div')
    layer.id = 'q-highlights'
    // Opacity on the layer, not the boxes, so overlapping line boxes don't darken.
    Object.assign(layer.style, { position: 'absolute', inset: '0', pointerEvents: 'none', mixBlendMode: 'multiply', opacity: '0.55' })
    doc.body.append(layer)
  }
  layer.replaceChildren()
  const base = layer.getBoundingClientRect()
  // pdf.js scales the page root by 1/devicePixelRatio: rects are post-transform.
  const k = base.width / layer.offsetWidth || 1
  for (const [value, color] of highlights) {
    const range = pdfRange(doc, index, value)
    if (!range) continue
    for (const r of range.getClientRects()) {
      if (!r.width || !r.height) continue
      const box = doc.createElement('div')
      Object.assign(box.style, {
        position: 'absolute',
        left: `${(r.left - base.left) / k}px`,
        top: `${(r.top - base.top) / k}px`,
        width: `${r.width / k}px`,
        height: `${r.height / k}px`,
        background: color,
      })
      layer.append(box)
    }
  }
}

// pdf.js fills the text layer after the page loads, and swaps in a new one on
// every resize (scripts/build-reader.mjs): both are child changes of <body>.
function watchPdfPage(doc, index) {
  pdfDocs.set(index, doc)
  if (!doc.body) return
  let timer
  new MutationObserver(() => {
    clearTimeout(timer)
    timer = setTimeout(() => drawPdfHighlights(doc, index), 60)
  }).observe(doc.body, { childList: true })
  drawPdfHighlights(doc, index)
}

// The highlight under a tap on a PDF page, if any (clientX/Y and the range's
// rects share the frame's coordinates).
function pdfHighlightAt(doc, index, x, y) {
  for (const value of highlights.keys()) {
    const range = pdfRange(doc, index, value)
    for (const r of range?.getClientRects() ?? [])
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return value
  }
  return null
}

function setAnnotations({ highlights: list = [], bookmarks: marks = [] }) {
  const next = new Map(list.map((h) => [h.value, h.color]))
  if (isPdf) {
    highlights = next
    for (const [index, doc] of pdfDocs) drawPdfHighlights(doc, index)
  } else if (view?.book) {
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
  /* Publishers colour wrappers and classes too (Crossway: a white div.page, black
     p.txt), which left Night as a white slab with cream text on it. The theme wins
     everywhere; images are content, not backgrounds, so they keep their pixels. */
  body *:not(a) { color: inherit !important; background-color: transparent !important; }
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

// A PDF page is a picture: no CSS to restyle. It is BLENDED into the theme
// instead: multiply turns the white page into the theme's paper and leaves ink
// black; Night inverts it (hue-rotate keeps photos from going negative), then
// screen turns the now-black page into the theme's night background.
const pdfFilter = document.createElement('style')
document.head.append(pdfFilter)

function applyStyle(style) {
  if (!style) return
  currentStyle = style
  document.documentElement.style.background = style.bg
  // PDFs only: foliate's EPUB paginator gives its iframe and background the same
  // `filter` part, so this rule on an EPUB inverted the Night page back to white.
  pdfFilter.textContent = !isPdf ? '' : style.dark
    ? 'foliate-view::part(filter) { filter: invert(1) hue-rotate(180deg); mix-blend-mode: screen; }'
    : 'foliate-view::part(filter) { mix-blend-mode: multiply; }'
  if (view?.renderer) {
    view.renderer.setStyles?.(cssFor(style))
  }
}

// ── Taps ───────────────────────────────────────────────────────────────────
// Swipes are the paginator's own. A tap on the outer thirds turns the page; the
// middle shows the chrome. Links and text selections are left alone.
function attachTaps(doc, index) {
  doc.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.target?.closest?.('a')) return
    if (doc.getSelection()?.toString()) return
    if (isPdf) {
      const value = pdfHighlightAt(doc, index, e.clientX, e.clientY)
      if (value) {
        post({ type: 'annotationTap', value })
        return
      }
    }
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

// ── PDF zoom + swipe ───────────────────────────────────────────────────────
// A PDF has no type size, so pinch zooms the page instead, and its renderer
// (foliate's fixed layout) has no swipe of its own, so swipes live here too.
//
// While pinching, the preview is a CSS transform on the page's CONTENT, inside
// its iframe. Scaling the iframe (or anything around it) would also scale the
// coordinates its touch events report, feeding the zoom back into the finger
// distance a frame late: the page shook. On release the zoom is committed through
// foliate's `zoom` attribute, which re-renders the page sharp at that size (the
// old canvas is stretched meanwhile, see build-reader.mjs). Zoom is a multiple of
// fit-page, kept across page turns.
// ponytail: capped at 2.5× because the re-rendered canvas is page × zoom × DPR,
// and iOS refuses canvases over ~16.7M pixels (3× of a letter page at DPR 3 is
// past it). Raise only with tiling.
const MAX_ZOOM = 2.5
let zoom = 1
let pinch = null // { d0, z0, z, ox, oy (renderer box), el (what the preview scales) }
let pan = null // { x, y } in top-window coordinates
let swipe = null // { x, y, t, atLeft, atRight }

function fitScale() {
  const r = view.renderer
  // getContents() can lead with a hidden blank frame (the other half of a spread).
  const doc = r.getContents?.().map((c) => c.doc)
    .find((d) => d?.defaultView?.frameElement?.getBoundingClientRect().width > 0)
  const meta = doc?.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? ''
  const pw = parseFloat(meta.match(/width=([\d.]+)/)?.[1])
  const ph = parseFloat(meta.match(/height=([\d.]+)/)?.[1])
  const { width, height } = r.getBoundingClientRect()
  return pw && ph ? Math.min(width / pw, height / ph) : null
}

function setZoom(z, ox, oy) {
  const r = view.renderer
  z = Math.min(MAX_ZOOM, Math.max(1, z))
  if (z < 1.05) z = 1
  if (z === zoom) return
  const k = z / zoom
  const sx = r.scrollLeft
  const sy = r.scrollTop
  if (z === 1) {
    zoom = 1
    r.setAttribute('zoom', 'fit-page')
    return
  }
  const base = fitScale()
  if (!base) return
  zoom = z
  r.setAttribute('zoom', String(base * z))
  // Keep the point under the fingers where it was.
  r.scrollLeft = (sx + ox) * k - ox
  r.scrollTop = (sy + oy) * k - oy
}

function attachZoom(doc) {
  // Touches inside a page's iframe are in that iframe's coordinates; lift them
  // to the top window so a pan stays right while the iframe itself moves.
  const top = (t) => {
    const f = doc.defaultView?.frameElement?.getBoundingClientRect()
    return [(f?.left ?? 0) + t.clientX, (f?.top ?? 0) + t.clientY]
  }
  const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
  const selecting = () => !!doc.getSelection()?.toString()
  doc.addEventListener('touchstart', (e) => {
    const r = view?.renderer
    if (!r) return
    if (e.touches.length === 2) {
      const [ax, ay] = top(e.touches[0])
      const [bx, by] = top(e.touches[1])
      const box = r.getBoundingClientRect()
      // In a page: scale its content (origin in the content's own pixels, which
      // pdf.js draws at DPR and shrinks back). On the margins: the renderer.
      const inPage = doc !== document
      const el = inPage ? doc.body : r
      const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2
      const cy = (e.touches[0].clientY + e.touches[1].clientY) / 2
      const de = doc.documentElement
      const k = inPage ? de.offsetWidth / (de.getBoundingClientRect().width || 1) : 1
      el.style.transformOrigin = inPage
        ? `${cx * k}px ${cy * k}px`
        : `${cx - box.left}px ${cy - box.top}px`
      el.style.willChange = 'transform'
      pinch = { d0: dist(e.touches[0], e.touches[1]), z0: zoom, z: zoom, ox: (ax + bx) / 2 - box.left, oy: (ay + by) / 2 - box.top, el }
      pan = null
      swipe = null
      e.preventDefault()
    } else if (e.touches.length === 1) {
      const [x, y] = top(e.touches[0])
      if (zoom > 1) pan = { x, y }
      swipe = {
        x, y, t: Date.now(),
        atLeft: r.scrollLeft <= 1,
        atRight: r.scrollLeft >= r.scrollWidth - r.clientWidth - 1,
      }
    }
  }, { passive: false })
  doc.addEventListener('touchmove', (e) => {
    const r = view?.renderer
    if (!r) return
    if (pinch && e.touches.length === 2) {
      pinch.z = Math.min(MAX_ZOOM, Math.max(0.8, pinch.z0 * dist(e.touches[0], e.touches[1]) / pinch.d0))
      pinch.el.style.transform = `scale(${pinch.z / zoom})`
      e.preventDefault()
    } else if (pan && e.touches.length === 1 && !selecting()) {
      const [x, y] = top(e.touches[0])
      r.scrollBy(pan.x - x, pan.y - y)
      pan = { x, y }
      e.preventDefault()
    }
  }, { passive: false })
  const end = (e) => {
    if (pinch && e.touches.length < 2) {
      pinch.el.style.transform = ''
      pinch.el.style.willChange = ''
      setZoom(pinch.z, pinch.ox, pinch.oy)
      pinch = null
    }
    if (swipe && !e.touches.length && e.changedTouches?.length) {
      // A quick, mostly-horizontal flick turns the page. Zoomed in, only once the
      // page is already panned to that edge, so a pan never turns it by accident.
      const [x, y] = top(e.changedTouches[0])
      const dx = x - swipe.x
      const dy = y - swipe.y
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - swipe.t < 800 && !selecting()) {
        if (dx < 0 && (zoom === 1 || swipe.atRight)) view.goRight()
        else if (dx > 0 && (zoom === 1 || swipe.atLeft)) view.goLeft()
      }
    }
    if (!e.touches.length) {
      pan = null
      swipe = null
    }
  }
  doc.addEventListener('touchend', end)
  doc.addEventListener('touchcancel', end)
  // iOS's own page pinch would zoom the whole WebView, chrome-less and blurry.
  doc.addEventListener('gesturestart', (e) => e.preventDefault())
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
  isPdf = String.fromCharCode(...bytes.subarray(0, 5)) === '%PDF-'
  if (!isPdf && isDrmProtected(bytes)) {
    post({ type: 'error', code: 'drm', message: 'This book is protected with DRM.' })
    return
  }
  const file = new File([bytes], name || (isPdf ? 'book.pdf' : 'book.epub'), {
    type: isPdf ? 'application/pdf' : 'application/epub+zip',
  })

  view = document.createElement('foliate-view')
  document.body.append(view)
  view.addEventListener('load', (e) => {
    attachTaps(e.detail.doc, e.detail.index)
    attachSelection(e.detail.doc, e.detail.index)
    if (isPdf) {
      watchPdfPage(e.detail.doc, e.detail.index)
      attachZoom(e.detail.doc)
    }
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
    // A zoomed reader starts each new page at its top-left.
    if (isPdf && zoom > 1) view.renderer.scrollTo(0, 0)
    lastRange = d.cfi
    // A PDF's own pages are the unit: page n of N, and the last page is 100%.
    const pdfPage = isPdf ? view.renderer.index : -1
    const pdfPages = isPdf ? view.book.sections.length : 0
    post({
      type: 'relocate',
      cfi: d.cfi,
      fraction: isPdf ? (pdfPages > 1 ? pdfPage / (pdfPages - 1) : 1) : d.fraction ?? 0,
      tocLabel: d.tocItem?.label ? String(d.tocItem.label).trim() : null,
      pageLabel: isPdf ? String(pdfPage + 1) : d.pageItem?.label ?? null,
      sectionMinutesLeft: isPdf ? null : d.time?.section ?? null,
      // foliate "locations": fixed ~1,500-character steps through the whole book.
      // Unlike screen pages they don't change with type size, so the app counts
      // pages read in these (lib/reader/readSession.ts). For a PDF, its pages.
      loc: isPdf ? pdfPage : d.location?.current ?? null,
      locTotal: isPdf ? pdfPages : d.location?.total ?? null,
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
  if (isPdf) attachZoom(document)

  const { book } = view
  await view.init({ lastLocation: cfi || null, showTextStart: !cfi })
  post({
    type: 'opened',
    title: text(book.metadata?.title),
    author: text(book.metadata?.author),
    toc: flattenToc(book.toc),
    hasPageList: isPdf || !!book.pageList?.length,
    isPdf,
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
