# Quire art prompts: curio set four, “Many worlds”

**One bookmark, thirteen universes.** Every curio in this set is the SAME bookmark (an arched top, a punched hole with a tassel, a firefly emblem, a swallowtail notch) drawn as it exists in a different world, each world with its own art style. Collecting the set is collecting every version of one object.

Every prompt below is **complete**. Copy one block, paste it into the image generator, and save the result under the file name in its heading. Paste the whole prompt every time, even in the same chat; otherwise the style drifts.

## How to generate

1. **Make `mark-origin.png` first.** It fixes the bookmark's design. Attach `assets/lit-notebook.png` and `assets/epic-lyre.png` as style references for it.
2. **Attach the finished `mark-origin.png` to every other prompt** as the design reference. The prompts say "identical in every universe; only the art style changes", and the reference image is what actually makes that true.
3. **Save each as `assets/<key>.png`** (curio sources live in `assets/`, not `_originals/`), then run `node scripts/gen-curio-art.js`. The file name IS the key the server rolls.
4. **Reject and regenerate** when an image has a background, text, letters or numbers, a cropped tassel, or the bookmark no longer has its arch, hole, firefly and notch.
5. **Do not add film, comic or franchise names to these prompts.** Each world is described by its technique instead (halftone print, woodblock, pixel art…), which is what the generator needs anyway, and a franchise name tends to get a prompt refused or pull in characters.

## The set

