// Closet art: assets/_originals/closet/*.png → assets/closet/*.webp
//              + components/closet/art.generated.ts (requires + aspect ratios)
//
// Never `require` the originals (same rule as curios and badges: Metro would
// bundle every multi-MB PNG). Two shapes come out:
//
//   base-*.png  → 440×660, Q's canvas, so the slot ANCHORS in
//                 components/closet/items.ts are measured in the same space as
//                 every other Q pose. The five base images are edits of one
//                 image and must stay pixel-aligned, so they are resized, never
//                 trimmed: trimming would shift each face by a different amount.
//
//   <slot>-*.png at exactly 880×1320 → a LAYER from extract-closet-layer.js:
//                 trimmed, and its position on Q's canvas kept as `box`.
//
//   other <slot>-*.png → TRIMMED to the painted edges (alpha > 16), longest side 360.
//                 Generators hand back squares, 3:2 and 2:1 canvases with
//                 different margins; trimming makes "width" mean the item's own
//                 width, so a slot can size every hat by the same rule. The
//                 aspect ratio goes into the generated file for layout.
//
// Run after dropping new PNGs in assets/_originals/closet/:  node scripts/gen-closet-art.js
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const SRC = path.join(__dirname, '..', 'assets', '_originals', 'closet');
const OUT = path.join(__dirname, '..', 'assets', 'closet');
const GEN = path.join(__dirname, '..', 'components', 'closet', 'art.generated.ts');
const ITEM_MAX = 360;
// The exact canvas extract-closet-layer.js writes — how a layer is recognised.
const EXTRACT_W = 880;
const EXTRACT_H = 1320;

/** The painted edges, by scanning ALPHA: a colour-based trim would eat a cream
 *  item against a cream corner (and sharp's trim() does nothing on one channel). */
async function alphaBox(file) {
  const { data, info } = await sharp(file).extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  let left = info.width, top = info.height, right = -1, bottom = -1;
  for (let y = 0; y < info.height; y++)
    for (let x = 0; x < info.width; x++)
      if (data[y * info.width + x] > 16) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
  if (right < 0) throw new Error(`${file} is fully transparent`);
  return { left, top, right, bottom };
}

(async () => {
  if (!fs.existsSync(SRC)) {
    console.log(`Nothing to do: ${SRC} does not exist yet.`);
    return;
  }
  fs.mkdirSync(OUT, { recursive: true });
  // dressed-*.png and alone-*.png are INPUTS to extract-closet-layer.js, not art.
  const files = fs.readdirSync(SRC).filter((f) => f.endsWith('.png') && !f.startsWith('dressed-') && !f.startsWith('alone-')).sort();
  const bases = [];
  const items = [];
  for (const f of files) {
    const name = f.replace(/\.png$/, '');
    const src = path.join(SRC, f);
    const meta = await sharp(src).metadata();
    if (meta.channels !== 4) console.warn(`  ! ${f} has no alpha channel — it will draw a box over Q`);
    let img = sharp(src);
    let w, h;
    if (name.startsWith('base-')) {
      if (Math.abs(meta.width / meta.height - 2 / 3) > 0.01) {
        console.warn(`  ! ${f} is ${meta.width}×${meta.height}, not 2:3 — the anchors will drift`);
      }
      img = img.resize(440, 660, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } });
      w = 440;
      h = 660;
      bases.push(name.slice(5));
    } else if (meta.width === EXTRACT_W && meta.height === EXTRACT_H) {
      // A LAYER from extract-closet-layer.js: the item alone, shaped to Q, on his
      // canvas at 2x. Trimmed to its edges (so a card shows it big) and placed back
      // by its BOX — where it sat on Q's 440×660 canvas. Even px at 2x so the box
      // is whole base px and the layer lands on the pixel it was cut from.
      const a = await alphaBox(src);
      const left = a.left & ~1;
      const top = a.top & ~1;
      const tw = Math.min(EXTRACT_W - left, (a.right - left + 2) & ~1);
      const th = Math.min(EXTRACT_H - top, (a.bottom - top + 2) & ~1);
      // Kept at 2x: a layer is small, and a card shows it bigger than Q wears it.
      w = tw;
      h = th;
      img = sharp(src).extract({ left, top, width: tw, height: th });
      items.push({ name, aspect: +(w / h).toFixed(4), box: [left / 2, top / 2, tw / 2, th / 2] });
    } else {
      const { left, top, right, bottom } = await alphaBox(src);
      const tw = right - left + 1;
      const th = bottom - top + 1;
      const s = ITEM_MAX / Math.max(tw, th);
      w = Math.round(tw * s);
      h = Math.round(th * s);
      img = sharp(src).extract({ left, top, width: tw, height: th }).resize(w, h);
      items.push({ name, aspect: +(w / h).toFixed(4) });
    }
    const info = await img.webp({ quality: 86, alphaQuality: 92, effort: 6 }).toFile(path.join(OUT, `${name}.webp`));
    console.log(`  ${name}.webp  ${w}×${h}  ${(info.size / 1024).toFixed(1)}KB`);
  }

  const lines = [
    '// GENERATED by scripts/gen-closet-art.js — do not edit by hand. Re-run the script',
    '// after adding art to assets/_originals/closet/.',
    '',
    `export const BASE_FACES = {`,
    ...bases.map((b) => `  ${JSON.stringify(b)}: require('@/assets/closet/base-${b}.webp'),`),
    `} as const;`,
    '',
    '/** Item art, trimmed to its painted edges. `box`: a layer cut from Q wearing it',
    '  *  (extract-closet-layer.js), and where it sits on his 440×660 canvas: [x, y, w, h].',
    '  *  Without one, an item is placed by fit.json. `aspect` is width / height. */',
    `export const ITEM_ART: Record<string, { src: number; aspect: number; box?: readonly [number, number, number, number] }> = {`,
    ...items.map((i) => `  ${JSON.stringify(i.name)}: { src: require('@/assets/closet/${i.name}.webp'), aspect: ${i.aspect}${i.box ? `, box: [${i.box.join(', ')}]` : ''} },`),
    `};`,
    '',
  ];
  fs.writeFileSync(GEN, lines.join('\n'));
  console.log(`${files.length} closet images → assets/closet/  (${bases.length} faces, ${items.length} items) + art.generated.ts`);
})();
