// Closet items, the way dress-up games make them: drawn ON the body.
//
//   node scripts/extract-closet-layer.js            (every dressed-*.png)
//   node scripts/extract-closet-layer.js hat-beret  (one)
//
// Input:  assets/_originals/closet/base-neutral.png
//         assets/_originals/closet/dressed-<slot>-<key>.png — Q wearing the item,
//         made by the generator from base-neutral ("dress Q in X").
//         assets/_originals/closet/alone-<slot>-<key>.png — OPTIONAL, and better:
//         an edit of the dressed picture with Q erased. Used as the art, placed
//         where the dressed picture says (step 6).
// Output: assets/_originals/closet/<slot>-<key>.png — the item ALONE, on Q's own
//         canvas, shaped to his body, everything behind him simply absent. Then
//         gen-closet-art.js encodes it as an overlay.
//
// The generator redraws the WHOLE image when it dresses Q. No generator promises
// to leave the rest untouched (OpenAI's own docs: a mask is "guidance"), and in
// practice it shifts or stretches the picture slightly and can change his face
// (the first beret came back with his eyes closed and mouth open). So this does
// not trust "what changed" on its own. Five steps:
//
//  1. ALIGN. Find the shift and scale that put the dressed Q back on top of the
//     base (coarse search on the silhouettes, then a fine one), and warp it there.
//  2. CHANGED. A pixel is a candidate if it matches no base pixel within R px —
//     the generator's redraw of Q's outline is forgiven, real paint is not.
//  3. WHERE IT BELONGS. Candidates are kept only inside the item's SLOT REGION
//     (a hat above the brows, boots at the feet...), and never in the face —
//     so a changed expression can't leak into a layer, whatever the generator
//     did to it. Glasses are the one item that lives in the face band; for them
//     the eyes themselves are cut out, so Q can still blink behind the lenses.
//
//  4. NOTHING OF Q. The layer must be the item alone — dress-up games' item art
//     has no body in it. Anything of Q the generator redrew sits a few px off
//     the base and draws a SECOND outline over him (seen on the first batch:
//     eyelids inside glasses, an ear stroke under the beret, fur and a leg
//     line round the vest). So his fur is never kept, and every pixel must sit
//     near paint Q doesn't have. Glasses get their own rules (see below).
//  5. TINTED LENSES get a translucent wash over each eye, so the real eye — and
//     every expression — shows through the glass.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const DIR = path.join(__dirname, '..', 'assets', '_originals', 'closet');
const W = 880; // work at 2x the app's 440×660 canvas
const H = 1320;
const K = W / 440; // base-px → work-px
const THRESH = 46; // RGB distance (0–441) counted as "changed"
const R = 3; // misregistration forgiven, in work px
const MIN_REGION = 220; // work px; smaller islands are noise

// ── where each slot's items may live, in base px (440×660) ─────────────────────
// Measured on base-neutral: eyes (160,210)/(268,210), brows ~y172, nose y230,
// mouth y255, chin ~y298, paws (95,420)/(330,420), soles y570.
const FACE = { x0: 112, x1: 318, y0: 176, y1: 288 };
const EYES = [
  { cx: 160, cy: 210, rx: 19, ry: 23 },
  { cx: 268, cy: 210, rx: 19, ry: 23 },
];
const REGION = {
  hat: (x, y) => y < 186,
  // glasses: the lenses' band minus the eyes (Q blinks behind them) and minus the
  // nose and mouth; below the face, only a monocle chain's side of it
  glasses: (x, y) =>
    x > 86 && x < 344 && y > 166 && y < 264 && !onMouth(x, y) && !EYES.some((e) => ((x - e.cx) / e.rx) ** 2 + ((y - e.cy) / e.ry) ** 2 < 1) ||
    (x > 86 && x < 344 && y >= 264 && y < 340 && !(x > 124 && x < 306 && y < 288)), // a monocle chain hangs beside the muzzle
  neck: (x, y) => x > 96 && x < 334 && y > 262 && y < 480, // a scarf's tail hangs down the front
  body: (x, y) => x > 60 && x < 372 && y > 270 && y < 566,
};
// Q's nose and mouth, traced from the base's own ink (+5px) the first time a
// base is read: a hand-drawn box notched every lens that came near the nose.
let MOUTH = null;
function traceMouth(b) {
  MOUTH = new Uint8Array(440 * 660);
  const PAD = 5;
  for (let y = 214; y < 272; y++)
    for (let x = 170; x < 262; x++) {
      const q = (y * K * W + x * K) * 4;
      if (b[q + 3] < 24 || b[q] > 100 || b[q + 1] > 90) continue;
      for (let oy = -PAD; oy <= PAD; oy++) for (let ox = -PAD; ox <= PAD; ox++) MOUTH[(y + oy) * 440 + x + ox] = 1;
    }
}
const onMouth = (x, y) => !!MOUTH && MOUTH[Math.round(y) * 440 + Math.round(x)] === 1;
const inFace = (x, y) => x > FACE.x0 && x < FACE.x1 && y > FACE.y0 && y < FACE.y1;
function allowed(slot, bx, by) {
  const r = REGION[slot];
  if (!r || !r(bx, by)) return false;
  return slot === 'glasses' || !inFace(bx, by); // glasses carry their own face rule
}

