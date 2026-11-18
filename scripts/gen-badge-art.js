// Badge art: assets/_originals/badges/<name>.png → assets/badges/<name>.webp
//
// The originals are ~1.3MB, 1254×1254 PNGs, and nothing may `require` them: Metro
// would bundle every one (same rule as the curio art, see CLAUDE.md). A badge
// renders at no more than ~150pt, so 360px covers 3x screens with room to spare.
//
// Frames and subjects are encoded the same way. Subjects keep their transparent
// margin as painted: the prompt already keeps everything inside a circle with a
// 10% margin, which is exactly the hole in the frame. Cropping to content would
// make a tall candle and a wide book fill the hole differently.
//
// Run after dropping new PNGs in assets/_originals/badges/:  node scripts/gen-badge-art.js
// Then add the new name to SUBJECT_ART in components/badges/badgeArt.ts.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const SRC = path.join(__dirname, '..', 'assets', '_originals', 'badges');
const OUT = path.join(__dirname, '..', 'assets', 'badges');
const SIZE = 360;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const files = fs.readdirSync(SRC).filter((f) => f.endsWith('.png'));
  for (const f of files) {
    const name = f.replace(/\.png$/, '');
    const meta = await sharp(path.join(SRC, f)).metadata();
    if (meta.channels !== 4) console.warn(`  ! ${f} has no alpha channel — it will draw a box behind the badge`);
    const info = await sharp(path.join(SRC, f))
      .resize(SIZE, SIZE, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: 84, alphaQuality: 90, effort: 6 })
      .toFile(path.join(OUT, `${name}.webp`));
    console.log(`  ${name}.webp  ${(info.size / 1024).toFixed(1)}KB`);
  }
  console.log(`${files.length} badge images → assets/badges/`);
})();