- **Name:** “Many worlds” · short label `MANY WORLDS` · subtitle *“The same bookmark, kept in every world that reads.”*
- **Keys** carry the `mark-` prefix, which is how the app knows the set (`setOf`).
- **Rarity:** all thirteen roll alike, like the other sets. `mark-illuminated` is written as the rare-looking one (the gilded acorn's role), not a rarer roll.
- **Blurbs** follow the house rule: short and wry, never naming a book, a story or a franchise.
- **Colour temperature:** amber, cool blue and violet are taken, so the backdrop is **green**.

## Shelf check before saving

- The arch, the hole with its tassel, the firefly emblem, the three rules and the swallowtail notch are all there.
- The tassel flares out to the right, so the silhouette is at least half as wide as it is tall.
- Lowest point at the bottom of the picture; nothing cropped.
- Transparent background. Watch the noir, blueprint and pixel ones, which like to fill the frame.

---

#### `bg-multiverse.png` · the set’s backdrop
_Save to `assets/`. Attach `assets/bg-scriptorium.png` as the composition reference: detail at the edges, an empty middle for the shelf and title._

```text
Full-screen portrait background painting for a collectible shelf in a cosy reading app. A quiet reading room at night whose edges are splintering into other worlds: around the borders, the room breaks into overlapping slanted panels, each showing the same corner of the room in a different art style (one in black-and-white ink with rain, one in halftone comic dots, one in pixel art, one in ukiyo-e woodblock waves, one in loose watercolour), with thin offset colour fringes where the panels meet. The colour story is GREEN: deep bottle-green and teal dominate every panel, with small warm lamp-light accents so it stays inviting. The CENTRE (roughly the middle 60% of the width and from 15% to 75% of the height) is calm, plain, softly lit green wall with no objects and no panel edges, because a shelf and a title will sit there. No people, no characters, no faces, no costumes, no text, no letters, no bookmarks. Portrait 2:3, 1024×1536.
```

#### `mark-origin.png` · Home World
_Blurb: “The one the others keep echoing.”_ · Generate this one FIRST. Attach `assets/lit-notebook.png` and `assets/epic-lyre.png` as style references. Every other bookmark in this set attaches the finished `mark-origin.png` as its design reference.

```text
Collectible curio illustration for a cosy reading app: a single bookmark, drawn as it exists in another universe.

THE BOOKMARK (identical in every universe; only the art style changes): a tall, flat bookmark about four times as tall as it is wide, with a rounded arch at the top and a swallowtail notch cut into the bottom. Near the top, one round punched hole with a cord looped through it, ending in a fat tassel that swings out to the right. Below the hole, a small emblem: a firefly seen from above (an oval body, two small wings, a round glowing tail). Under the emblem, three short horizontal rules like lines on a page (rules, NOT text). A thin border runs around the edge. The bookmark leans about 10 degrees to the left and its lowest point touches the bottom of the picture. The tassel flares out so the whole silhouette is at least half as wide as it is tall (it will be shown about 70 pixels tall on a shelf and must still read).

THIS UNIVERSE'S ART STYLE: the HOME universe, painted in the exact style of the attached curio references: a detailed hand-painted storybook object with rich, tactile texture, a thin warm dark-brown outline (#3A2A20), soft warm light from the top-left. Material: deep forest-green book cloth with a fine woven texture, a gold-foil border and a gold-foil firefly whose tail glows soft yellow, a cream silk cord and a gold-and-cream tassel. Warm, antique, treasured.

Output rules: ONE object, whole and uncropped, centred. Only the bookmark is drawn: even where this style would normally fill the page (a comic panel, a poster, a blueprint sheet, a game screen), everything around the bookmark is empty and transparent. No background, no scene, no ground shadow, no hands, no text, no letters, no numbers, no logos, no signature, and no characters, faces or costumes from any film, comic or game. Transparent PNG with a true alpha background (no white, black or paper fill behind the object), 1024×1024.
```

#### `mark-noir.png` · Rain City
_Blurb: “It has seen things between chapters.”_ · Attach the finished `mark-origin.png` as the design reference.

```text
Collectible curio illustration for a cosy reading app: a single bookmark, drawn as it exists in another universe.

THE BOOKMARK (identical in every universe; only the art style changes): a tall, flat bookmark about four times as tall as it is wide, with a rounded arch at the top and a swallowtail notch cut into the bottom. Near the top, one round punched hole with a cord looped through it, ending in a fat tassel that swings out to the right. Below the hole, a small emblem: a firefly seen from above (an oval body, two small wings, a round glowing tail). Under the emblem, three short horizontal rules like lines on a page (rules, NOT text). A thin border runs around the edge. The bookmark leans about 10 degrees to the left and its lowest point touches the bottom of the picture. The tassel flares out so the whole silhouette is at least half as wide as it is tall (it will be shown about 70 pixels tall on a shelf and must still read).

THIS UNIVERSE'S ART STYLE: a 1930s hard-boiled detective comic drawn only in black ink and grey ink-wash on rough newsprint tone: heavy chiaroscuro, the bookmark half in deep shadow as if lit by a street lamp through blinds (bars of light falling across it), diagonal rain streaks crossing only the bookmark's surface, scratchy crosshatching, a little film grain. Strictly monochrome: black, white and greys. The firefly's tail is the only bright spot, pure white.

Output rules: ONE object, whole and uncropped, centred. Only the bookmark is drawn: even where this style would normally fill the page (a comic panel, a poster, a blueprint sheet, a game screen), everything around the bookmark is empty and transparent. No background, no scene, no ground shadow, no hands, no text, no letters, no numbers, no logos, no signature, and no characters, faces or costumes from any film, comic or game. Transparent PNG with a true alpha background (no white, black or paper fill behind the object), 1024×1024.
```

#### `mark-halftone.png` · Newsprint
_Blurb: “Printed four colours slightly out of register.”_ · Attach the finished `mark-origin.png` as the design reference.

```text
Collectible curio illustration for a cosy reading app: a single bookmark, drawn as it exists in another universe.

THE BOOKMARK (identical in every universe; only the art style changes): a tall, flat bookmark about four times as tall as it is wide, with a rounded arch at the top and a swallowtail notch cut into the bottom. Near the top, one round punched hole with a cord looped through it, ending in a fat tassel that swings out to the right. Below the hole, a small emblem: a firefly seen from above (an oval body, two small wings, a round glowing tail). Under the emblem, three short horizontal rules like lines on a page (rules, NOT text). A thin border runs around the edge. The bookmark leans about 10 degrees to the left and its lowest point touches the bottom of the picture. The tassel flares out so the whole silhouette is at least half as wide as it is tall (it will be shown about 70 pixels tall on a shelf and must still read).

THIS UNIVERSE'S ART STYLE: a 1960s pulp comic-book printed on cheap paper: thick confident black brush outlines, flat primary colours (red, yellow, cyan, with magenta shadow) filled with visible Ben-Day halftone dots that get bigger in the shadows, and the colour plates printed slightly out of register so a thin cyan and magenta fringe sits offset from the black line. A few speed lines and a small starburst spark shape around the firefly's tail (shapes only, no lettering).

Output rules: ONE object, whole and uncropped, centred. Only the bookmark is drawn: even where this style would normally fill the page (a comic panel, a poster, a blueprint sheet, a game screen), everything around the bookmark is empty and transparent. No background, no scene, no ground shadow, no hands, no text, no letters, no numbers, no logos, no signature, and no characters, faces or costumes from any film, comic or game. Transparent PNG with a true alpha background (no white, black or paper fill behind the object), 1024×1024.
```

#### `mark-punk.png` · Photocopy Riot
_Blurb: “Held together with a safety pin, on purpose.”_ · Attach the finished `mark-origin.png` as the design reference.

```text
Collectible curio illustration for a cosy reading app: a single bookmark, drawn as it exists in another universe.

THE BOOKMARK (identical in every universe; only the art style changes): a tall, flat bookmark about four times as tall as it is wide, with a rounded arch at the top and a swallowtail notch cut into the bottom. Near the top, one round punched hole with a cord looped through it, ending in a fat tassel that swings out to the right. Below the hole, a small emblem: a firefly seen from above (an oval body, two small wings, a round glowing tail). Under the emblem, three short horizontal rules like lines on a page (rules, NOT text). A thin border runs around the edge. The bookmark leans about 10 degrees to the left and its lowest point touches the bottom of the picture. The tassel flares out so the whole silhouette is at least half as wide as it is tall (it will be shown about 70 pixels tall on a shelf and must still read).

THIS UNIVERSE'S ART STYLE: a 1977 punk photocopied zine collage: the bookmark assembled from torn magazine paper and ripped photocopies with harsh xerox grain and toner speckle, edges ripped by hand, a strip of clear tape across the corner, a big steel safety pin through the top instead of a cord, the tassel made of shredded paper strips. Colours: black and white photocopy with hot fluorescent pink and acid yellow spray-paint stencil shapes. Raw, loud and handmade.

Output rules: ONE object, whole and uncropped, centred. Only the bookmark is drawn: even where this style would normally fill the page (a comic panel, a poster, a blueprint sheet, a game screen), everything around the bookmark is empty and transparent. No background, no scene, no ground shadow, no hands, no text, no letters, no numbers, no logos, no signature, and no characters, faces or costumes from any film, comic or game. Transparent PNG with a true alpha background (no white, black or paper fill behind the object), 1024×1024.
```

#### `mark-anime.png` · Cel Shine
_Blurb: “Sparkles when it is about to be important.”_ · Attach the finished `mark-origin.png` as the design reference.

```text
Collectible curio illustration for a cosy reading app: a single bookmark, drawn as it exists in another universe.

THE BOOKMARK (identical in every universe; only the art style changes): a tall, flat bookmark about four times as tall as it is wide, with a rounded arch at the top and a swallowtail notch cut into the bottom. Near the top, one round punched hole with a cord looped through it, ending in a fat tassel that swings out to the right. Below the hole, a small emblem: a firefly seen from above (an oval body, two small wings, a round glowing tail). Under the emblem, three short horizontal rules like lines on a page (rules, NOT text). A thin border runs around the edge. The bookmark leans about 10 degrees to the left and its lowest point touches the bottom of the picture. The tassel flares out so the whole silhouette is at least half as wide as it is tall (it will be shown about 70 pixels tall on a shelf and must still read).

THIS UNIVERSE'S ART STYLE: a glossy 1990s hand-painted cel animation look: crisp clean black line art, hard two-tone cel shading with one sharp-edged shadow shape, a bright white specular streak along the edge, saturated candy colours (cherry red, sky blue, white), a few four-point sparkle stars floating close around the tassel, a faint painted-cel gloss. Bold and heroic, like a key item revealed in an opening sequence.

Output rules: ONE object, whole and uncropped, centred. Only the bookmark is drawn: even where this style would normally fill the page (a comic panel, a poster, a blueprint sheet, a game screen), everything around the bookmark is empty and transparent. No background, no scene, no ground shadow, no hands, no text, no letters, no numbers, no logos, no signature, and no characters, faces or costumes from any film, comic or game. Transparent PNG with a true alpha background (no white, black or paper fill behind the object), 1024×1024.
```

#### `mark-rubberhose.png` · Inkwell
_Blurb: “Bounces when nobody is looking.”_ · Attach the finished `mark-origin.png` as the design reference.

```text
Collectible curio illustration for a cosy reading app: a single bookmark, drawn as it exists in another universe.

THE BOOKMARK (identical in every universe; only the art style changes): a tall, flat bookmark about four times as tall as it is wide, with a rounded arch at the top and a swallowtail notch cut into the bottom. Near the top, one round punched hole with a cord looped through it, ending in a fat tassel that swings out to the right. Below the hole, a small emblem: a firefly seen from above (an oval body, two small wings, a round glowing tail). Under the emblem, three short horizontal rules like lines on a page (rules, NOT text). A thin border runs around the edge. The bookmark leans about 10 degrees to the left and its lowest point touches the bottom of the picture. The tassel flares out so the whole silhouette is at least half as wide as it is tall (it will be shown about 70 pixels tall on a shelf and must still read).

THIS UNIVERSE'S ART STYLE: a 1930s rubber-hose cartoon: drawn in thick round black ink lines on an old sepia-cream film tone, everything bendy and bouncy, the bookmark slightly squashed and stretched as if mid-hop, the tassel springy like a noodle, a few curved motion lines, faint film scratches and dust specks across it. Mostly black, white and sepia, with one tiny touch of faded red. Cheerful, wobbly and alive.

Output rules: ONE object, whole and uncropped, centred. Only the bookmark is drawn: even where this style would normally fill the page (a comic panel, a poster, a blueprint sheet, a game screen), everything around the bookmark is empty and transparent. No background, no scene, no ground shadow, no hands, no text, no letters, no numbers, no logos, no signature, and no characters, faces or costumes from any film, comic or game. Transparent PNG with a true alpha background (no white, black or paper fill behind the object), 1024×1024.
```

#### `mark-woodblock.png` · Floating World
_Blurb: “Carved once, printed by a thousand hands.”_ · Attach the finished `mark-origin.png` as the design reference.

```text
Collectible curio illustration for a cosy reading app: a single bookmark, drawn as it exists in another universe.

THE BOOKMARK (identical in every universe; only the art style changes): a tall, flat bookmark about four times as tall as it is wide, with a rounded arch at the top and a swallowtail notch cut into the bottom. Near the top, one round punched hole with a cord looped through it, ending in a fat tassel that swings out to the right. Below the hole, a small emblem: a firefly seen from above (an oval body, two small wings, a round glowing tail). Under the emblem, three short horizontal rules like lines on a page (rules, NOT text). A thin border runs around the edge. The bookmark leans about 10 degrees to the left and its lowest point touches the bottom of the picture. The tassel flares out so the whole silhouette is at least half as wide as it is tall (it will be shown about 70 pixels tall on a shelf and must still read).

THIS UNIVERSE'S ART STYLE: a Japanese Edo-period ukiyo-e woodblock print: a strong carved black key-block outline, flat areas of colour in Prussian blue, indigo, soft vermilion and pale ochre, a stylised curling wave pattern printed on the bookmark's face, visible wood grain in the colour areas, gentle bokashi colour gradation at the top, the slightly uneven pressure of a hand print on washi paper.

Output rules: ONE object, whole and uncropped, centred. Only the bookmark is drawn: even where this style would normally fill the page (a comic panel, a poster, a blueprint sheet, a game screen), everything around the bookmark is empty and transparent. No background, no scene, no ground shadow, no hands, no text, no letters, no numbers, no logos, no signature, and no characters, faces or costumes from any film, comic or game. Transparent PNG with a true alpha background (no white, black or paper fill behind the object), 1024×1024.
```

#### `mark-nouveau.png` · Belle Époque
_Blurb: “Every line on it is in no hurry.”_ · Attach the finished `mark-origin.png` as the design reference.

```text
Collectible curio illustration for a cosy reading app: a single bookmark, drawn as it exists in another universe.

THE BOOKMARK (identical in every universe; only the art style changes): a tall, flat bookmark about four times as tall as it is wide, with a rounded arch at the top and a swallowtail notch cut into the bottom. Near the top, one round punched hole with a cord looped through it, ending in a fat tassel that swings out to the right. Below the hole, a small emblem: a firefly seen from above (an oval body, two small wings, a round glowing tail). Under the emblem, three short horizontal rules like lines on a page (rules, NOT text). A thin border runs around the edge. The bookmark leans about 10 degrees to the left and its lowest point touches the bottom of the picture. The tassel flares out so the whole silhouette is at least half as wide as it is tall (it will be shown about 70 pixels tall on a shelf and must still read).

THIS UNIVERSE'S ART STYLE: an 1890s Art Nouveau lithograph poster style: flowing whiplash curves, the bookmark's border grown into curling lilies and vines, a decorative halo-like circle of ornament behind the firefly emblem (on the bookmark, not behind it), soft muted colours (sage, dusty rose, cream, antique gold) with thin elegant dark outlines, a softly mottled lithographic texture.

Output rules: ONE object, whole and uncropped, centred. Only the bookmark is drawn: even where this style would normally fill the page (a comic panel, a poster, a blueprint sheet, a game screen), everything around the bookmark is empty and transparent. No background, no scene, no ground shadow, no hands, no text, no letters, no numbers, no logos, no signature, and no characters, faces or costumes from any film, comic or game. Transparent PNG with a true alpha background (no white, black or paper fill behind the object), 1024×1024.
```

#### `mark-pixel.png` · Sixteen-Bit
_Blurb: “Press start to keep reading.”_ · Attach the finished `mark-origin.png` as the design reference.

```text
Collectible curio illustration for a cosy reading app: a single bookmark, drawn as it exists in another universe.

THE BOOKMARK (identical in every universe; only the art style changes): a tall, flat bookmark about four times as tall as it is wide, with a rounded arch at the top and a swallowtail notch cut into the bottom. Near the top, one round punched hole with a cord looped through it, ending in a fat tassel that swings out to the right. Below the hole, a small emblem: a firefly seen from above (an oval body, two small wings, a round glowing tail). Under the emblem, three short horizontal rules like lines on a page (rules, NOT text). A thin border runs around the edge. The bookmark leans about 10 degrees to the left and its lowest point touches the bottom of the picture. The tassel flares out so the whole silhouette is at least half as wide as it is tall (it will be shown about 70 pixels tall on a shelf and must still read).

THIS UNIVERSE'S ART STYLE: a 16-bit video-game item sprite, drawn as clean pixel art on a visible pixel grid (about 64 pixels tall), a limited palette of about 16 colours, a one-pixel dark outline, pixel dithering in the shadows, a two-pixel white highlight, and the firefly's tail glowing with a small blinking pixel glow. It looks like an item you would just have picked up in a treasure chest. No anti-aliasing, crisp square pixels, scaled up so each pixel is a clear block.

Output rules: ONE object, whole and uncropped, centred. Only the bookmark is drawn: even where this style would normally fill the page (a comic panel, a poster, a blueprint sheet, a game screen), everything around the bookmark is empty and transparent. No background, no scene, no ground shadow, no hands, no text, no letters, no numbers, no logos, no signature, and no characters, faces or costumes from any film, comic or game. Transparent PNG with a true alpha background (no white, black or paper fill behind the object), 1024×1024.
```

#### `mark-clay.png` · Plasticine
_Blurb: “Still has a thumbprint on the back.”_ · Attach the finished `mark-origin.png` as the design reference.

```text
Collectible curio illustration for a cosy reading app: a single bookmark, drawn as it exists in another universe.

THE BOOKMARK (identical in every universe; only the art style changes): a tall, flat bookmark about four times as tall as it is wide, with a rounded arch at the top and a swallowtail notch cut into the bottom. Near the top, one round punched hole with a cord looped through it, ending in a fat tassel that swings out to the right. Below the hole, a small emblem: a firefly seen from above (an oval body, two small wings, a round glowing tail). Under the emblem, three short horizontal rules like lines on a page (rules, NOT text). A thin border runs around the edge. The bookmark leans about 10 degrees to the left and its lowest point touches the bottom of the picture. The tassel flares out so the whole silhouette is at least half as wide as it is tall (it will be shown about 70 pixels tall on a shelf and must still read).

THIS UNIVERSE'S ART STYLE: a stop-motion claymation model: the whole bookmark sculpted from soft matte plasticine in warm teal and mustard, rounded puffy edges, visible fingerprints and tool marks, the firefly a little sculpted bead of yellow clay, the tassel made of rolled clay strands, lit like a tiny film set with soft studio light and a gentle highlight. Handmade, chunky and charming.

Output rules: ONE object, whole and uncropped, centred. Only the bookmark is drawn: even where this style would normally fill the page (a comic panel, a poster, a blueprint sheet, a game screen), everything around the bookmark is empty and transparent. No background, no scene, no ground shadow, no hands, no text, no letters, no numbers, no logos, no signature, and no characters, faces or costumes from any film, comic or game. Transparent PNG with a true alpha background (no white, black or paper fill behind the object), 1024×1024.
```

#### `mark-blueprint.png` · Drafting Table
_Blurb: “Built to a tolerance of one page.”_ · Attach the finished `mark-origin.png` as the design reference.

```text
Collectible curio illustration for a cosy reading app: a single bookmark, drawn as it exists in another universe.

THE BOOKMARK (identical in every universe; only the art style changes): a tall, flat bookmark about four times as tall as it is wide, with a rounded arch at the top and a swallowtail notch cut into the bottom. Near the top, one round punched hole with a cord looped through it, ending in a fat tassel that swings out to the right. Below the hole, a small emblem: a firefly seen from above (an oval body, two small wings, a round glowing tail). Under the emblem, three short horizontal rules like lines on a page (rules, NOT text). A thin border runs around the edge. The bookmark leans about 10 degrees to the left and its lowest point touches the bottom of the picture. The tassel flares out so the whole silhouette is at least half as wide as it is tall (it will be shown about 70 pixels tall on a shelf and must still read).

THIS UNIVERSE'S ART STYLE: a technical engineering blueprint: the bookmark drawn as a precise white-line diagram on deep cyanotype blue, as if the blueprint paper itself has been cut into the bookmark's shape (the blue sheet is the bookmark, the area outside it is transparent). Thin white construction lines, dimension arrows and tick marks along its sides, a dashed centre line, a small exploded detail circle around the firefly, faint grid lines, slightly worn folded-paper texture. Dimension labels are blank tick marks only, no numbers or letters.

Output rules: ONE object, whole and uncropped, centred. Only the bookmark is drawn: even where this style would normally fill the page (a comic panel, a poster, a blueprint sheet, a game screen), everything around the bookmark is empty and transparent. No background, no scene, no ground shadow, no hands, no text, no letters, no numbers, no logos, no signature, and no characters, faces or costumes from any film, comic or game. Transparent PNG with a true alpha background (no white, black or paper fill behind the object), 1024×1024.
```

#### `mark-watercolor.png` · Wet Edges
_Blurb: “Painted before the page had time to dry.”_ · Attach the finished `mark-origin.png` as the design reference.

```text
Collectible curio illustration for a cosy reading app: a single bookmark, drawn as it exists in another universe.

THE BOOKMARK (identical in every universe; only the art style changes): a tall, flat bookmark about four times as tall as it is wide, with a rounded arch at the top and a swallowtail notch cut into the bottom. Near the top, one round punched hole with a cord looped through it, ending in a fat tassel that swings out to the right. Below the hole, a small emblem: a firefly seen from above (an oval body, two small wings, a round glowing tail). Under the emblem, three short horizontal rules like lines on a page (rules, NOT text). A thin border runs around the edge. The bookmark leans about 10 degrees to the left and its lowest point touches the bottom of the picture. The tassel flares out so the whole silhouette is at least half as wide as it is tall (it will be shown about 70 pixels tall on a shelf and must still read).

THIS UNIVERSE'S ART STYLE: a loose, dreamy watercolour painting: soft pastel washes in pink, lilac and pale teal blooming and bleeding into one another, hard dried paint edges where the water pooled, a few drips running down from the bottom notch, white paper left blank for the highlights, a confident but sparse ink line only on the outline and the firefly. Light, airy and a little rebellious, as if painted in one go.

Output rules: ONE object, whole and uncropped, centred. Only the bookmark is drawn: even where this style would normally fill the page (a comic panel, a poster, a blueprint sheet, a game screen), everything around the bookmark is empty and transparent. No background, no scene, no ground shadow, no hands, no text, no letters, no numbers, no logos, no signature, and no characters, faces or costumes from any film, comic or game. Transparent PNG with a true alpha background (no white, black or paper fill behind the object), 1024×1024.
```

#### `mark-illuminated.png` · Illuminated
_Blurb: “The rare one. Gold leaf does not fade, it waits.”_ · Attach the finished `mark-origin.png` as the design reference.

```text
Collectible curio illustration for a cosy reading app: a single bookmark, drawn as it exists in another universe.

THE BOOKMARK (identical in every universe; only the art style changes): a tall, flat bookmark about four times as tall as it is wide, with a rounded arch at the top and a swallowtail notch cut into the bottom. Near the top, one round punched hole with a cord looped through it, ending in a fat tassel that swings out to the right. Below the hole, a small emblem: a firefly seen from above (an oval body, two small wings, a round glowing tail). Under the emblem, three short horizontal rules like lines on a page (rules, NOT text). A thin border runs around the edge. The bookmark leans about 10 degrees to the left and its lowest point touches the bottom of the picture. The tassel flares out so the whole silhouette is at least half as wide as it is tall (it will be shown about 70 pixels tall on a shelf and must still read).

THIS UNIVERSE'S ART STYLE: the rare one: a medieval illuminated-manuscript page cut into the bookmark's shape, written on vellum with raised burnished gold leaf that catches the light, deep lapis-lazuli blue and vermilion panels, tiny curling vines and dots in the margins, the firefly emblem picked out in gold with its tail as a glowing pearl, the border a twisted gold rope, the tassel of gold thread and red silk. Precious, glowing, a little worn at the edges.

Output rules: ONE object, whole and uncropped, centred. Only the bookmark is drawn: even where this style would normally fill the page (a comic panel, a poster, a blueprint sheet, a game screen), everything around the bookmark is empty and transparent. No background, no scene, no ground shadow, no hands, no text, no letters, no numbers, no logos, no signature, and no characters, faces or costumes from any film, comic or game. Transparent PNG with a true alpha background (no white, black or paper fill behind the object), 1024×1024.
```