async function rgba(file, w = W, h = H) {
  return sharp(file).resize(w, h, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).ensureAlpha().raw().toBuffer();
}

// ── 1. align ───────────────────────────────────────────────────────────────────
/** Mean silhouette mismatch when the dressed image is scaled by s about the
 *  canvas centre and shifted by (dx,dy), sampled on a w×h grid. */
function cost(a, b, w, h, s, dx, dy) {
  const cx = w / 2, cy = h / 2;
  let sum = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const sx = Math.round((x - cx - dx) / s + cx);
      const sy = Math.round((y - cy - dy) / s + cy);
      const ad = sx >= 0 && sx < w && sy >= 0 && sy < h ? a[sy * w + sx] : 0;
      sum += Math.abs(ad - b[y * w + x]);
    }
  }
  return sum / (w * h);
}
async function alphaOf(file, w, h) {
  const buf = await rgba(file, w, h);
  const o = new Float32Array(w * h);
  for (let i = 0; i < o.length; i++) o[i] = buf[i * 4 + 3] / 255;
  return o;
}
/** Shift (in work px) and scale that put `dressed` back on top of `base`. Garments
 *  add silhouette (a cape, a hat) whatever the alignment, so they cost the same at
 *  every candidate — the minimum is still where Q himself lines up. */
async function align(baseFile, dressedFile) {
  const cw = 110, ch = 165; // coarse: 1/8 of work size
  const A = await alphaOf(dressedFile, cw, ch);
  const B = await alphaOf(baseFile, cw, ch);
  let best = { s: 1, dx: 0, dy: 0, c: Infinity };
  for (let s = 0.92; s <= 1.0801; s += 0.01)
    for (let dx = -10; dx <= 10; dx++)
      for (let dy = -10; dy <= 10; dy++) {
        const c = cost(A, B, cw, ch, s, dx, dy);
        if (c < best.c) best = { s, dx, dy, c };
      }
  // Fine: 1/2 of work size, around the coarse answer.
  const fw = 440, fh = 660;
  const A2 = await alphaOf(dressedFile, fw, fh);
  const B2 = await alphaOf(baseFile, fw, fh);
  let fine = { s: best.s, dx: best.dx * 4, dy: best.dy * 4, c: Infinity };
  const seed = { ...fine };
  for (let s = seed.s - 0.008; s <= seed.s + 0.0081; s += 0.002)
    for (let dx = seed.dx - 5; dx <= seed.dx + 5; dx++)
      for (let dy = seed.dy - 5; dy <= seed.dy + 5; dy++) {
        const c = cost(A2, B2, fw, fh, s, dx, dy);
        if (c < fine.c) fine = { s, dx, dy, c };
      }
  return { s: fine.s, dx: fine.dx * 2, dy: fine.dy * 2, mismatch: fine.c }; // back to work px
}
/** Warp the dressed image onto the base's frame (bilinear). */
function warp(src, t) {
  const out = Buffer.alloc(W * H * 4);
  const cx = W / 2, cy = H / 2;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const fx = (x - cx - t.dx) / t.s + cx;
      const fy = (y - cy - t.dy) / t.s + cy;
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      if (x0 < 0 || y0 < 0 || x0 >= W - 1 || y0 >= H - 1) continue;
      const ax = fx - x0, ay = fy - y0;
      const o = (y * W + x) * 4;
      for (let c = 0; c < 4; c++) {
        const p00 = src[(y0 * W + x0) * 4 + c], p10 = src[(y0 * W + x0 + 1) * 4 + c];
        const p01 = src[((y0 + 1) * W + x0) * 4 + c], p11 = src[((y0 + 1) * W + x0 + 1) * 4 + c];
        out[o + c] = Math.round((p00 * (1 - ax) + p10 * ax) * (1 - ay) + (p01 * (1 - ax) + p11 * ax) * ay);
      }
    }
  return out;
}

