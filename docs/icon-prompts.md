# Quire icon pack prompts

Quire already has about 40 hand-painted icons (`assets/ui-icons/`, wired through `components/shared/AppIcon.tsx`). This pack paints the rest, so they match. There are two kinds, because they do two different jobs:

- **Part A, stickers:** painted objects in one fixed colour, like the existing set. Use these for anything that reads as a thing: rows, feature tiles, empty states, menus.
- **Part B, controls:** ink-only glyphs (chevrons, close, play, share…). These sit on coral buttons, grey out when disabled and flip in dark mode, so they must be **recolourable**. A painted image cannot be. They are drawn black on white and converted to vector (SVG) afterwards, so the app can colour them.

## How to generate

1. Generate **one icon per image**. A sheet of many icons drifts in style and is hard to cut apart.
2. **Attach two existing originals as style references every time:** `assets/_originals/ui-icons/time-accent.png` and `assets/_originals/ui-icons/bookmarks-muted.png`. This matters more than any wording.
3. Paste the **whole style block plus one subject line** every time, even in the same chat. Short follow-ups make the style drift.
4. Save each result as `assets/_originals/ui-icons/<file name>` (Part A) or `assets/_originals/ui-glyphs/<file name>` (Part B), using the exact file name given. The name is the Ionicons name it replaces plus its colour, which is what the app looks it up by.
5. Reject an image and regenerate if it has text, a background, a drop shadow, a second object, or an outline that is not the dark warm ink.

---

## Part A: stickers (painted, fixed colour)

### Style block, paste first every time

```text
App icon in the exact style of the attached reference icons: a flat "sticker" illustration of ONE simple object. Thick, even, soft-black ink outline (#1E1D1C, about 6% of the canvas width, rounded joins), one flat main fill colour (given below), at most one darker shade of that same colour for a side or inner detail, and one small soft highlight stroke near the top-left. Inner details drawn in the same dark ink. Chunky, friendly, slightly rounded proportions, like a warm reading-journal sticker. Seen straight on or at a gentle three-quarter angle. No text, letters or numbers, no background, no drop shadow, no glow, no gradient, no paper texture, no extra objects, nothing floating around it. The object is centred and fills about 85% of the canvas, with even margins, so it stays readable at 24 pixels. Transparent PNG with a true alpha background, 1024×1024.

Colours, use only the one named for this icon:
coral = #F0764F · muted = warm taupe #9C8B7C · gold = marigold #F3C24C · ember = amber #F2913F · lilac = #9A7BD6 · danger = deep crimson #B4271B · ink = dark warm brown #544440
```

### Subjects, paste one after the style block

Each line: **file name**: subject, main colour.

**Profile and account**
- `camera-accent.png`: a chunky instant camera with a round lens, front view. Main colour coral.
- `person-circle-accent.png`: a simple head-and-shoulders silhouette inside a round badge. Main colour coral.
- `create-accent.png`: a pencil writing on a small square card, the pencil tilted across the card's corner. Main colour coral. (Edit, and a note on a highlight.)
- `pencil-accent.png`: a single chunky pencil, tilted 45°, with a pink eraser and a sharpened tip. Main colour coral.
- `lock-closed-muted.png`: a closed padlock with a round shackle and a keyhole. Main colour muted.
- `shirt-accent.png`: a simple cosy sweater laid flat, front view. Main colour coral.

**Reading and the reader**
- `glasses-accent.png`: round reading glasses, front view, the lenses as pale cream discs. Main colour coral.
- `document-text-accent.png`: a single page with a folded top-right corner and four ink text lines. Main colour coral. (Used for PDF and file imports.)
- `timer-accent.png`: a stopwatch with a top button and one hand. Main colour coral.
- `image-accent.png`: a small framed picture showing two rounded hills and a round sun. Main colour coral.

**Finding books**
- `storefront-accent.png`: a little bookshop front with a striped awning and one window. Main colour coral.
- `cart-accent.png`: a small shopping basket with a handle, one closed book sticking out. Main colour coral.
- `dice-accent.png`: one rounded die at a three-quarter angle, cream pips. Main colour coral.
- `school-accent.png`: a graduation cap, three-quarter view, with a tassel. Main colour coral.
- `heart-accent.png`: a plump rounded heart. Main colour coral. (Favourite, on.)
- `heart-muted.png`: the same plump heart. Main colour muted. (Favourite, off.)

