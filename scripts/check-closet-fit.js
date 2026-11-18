// Renders every closet item on Q, laid out EXACTLY as components/closet/DressedQ
// lays it out (same fit.json, same box maths), so fits can be tuned by looking
// rather than by guessing on a phone.
//
//   node scripts/check-closet-fit.js [out.png] [filter]
//
// Output: a contact sheet, one Q per item (plus one fully-dressed Q per row of
// the slot order), each labelled. Re-run after editing components/closet/fit.json.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ROOT = path.join(__dirname, '..');
const FIT = JSON.parse(fs.readFileSync(path.join(ROOT, 'components/closet/fit.json'), 'utf8'));
const ART = path.join(ROOT, 'assets/closet');
// Layer boxes, read from the generated file the app imports (one source of truth).
const GEN = fs.readFileSync(path.join(ROOT, 'components/closet/art.generated.ts'), 'utf8');
const BOX = Object.fromEntries([...GEN.matchAll(/"([a-z]+-[a-z]+)": \{[^}]*box: \[([\d., ]+)\]/g)].map((m) => [m[1], m[2].split(',').map(Number)]));
const out = process.argv[2] || path.join(ROOT, 'closet-fit.png');
const filter = process.argv[3] ? new RegExp(process.argv[3]) : null;

/** Mirror of layerBox() in components/closet/DressedQ.tsx — keep in step. */
function layerBox(slotKey, item, aspect, box) {
  const s = FIT.slots[slotKey];
  const b = box;
  if (b) return { left: b[0], top: b[1], w: b[2], h: b[3], rotate: 0, z: s.z };
  const f = FIT.items[item] || {};
  const sc = f.scale ?? 1;
  const bw = s.w * sc, bh = s.h * sc;
  let w, h;
  if (aspect > bw / bh) { w = bw; h = bw / aspect; } else { h = bh; w = bh * aspect; }
  const cx = s.x + (f.dx ?? 0), ay = s.y + (f.dy ?? 0);
  const top = s.align === 'bottom' ? ay - h : s.align === 'top' ? ay : ay - h / 2;
  return { left: cx - w / 2, top, w, h, rotate: f.rotate ?? 0, z: s.z };
}

async function dress(items, scale = 1) {
  const W = Math.round(440 * scale), H = Math.round(660 * scale);
  const layers = [];
  for (const id of items) {
    const slot = id.split('-')[0];
    const file = path.join(ART, `${id}.webp`);
    const m = await sharp(file).metadata();
    const b = layerBox(slot, id, m.width / m.height, BOX[id]);
    layers.push({ id, b, file });
  }
  layers.sort((a, b) => a.b.z - b.b.z);
  const comps = [{ input: await sharp(path.join(ART, 'base-neutral.webp')).resize(W, H).toBuffer(), left: 0, top: 0 }];
  for (const l of layers) {
    const w = Math.max(1, Math.round(l.b.w * scale)), h = Math.max(1, Math.round(l.b.h * scale));
    let img = sharp(l.file).resize(w, h);
    if (l.b.rotate) img = img.rotate(l.b.rotate, { background: { r: 0, g: 0, b: 0, alpha: 0 } });
    const buf = await img.png().toBuffer();
    const meta = await sharp(buf).metadata();
    // rotation grows the canvas around the centre
    const left = Math.round(l.b.left * scale - (meta.width - w) / 2);
    const top = Math.round(l.b.top * scale - (meta.height - h) / 2);
    // sharp refuses overlays that leave the canvas: clip them.
    const cl = Math.max(0, -left), ct = Math.max(0, -top);
    const cw = Math.min(meta.width - cl, W - Math.max(0, left)), ch = Math.min(meta.height - ct, H - Math.max(0, top));
    if (cw <= 0 || ch <= 0) continue;
    const piece = await sharp(buf).extract({ left: cl, top: ct, width: cw, height: ch }).toBuffer();
    comps.push({ input: piece, left: Math.max(0, left), top: Math.max(0, top) });
  }
  return sharp({ create: { width: W, height: H, channels: 4, background: { r: 246, g: 238, b: 223, alpha: 1 } } })
    .composite(comps).png().toBuffer();
}

(async () => {
  let ids = Object.keys(FIT.items);
  if (filter) ids = ids.filter((i) => filter.test(i));
  const S = 0.5, TW = 220, TH = 330 + 18, COLS = 6;
  const cells = ids.map((id) => ({ label: id, items: [id] }));
  // Two full outfits, to see the layers together.
  if (!filter) {
    cells.push({ label: 'outfit A', items: ['body-vest', 'neck-scarf', 'glasses-round', 'hat-beret'] });
    cells.push({ label: 'outfit B', items: ['body-overalls', 'neck-bowtie', 'glasses-stars', 'hat-midnight'] });
    cells.push({ label: 'outfit C', items: ['body-apron', 'neck-pendant', 'glasses-monocle', 'hat-teacup'] });
  }
  const rows = Math.ceil(cells.length / COLS);
  const comps = [];
  for (let i = 0; i < cells.length; i++) {
    const x = (i % COLS) * TW, y = Math.floor(i / COLS) * TH;
    comps.push({ input: await dress(cells[i].items, S), left: x, top: y });
    comps.push({
      input: Buffer.from(`<svg width="${TW}" height="18" xmlns="http://www.w3.org/2000/svg"><rect width="${TW}" height="18" fill="#241E19"/><text x="4" y="13" font-size="12" font-family="sans-serif" fill="#fff">${cells[i].label}</text></svg>`),
      left: x, top: y + 330,
    });
  }
  await sharp({ create: { width: COLS * TW, height: rows * TH, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } })
    .composite(comps).png().toFile(out);
  console.log(`${cells.length} renders → ${out}`);
})();
