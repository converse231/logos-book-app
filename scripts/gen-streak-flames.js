// Animated streak flames: a still book + a strip of flame frames played over it.
//
//   node scripts/gen-streak-flames.js [day]
//
// Input, per day, in assets/_originals/streak-fires/:
//   day-<n>.png        the painting (book + flame + sparks), 1254×1254
//   book-<n>.png       an edit of it with the flame and sparks removed
//   flame-day-<n>.png  a sprite sheet: 6 flame-only frames, 3 columns × 2 rows
// (book-day-<n>.png is accepted for the book too.)
//
// Output, in assets/streak-fires/:
//   day-<n>-book.webp   the book, plus the painting's own sparks, at the size the
//                       still flames use (768², the same canvas as day-<n>.webp)
//   day-<n>-flame.webp  the frames side by side, each cut to one shared box
// and prints the `anim` entry for lib/streakCelebration.ts.
//
// Every frame is laid over the painting's own flame: one scale for all frames
// (so the flicker in height survives), and each frame's bottom tip put where the
// painting's tip is. Frames SHOULD differ in shape above the base (that is the
// animation); only a base that changes width between frames reads as a wobble;
// the fix for that is a new sheet, not more alignment.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const SRC = path.join(__dirname, '..', 'assets/_originals/streak-fires');
const OUT = path.join(__dirname, '..', 'assets/streak-fires');
const N = 1254; // painting canvas
const OUT_N = 768; // what the app's still flames use
const COLS = 3, ROWS = 2;

const raw = async (f, w, h) => {
  const img = sharp(f).ensureAlpha();
  const { data, info } = await (w ? img.resize(w, h, { fit: 'fill' }) : img).raw().toBuffer({ resolveWithObject: true });
  return { d: data, w: info.width, h: info.height };
};