**Stats and progress**
- `trending-up-gold.png`: a small rising line chart on a square card, the line ending in an arrowhead pointing up-right. Main colour marigold.
- `stats-chart-gold.png`: three rounded bars of rising height standing on a baseline. Main colour marigold.
- `keypad-muted.png`: a small rounded keypad with nine round keys in a 3×3 grid. Main colour muted.

**Help and messages**
- `help-circle-accent.png`: a round speech bubble containing a single chunky question-mark shape drawn as a curved hook and a dot (a shape, not a typed letter). Main colour coral.
- `information-circle-muted.png`: a round badge with a dot above a short rounded bar, an "info" mark drawn as shapes. Main colour muted.
- `alert-circle-danger.png`: a round badge with a short rounded bar above a dot, an exclamation mark drawn as shapes. Main colour danger.
- `chatbox-ellipses-accent.png`: a square speech bubble with a tail at the bottom-left and three dots inside. Main colour coral. (Feedback, and making a quote card.)
- `bug-accent.png`: a friendly round ladybird-style beetle seen from above, with cream spots and six short legs. Main colour coral.

---

## Part B: controls (ink only, made recolourable)

These are converted to vector by a script, so they must be **pure black on pure white**: no colour, no texture, no highlight. Generate on a white background, not transparent; the tracer needs the contrast.

### Style block, paste first every time

```text
A single user-interface icon glyph, solid pure black (#000000) on a pure white (#FFFFFF) background. Drawn as one thick, even stroke (about 9% of the canvas width) with fully rounded caps and rounded joins, like a confident brush-pen line on a 24-pixel icon grid, with only the faintest hand-inked character (no wobble, no texture, no line-weight variation you would notice). Simple, bold and friendly, matching a warm hand-drawn sticker set. Centred, filling about 70% of the canvas, with even white margins. No other marks, no shading, no grey, no anti-aliasing halo, no text, no frame, no circle behind it unless the subject says so. 1024×1024 PNG.
```

### Subjects, paste one after the style block

Save as `assets/_originals/ui-glyphs/<name>.png`.

- `chevron-forward.png`: a chevron pointing right (two strokes meeting at a rounded point).
- `chevron-back.png`: a chevron pointing left.
- `chevron-down.png`: a chevron pointing down.
- `add.png`: a plus sign, two equal strokes.
- `remove.png`: a single horizontal stroke (minus).
- `close.png`: an X, two equal diagonal strokes.
- `checkmark.png`: a tick, the short stroke at the left and the long stroke rising to the right.
- `checkmark-circle.png`: the same tick inside a stroked circle.
- `close-circle.png`: the same X inside a stroked circle.
- `remove-circle.png`: a minus inside a stroked circle.
- `search.png`: a magnifying glass, a stroked circle with a short handle going down-right.
- `play.png`: a solid rounded triangle pointing right (filled black, rounded corners).
- `pause.png`: two solid rounded vertical bars.
- `stop.png`: one solid rounded square.
- `record.png`: one solid circle.
- `share-social.png`: three small solid circles joined by two strokes into a sideways V.
- `share.png`: a stroked open-top box with an arrow rising out of it.
- `open.png`: a stroked square with an arrow leaving its top-right corner (external link).
- `copy.png`: two overlapping stroked rounded rectangles, the front one offset down-right.
- `refresh.png`: a circular arrow, about three-quarters of a circle, with an arrowhead.
- `arrow-undo.png`: a curved arrow turning back to the left.
- `arrow-forward.png`: a straight arrow pointing right.
- `ellipsis-horizontal.png`: three solid round dots in a row.
- `options.png`: three horizontal strokes, each with a small solid circle at a different position (sliders).
- `menu.png`: three horizontal strokes of equal length.
- `list.png`: three horizontal strokes, each with a small solid dot at its left.

**Leave on the system icon:** `logo-google`. Google's sign-in mark must be the official one.

---

## After generating

Tell Claude the files are in place. The steps from there:
- Part A: 192 px webp copies in `assets/ui-icons/`, one line each in `SOLID` in `AppIcon.tsx`.
- Part B: traced to SVG and served through the same `AppIcon`, recoloured by `color` like the font glyphs they replace.
- The 74 files that still import Ionicons directly get moved onto `AppIcon` as their glyphs arrive.