// ── 2/3. changed, and where it belongs ─────────────────────────────────────────
function erode(m) {
  const o = new Uint8Array(m.length);
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      o[i] = m[i] && m[i - 1] && m[i + 1] && m[i - W] && m[i + W] ? 1 : 0;
    }
  return o;
}
function dilate(m) {
  const o = new Uint8Array(m.length);
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      o[i] = m[i] || m[i - 1] || m[i + 1] || m[i - W] || m[i + W] ? 1 : 0;
    }
  return o;
}
function dropSmall(m) {
  const seen = new Uint8Array(m.length);
  const out = new Uint8Array(m.length);
  const stack = [];
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    const region = [];
    stack.push(s);
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop();
      region.push(i);
      const x = i % W;
      for (const j of [i - 1, i + 1, i - W, i + W]) {
        if (j < 0 || j >= m.length) continue;
        if ((j === i - 1 && x === 0) || (j === i + 1 && x === W - 1)) continue;
        if (m[j] && !seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    if (region.length >= MIN_REGION) for (const i of region) out[i] = 1;
  }
  return out;
}
/** Drop pieces with no solid core: bare outline fragments. When the generator
 *  redraws Q's ear or tail outline a few px off, that stroke survives as a thin
 *  arc beside the item (seen on the pilot beret and overalls). Real clothing has
 *  a body; a component is kept only if some of it survives CORE erosions. */
const CORE = 4;
function dropThin(m) {
  let core = m;
  for (let k = 0; k < CORE; k++) core = erode(core);
  const out = new Uint8Array(m.length);
  const seen = new Uint8Array(m.length);
  const stack = [];
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    const region = [];
    let solid = false;
    stack.push(s);
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop();
      region.push(i);
      if (core[i]) solid = true;
      const x = i % W;
      for (const j of [i - 1, i + 1, i - W, i + W]) {
        if (j < 0 || j >= m.length) continue;
        if ((j === i - 1 && x === 0) || (j === i + 1 && x === W - 1)) continue;
        if (m[j] && !seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    if (solid) for (const i of region) out[i] = 1;
  }
  return out;
}

/** Fill enclosed holes (an item the same colour as the fur under it comes out
 *  hollow; its ink outline still encloses the inside). Only inside the slot's
 *  region, and never in the face. */
function fillHoles(m, d, slot) {
  const outside = new Uint8Array(m.length);
  const stack = [];
  const push = (i) => {
    if (!m[i] && !outside[i]) {
      outside[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < W; x++) {
    push(x);
    push((H - 1) * W + x);
  }
  for (let y = 0; y < H; y++) {
    push(y * W);
    push(y * W + W - 1);
  }
  while (stack.length) {
    const i = stack.pop();
    const x = i % W;
    if (x > 0) push(i - 1);
    if (x < W - 1) push(i + 1);
    if (i >= W) push(i - W);
    if (i < m.length - W) push(i + W);
  }
  const o = new Uint8Array(m);
  for (let i = 0; i < m.length; i++) {
    if (m[i] || outside[i] || d[i * 4 + 3] < 24) continue;
    const bx = (i % W) / K, by = ((i / W) | 0) / K;
    if (!allowed(slot, bx, by) || inFace(bx, by)) continue;
    o[i] = 1;
  }
  return o;
}

/** Scale and shift (work px, about the canvas centre, as warp() takes them) that
 *  lay the alone item's silhouette over the footprint `m`. Started from their
 *  bounding boxes, so it holds even if the generator re-centred the item;
 *  refined on a half-size grid against the footprint. */
function placeOver(a, m) {
  const bbox = (on) => {
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let i = 0; i < W * H; i++)
      if (on(i)) {
        const x = i % W, y = (i / W) | 0;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    return { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  };
  const A = bbox((i) => a[i * 4 + 3] > 128);
  const M = bbox((i) => m[i] === 1);
  if (A.x1 < 0 || M.x1 < 0) return null;
  const C = { x: W / 2, y: H / 2 };
  const s0 = (M.w + M.h) / (A.w + A.h);
  const d0 = { x: M.cx - C.x - (A.cx - C.x) * s0, y: M.cy - C.y - (A.cy - C.y) * s0 };
  // half-size grids
  const hw = W / 2, hh = H / 2;
  const ah = new Uint8Array(hw * hh), mh = new Uint8Array(hw * hh);
  for (let y = 0; y < hh; y++)
    for (let x = 0; x < hw; x++) {
      ah[y * hw + x] = a[(y * 2 * W + x * 2) * 4 + 3] > 128 ? 1 : 0;
      mh[y * hw + x] = m[y * 2 * W + x * 2];
    }
  const pad = 0.25;
  const wx0 = Math.max(0, Math.floor((M.x0 - M.w * pad) / 2)), wx1 = Math.min(hw - 1, Math.ceil((M.x1 + M.w * pad) / 2));
  const wy0 = Math.max(0, Math.floor((M.y0 - M.h * pad) / 2)), wy1 = Math.min(hh - 1, Math.ceil((M.y1 + M.h * pad) / 2));
  let best = { s: s0, dx: d0.x / 2, dy: d0.y / 2, c: Infinity };
  for (let f = 0.94; f <= 1.0601; f += 0.01) {
    const sc = s0 * f;
    for (let ddx = -12; ddx <= 12; ddx++)
      for (let ddy = -12; ddy <= 12; ddy++) {
        const dx = d0.x / 2 + ddx, dy = d0.y / 2 + ddy;
        let c = 0;
        for (let y = wy0; y <= wy1; y++)
          for (let x = wx0; x <= wx1; x++) {
            const sx = Math.round((x - hw / 2 - dx) / sc + hw / 2), sy = Math.round((y - hh / 2 - dy) / sc + hh / 2);
            const av = sx >= 0 && sx < hw && sy >= 0 && sy < hh ? ah[sy * hw + sx] : 0;
            if (av !== mh[y * hw + x]) c++;
          }
        if (c < best.c) best = { s: sc, dx, dy, c };
      }
  }
  return { s: best.s, dx: best.dx * 2, dy: best.dy * 2 };
}

async function extract(baseFile, dressedFile, outFile, slot, aloneFile) {
  const b = await rgba(baseFile);
  if (!MOUTH) traceMouth(b);
  // No dressed picture: the alone one was drawn straight onto Q's canvas, so it
  // already sits where it belongs. Steps 1–5 then compare the base with itself
  // and find nothing; step 6 takes the alone picture as it is.
  const aloneOnly = !fs.existsSync(dressedFile);
  const t = aloneOnly ? { s: 1, dx: 0, dy: 0, mismatch: 0 } : await align(baseFile, dressedFile);
  const d = aloneOnly ? b : warp(await rgba(dressedFile), t);

  const T2 = THRESH * THRESH;
  let m = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = (y * W + x) * 4;
      if (d[p + 3] < 24) continue;
      if (!allowed(slot, x / K, y / K)) continue; // 3. where it belongs
      let matched = false; // 2. changed?
      for (let oy = -R; oy <= R && !matched; oy++) {
        const yy = y + oy;
        if (yy < 0 || yy >= H) continue;
        for (let ox = -R; ox <= R; ox++) {
          const xx = x + ox;
          if (xx < 0 || xx >= W) continue;
          const q = (yy * W + xx) * 4;
          if (b[q + 3] < 24) continue;
          const dr = d[p] - b[q], dg = d[p + 1] - b[q + 1], db = d[p + 2] - b[q + 2];
          if (dr * dr + dg * dg + db * db <= T2) {
            matched = true;
            break;
          }
        }
      }
      if (!matched) m[y * W + x] = 1;
    }
  }
  // 4. NOTHING OF Q. The layer is the item alone, the way a dress-up game's
  // item art is: Q's own outline lives in the base, so any of Q that the
  // generator redrew (an ear a few px off, fur at a vest's edge, the eyelids
  // inside a pair of glasses) would draw a SECOND outline over him.
  //  a. Anchored to real paint. Seeds are candidates whose colour Q doesn't
  //     have nearby (plum felt, gold leaf) and that are neither his fur nor his
  //     ink. A candidate survives only within GROW px of a seed: the item's own
  //     ink outline stays, a stray redrawn stroke goes.
  //  b. Never his fur. Nothing worn on Q uses his orange (art rule), so any of
  //     it is Q. An orange part fully inside an item (a candle flame behind
  //     lantern glass) comes back through fillHoles.
  // Glasses skip (a): their rims ARE near-ink. For them (b) also drops cream,
  // white and blush — the eyelids and cheeks the generator redraws round the
  // lenses — and holes stay open, because lenses are clear.
  const RF = 10, GROW = 10, CLOSE = 6;
  // Q's fur measured on the base: r 237–255, g 114–151, b 40–64. A coral ribbon (g ~100) is not fur.
  const isFur = (p, c = d) => c[p] >= 228 && c[p + 1] >= 110 && c[p + 1] <= 162 && c[p + 2] <= 74;
  const isInk = (p, c = d) => c[p] < 80 && c[p + 1] < 70 && c[p + 2] < 60;
  const isSkin = (p, c = d) =>
    c[p + 2] <= c[p + 1] + 6 && // warm: Q's cream and blush, never a lilac lens
    ((c[p] > 215 && c[p + 1] > 195 && c[p + 2] > 196) || // cream (b >= 205 on the base), eye white
      (c[p] > 220 && c[p + 1] > 140 && c[p + 1] < 210 && c[p + 2] > 110 && c[p + 2] < 190 && c[p] - c[p + 1] > 30)); // blush
  const glasses = slot === 'glasses';
  let seed = new Uint8Array(W * H);
  for (let i = 0; i < m.length && !glasses; i++) {
    if (!m[i]) continue;
    const x = i % W, y = (i / W) | 0, p = i * 4;
    if (isFur(p) || isInk(p)) continue;
    let near = false;
    for (let oy = -RF; oy <= RF && !near; oy += 2) {
      const yy = y + oy;
      if (yy < 0 || yy >= H) continue;
      for (let ox = -RF; ox <= RF; ox += 2) {
        const xx = x + ox;
        if (xx < 0 || xx >= W) continue;
        const q = (yy * W + xx) * 4;
        if (b[q + 3] < 24) continue;
        const dr = d[p] - b[q], dg = d[p + 1] - b[q + 1], db = d[p + 2] - b[q + 2];
        if (dr * dr + dg * dg + db * db <= T2) {
          near = true;
          break;
        }
      }
    }
    if (!near) seed[i] = 1;
  }
  seed = dropSmall(erode(seed)); // specks of seed are noise too
  for (let k = 0; k < GROW; k++) seed = dilate(seed);
  if (!glasses) for (let i = 0; i < m.length; i++) m[i] &= seed[i];
  m = dropSmall(dilate(erode(m)));
  m = dropThin(m);
  for (let i = 0; i < m.length; i++) if (m[i] && (isFur(i * 4) || (glasses && isSkin(i * 4)))) m[i] = 0;
  m = dropSmall(m); // crumbs left where fur was
  if (!glasses) {
    // Close narrow gaps: a dark item over Q's ink lines (an apron over his legs)
    // matches that ink and opens thin channels, which then show the base's legs
    // through it. Bridged from the item's own paint, never with fur or cream.
    let c = m;
    for (let k = 0; k < CLOSE; k++) c = dilate(c);
    for (let k = 0; k < CLOSE; k++) c = erode(c);
    for (let i = 0; i < m.length; i++) {
      if (!c[i] || m[i] || d[i * 4 + 3] < 24 || isFur(i * 4) || isSkin(i * 4)) continue;
      const bx = (i % W) / K, by = ((i / W) | 0) / K;
      if (allowed(slot, bx, by)) m[i] = 1;
    }
    m = fillHoles(m, d, slot);
  }
  m = dilate(m); // keep the anti-aliased rim
  // Re-apply the region after growing, so the face stays clean.
  for (let i = 0; i < m.length; i++) if (m[i] && !allowed(slot, (i % W) / K, ((i / W) | 0) / K)) m[i] = 0;

  // 6. ALONE. If there is also a picture of the item with Q erased
  // (alone-<id>.png, an edit of the dressed one), THAT is the art: whole, with
  // its own clean edges, nothing cut away by Q's lines. The footprint found
  // above only says where it goes (placeOver).
  let src = d;
  let placed = null;
  if (aloneFile && fs.existsSync(aloneFile)) {
    const a = await rgba(aloneFile);
    const corners = [0, W - 1, (H - 1) * W, H * W - 1].filter((i) => a[i * 4 + 3] > 200).length;
    if (corners >= 3) {
      console.log(`  ! ${path.basename(aloneFile)} has no transparent background — using the dressed picture`);
    } else if ((placed = aloneOnly ? { s: 1, dx: 0, dy: 0 } : placeOver(a, m))) {
      src = warp(a, placed);
      // The item is the TOP layer, kept whole: no region, no cut-outs for his
      // mouth or eyes (those notched the glasses). Only stray fur the eraser
      // left behind goes; nothing worn on Q uses his orange.
      m = new Uint8Array(W * H);
      for (let i = 0; i < m.length; i++) if (src[i * 4 + 3] >= 16 && !isFur(i * 4, src)) m[i] = 1;
      m = dropSmall(m);
    }
  }

  const out = Buffer.alloc(W * H * 4);
  let count = 0;
  for (let i = 0, p = 0; i < m.length; i++, p += 4) {
    if (!m[i]) continue;
    out[p] = src[p];
    out[p + 1] = src[p + 1];
    out[p + 2] = src[p + 2];
    out[p + 3] = src[p + 3];
    count++;
  }
  // 5. TINTED LENSES. The eyes are cut out of a glasses layer so Q can blink
  // behind it, which leaves a clear hole in a tinted lens. If the lens just
  // outside an eye is mostly kept paint, it is tinted: wash the eye with its
  // average colour, translucent, so the real eye shows through tinted glass.
  if (glasses) {
    for (const e of EYES) {
      let n = 0, kept = 0, r = 0, g = 0, bl = 0;
      const box = (f) => [Math.floor((e.cx - e.rx * f) * K), Math.ceil((e.cx + e.rx * f) * K), Math.floor((e.cy - e.ry * f) * K), Math.ceil((e.cy + e.ry * f) * K)];
      const [x0, x1, y0, y1] = box(1.4);
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const q = ((x / K - e.cx) / e.rx) ** 2 + ((y / K - e.cy) / e.ry) ** 2;
          if (q < 1.05 || q > 1.4 ** 2) continue;
          const i = y * W + x;
          n++;
          if (!m[i] || isInk(i * 4, src)) continue; // rims are not the tint
          kept++;
          r += src[i * 4];
          g += src[i * 4 + 1];
          bl += src[i * 4 + 2];
        }
      if (kept < n * 0.45) continue; // clear lens
      r /= kept;
      g /= kept;
      bl /= kept;
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const q = ((x / K - e.cx) / e.rx) ** 2 + ((y / K - e.cy) / e.ry) ** 2;
          const p = (y * W + x) * 4;
          if (q >= 1.08 || out[p + 3]) continue;
          out[p] = r;
          out[p + 1] = g;
          out[p + 2] = bl;
          out[p + 3] = 110;
          count++;
        }
    }
  }
  await sharp(out, { raw: { width: W, height: H, channels: 4 } }).blur(0.4).png().toFile(outFile);
  return { cover: count / m.length, align: t, alone: placed };
}

module.exports = { extract, align, REGION, FACE, EYES, W, H, K };

if (require.main === module) {
  (async () => {
    const baseFile = path.join(DIR, 'base-neutral.png');
    if (!fs.existsSync(baseFile)) throw new Error('assets/_originals/closet/base-neutral.png is missing');
    const only = process.argv[2];
    // An item is a dressed-<id>.png, an alone-<id>.png, or both.
    const ids = [...new Set(fs.readdirSync(DIR).map((f) => f.match(/^(?:dressed|alone)-(.+)\.png$/)?.[1]).filter(Boolean))]
      .filter((id) => !only || id === only)
      .sort();
    if (!ids.length) console.log('No dressed-*.png or alone-*.png files found in assets/_originals/closet/.');
    for (const id of ids) {
      const f = `dressed-${id}.png`;
      const slot = id.split('-')[0];
      if (!REGION[slot]) {
        console.log(`  ! ${f}: unknown slot "${slot}" — name it dressed-<slot>-<key>.png`);
        continue;
      }
      const { cover, align: t, alone } = await extract(baseFile, path.join(DIR, f), path.join(DIR, `${id}.png`), slot, path.join(DIR, `alone-${id}.png`));
      const moved = !fs.existsSync(path.join(DIR, f)) ? 'no dressed picture: used as drawn' : `aligned: shift ${(t.dx / K).toFixed(1)},${(t.dy / K).toFixed(1)}px  scale ${t.s.toFixed(3)}`;
      const flag =
        t.mismatch > 0.06 ? '  ! Q does not line up with the base — the generator redrew him; regenerate'
        : cover < 0.002 ? '  ! almost nothing found: did the edit add the item, in the right place?'
        : '';
      console.log(`  ${id}.png  ${!fs.existsSync(path.join(DIR, f)) ? `alone-${id}.png as drawn` : alone ? `from alone-${id}.png (eraser drift ${(alone.dx / K).toFixed(1)},${(alone.dy / K).toFixed(1)}px ×${alone.s.toFixed(3)})` : 'cut from the dressed picture'}  ${(cover * 100).toFixed(1)}% of canvas  (${moved})${flag}`);
    }
  })();
}