/** Connected components of `on`, largest first, each with its pixel list + bbox. */
function components(on, w, h) {
  const seen = new Uint8Array(w * h), out = [];
  for (let s = 0; s < w * h; s++) {
    if (!on[s] || seen[s]) continue;
    const px = [], st = [s];
    seen[s] = 1;
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    while (st.length) {
      const i = st.pop(), x = i % w, y = (i / w) | 0;
      px.push(i);
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const j of [i - 1, i + 1, i - w, i + w]) {
        if (j < 0 || j >= w * h || seen[j] || !on[j]) continue;
        if ((j === i - 1 && x === 0) || (j === i + 1 && x === w - 1)) continue;
        seen[j] = 1;
        st.push(j);
      }
    }
    out.push({ px, x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
  return out.sort((a, b) => b.px.length - a.px.length);
}

/** Centre x of a shape's lowest rows: where a flame meets the page. */
function tipX(c, w) {
  const ys = c.px.map((i) => (i / w) | 0), cut = c.y1 - Math.max(2, Math.round(c.h * 0.03));
  const xs = c.px.filter((_, k) => ys[k] >= cut).map((i) => i % w);
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

async function build(day) {
  const pFile = path.join(SRC, `day-${day}.png`);
  const bFile = [`book-${day}.png`, `book-day-${day}.png`].map((f) => path.join(SRC, f)).find(fs.existsSync);
  const sFile = path.join(SRC, `flame-day-${day}.png`);
  if (!bFile || !fs.existsSync(sFile)) return console.log(`  day ${day}: needs book-day-${day}.png and flame-day-${day}.png`);

  const P = await raw(pFile, N, N), B = await raw(bFile, N, N);

  // The book edit may have drifted a few px: find the shift that best lays it on
  // the painting's book (compared below the flame's reach, where only book is).
  let best = { c: Infinity, dx: 0, dy: 0 };
  for (let dy = -16; dy <= 16; dy += 2)
    for (let dx = -16; dx <= 16; dx += 2) {
      let c = 0;
      for (let y = Math.round(N * 0.62); y < N; y += 3)
        for (let x = 0; x < N; x += 3) {
          const sx = x - dx, sy = y - dy;
          const a = P.d[(y * N + x) * 4 + 3] > 128;
          const b = sx >= 0 && sx < N && sy >= 0 && sy < N && B.d[(sy * N + sx) * 4 + 3] > 128;
          if (a !== b) c++;
        }
      if (c < best.c) best = { c, dx, dy };
    }
  const bookAt = (x, y) => {
    const sx = x - best.dx, sy = y - best.dy;
    return sx >= 0 && sx < N && sy >= 0 && sy < N ? (sy * N + sx) * 4 : -1;
  };

  // Flame + sparks = painted in the painting but not in the book (or a different colour).
  const diff = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const p = i * 4;
    if (P.d[p + 3] < 128) continue;
    const q = bookAt(i % N, (i / N) | 0);
    if (q < 0 || B.d[q + 3] < 128) { diff[i] = 1; continue; }
    const dr = P.d[p] - B.d[q], dg = P.d[p + 1] - B.d[q + 1], db = P.d[p + 2] - B.d[q + 2];
    if (dr * dr + dg * dg + db * db > 70 * 70) diff[i] = 1;
  }
  const parts = components(diff, N, N).filter((c) => c.px.length > 150);
  // The flame is the biggest blob of the diff after an opening (erode, then grow
  // back inside the diff). A book edit that redrew the page lines leaves thin
  // strokes in the diff; without this they join the flame and drag its box and
  // base across the page (day 50 did exactly that).
  const R = 5;
  const erode = (m) => {
    const h = new Uint8Array(N * N), o = new Uint8Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let ok = 1;
      for (let d = -R; d <= R && ok; d++) { const xx = x + d; if (xx < 0 || xx >= N || !m[y * N + xx]) ok = 0; }
      h[y * N + x] = ok;
    }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let ok = 1;
      for (let d = -R; d <= R && ok; d++) { const yy = y + d; if (yy < 0 || yy >= N || !h[yy * N + x]) ok = 0; }
      o[y * N + x] = ok;
    }
    return o;
  };
  const core = components(erode(diff), N, N)[0];
  const grown = new Uint8Array(N * N);
  for (const i of core.px) {
    const x = i % N, y = (i / N) | 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && xx < N && yy >= 0 && yy < N && diff[yy * N + xx]) grown[yy * N + xx] = 1;
    }
  }
  const flame = components(grown, N, N)[0];
  const sparks = parts.slice(1).filter((c) => c.y1 < flame.y1 - flame.h * 0.15); // not page specks at the base
  const tip = { x: tipX(flame, N), y: flame.y1 };

  // Frames: the biggest shape in each cell of the sheet.
  const S = await raw(sFile);
  const cw = S.w / COLS, ch = S.h / ROWS;
  const frames = [];
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++) {
      const x0 = Math.round(c * cw), y0 = Math.round(r * ch), w = Math.round(cw), h = Math.round(ch);
      const on = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) on[y * w + x] = S.d[((y0 + y) * S.w + x0 + x) * 4 + 3] > 128 ? 1 : 0;
      // The flame plus any wisp that broke off it; the base tip is the main shape's.
      const [main, ...rest] = components(on, w, h);
      if (!main) throw new Error(`flame-day-${day}.png: cell ${r},${c} is empty`);
      // (a piece touching the cell's edge is a neighbouring frame's sliver)
      const all = [main, ...rest.filter((p) => p.px.length > 40 && p.x0 > 0 && p.y0 > 0 && p.x1 < w - 1 && p.y1 < h - 1)];
      const f = {
        px: all.flatMap((p) => p.px),
        x0: Math.min(...all.map((p) => p.x0)), y0: Math.min(...all.map((p) => p.y0)),
        x1: Math.max(...all.map((p) => p.x1)), y1: main.y1,
      };
      frames.push({ ...f, w: f.x1 - f.x0 + 1, h: f.y1 - f.y0 + 1, ox: x0, oy: y0, cw: w, tx: tipX(main, w) });
    }
  const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
  // One scale for every frame, set by frame 1 (the painting's own pose) so the
  // others keep how much taller, shorter or wider they are.
  const scale = (flame.w / frames[0].w + flame.h / frames[0].h) / 2;

  // Each frame placed on the painting canvas, then one box round all of them.
  // (each cell scaled by `scale`, its tip landing on the painting's tip)
  const placed = frames.map((f) => ({ f, left: tip.x - f.tx * scale, top: tip.y + 1 - (f.y1 + 1) * scale }));
  let bx0 = N, by0 = N, bx1 = 0, by1 = 0;
  for (const p of placed) {
    bx0 = Math.min(bx0, p.left + p.f.x0 * scale); bx1 = Math.max(bx1, p.left + (p.f.x1 + 1) * scale);
    by0 = Math.min(by0, p.top + p.f.y0 * scale); by1 = Math.max(by1, p.top + (p.f.y1 + 1) * scale);
  }
  const pad = 6;
  const box = { x: Math.floor(bx0) - pad, y: Math.floor(by0) - pad, w: Math.ceil(bx1 - bx0) + pad * 2, h: Math.ceil(by1 - by0) + pad * 2 };

  // Strip, at the app's resolution.
  const k = OUT_N / N;
  const fw = Math.round(box.w * k), fh = Math.round(box.h * k);
  const tiles = [];
  for (const [i, p] of placed.entries()) {
    // just this frame's shape (a neighbour's edge can sit in its cell)
    const cell = Buffer.alloc(p.f.cw * ch * 4);
    for (const px of p.f.px) {
      const x = px % p.f.cw, y = (px / p.f.cw) | 0, s = ((p.f.oy + y) * S.w + p.f.ox + x) * 4;
      S.d.copy(cell, (y * p.f.cw + x) * 4, s, s + 4);
    }
    // pull in the soft rim the >128 cut left out
    for (let y = 0; y < ch; y++)
      for (let x = 0; x < p.f.cw; x++) {
        const t = (y * p.f.cw + x) * 4;
        if (cell[t + 3] || x < p.f.x0 - 3 || x > p.f.x1 + 3 || y < p.f.y0 - 3 || y > p.f.y1 + 3) continue;
        const s = ((p.f.oy + y) * S.w + p.f.ox + x) * 4;
        if (S.d[s + 3] > 0 && S.d[s + 3] <= 128) S.d.copy(cell, t, s, s + 4);
      }
    const img = await sharp(cell, { raw: { width: p.f.cw, height: Math.round(ch), channels: 4 } })
      .resize(Math.round(p.f.cw * scale * k), Math.round(ch * scale * k))
      .png().toBuffer();
    const meta = await sharp(img).metadata();
    const left = Math.round((p.left - box.x) * k), top = Math.round((p.top - box.y) * k);
    // clip to the frame box
    const cl = Math.max(0, -left), ct = Math.max(0, -top);
    const cwid = Math.min(meta.width - cl, fw - Math.max(0, left)), chei = Math.min(meta.height - ct, fh - Math.max(0, top));
    const piece = await sharp(img).extract({ left: cl, top: ct, width: cwid, height: chei }).toBuffer();
    tiles.push({ input: piece, left: i * fw + Math.max(0, left), top: Math.max(0, top) });
  }
  await sharp({ create: { width: fw * frames.length, height: fh, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(tiles).webp({ quality: 84, alphaQuality: 90, effort: 6 })
    .toFile(path.join(OUT, `day-${day}-flame.webp`));

  // Book (moved onto the painting) + the painting's own sparks.
  const bookOut = Buffer.alloc(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    const q = bookAt(i % N, (i / N) | 0);
    if (q >= 0) B.d.copy(bookOut, i * 4, q, q + 4);
  }
  for (const s of sparks)
    for (let y = s.y0 - 4; y <= s.y1 + 4; y++)
      for (let x = s.x0 - 4; x <= s.x1 + 4; x++) {
        const p = (y * N + x) * 4;
        if (P.d[p + 3] && !bookOut[p + 3]) P.d.copy(bookOut, p, p, p + 4);
      }
  await sharp(bookOut, { raw: { width: N, height: N, channels: 4 } })
    .resize(OUT_N, OUT_N).webp({ quality: 84, alphaQuality: 90, effort: 6 })
    .toFile(path.join(OUT, `day-${day}-book.webp`));

  const widths = frames.map((f) => f.w), heights = frames.map((f) => f.h);
  console.log(`  day ${day}: book moved ${best.dx},${best.dy}px; ${sparks.length} sparks; ${frames.length} frames, scale ${scale.toFixed(3)}`);
  console.log(`    frame widths ${widths.join(' ')}  heights ${heights.join(' ')}  (spread ${(((Math.max(...widths) - Math.min(...widths)) / med(widths)) * 100).toFixed(0)}% / ${(((Math.max(...heights) - Math.min(...heights)) / med(heights)) * 100).toFixed(0)}%)`);
  console.log(`    anim: { book: require('@/assets/streak-fires/day-${day}-book.webp'), flame: require('@/assets/streak-fires/day-${day}-flame.webp'), frames: ${frames.length}, box: { x: ${box.x}, y: ${box.y}, w: ${box.w}, h: ${box.h} } },`);
}

(async () => {
  const only = process.argv[2];
  const days = fs.readdirSync(SRC).map((f) => f.match(/^flame-day-(\d+)\.png$/)?.[1]).filter(Boolean).filter((d) => !only || d === only);
  if (!days.length) console.log('No flame-day-*.png sheets in assets/_originals/streak-fires/.');
  for (const d of days) await build(d);
})();
