# Q's Closet: design reference

The bar for the Folio wardrobe screen. The reference is a screenshot of another app's closet (a cat dress-up screen), saved at [closet-reference.webp](closet-reference.webp). We take its **structure and interaction**, not its visual style: Quire stays Paper & Ink.

## Why it works

1. **The character is the screen.** About 45% of the height is a stage with the character big, centred, standing on a soft ground ellipse. Every change shows up instantly on the character, so it feels like dressing a doll, not editing a form.
2. **The slots surround the character.** Eight slot tiles sit in two columns either side of the stage, four on the left (Fur, Hat, Eyes, Neck) and four on the right (Body, Hand, Bag, Shoes). Each tile shows **the item currently worn** in that slot, with a label underneath. The slots on the left sit roughly at the height of the body part they dress, so the layout reads as a diagram of the character.
3. **One selected state, clearly marked.** The active slot tile has a thicker coloured border. Everything else stays quiet.
4. **Header with two clear exits:** a round back button, the title "Closet" with a subtitle that tells you how it works ("Tap to wear"), and two pill buttons, **Looks** (saved outfits) and **Shop**.
5. **Bottom panel = one category at a time.** A horizontal tab strip (icon + label, with the active tab marked by an underline pill) mirrors the slots. Tapping a slot tile and tapping a tab do the same thing.
6. **Section line with context:** `Hat · Fried Egg` (the slot plus what's worn now), then `24 yours` and a Shop chip on the right. You always know how much you own and where to get more.
7. **A 3-column grid of item cards.** Each card has an inset thumbnail tile on a tinted ground, a bold name, and a status line (`Owned` in grey, `Wearing` in the accent). The worn card gets an accent border and a check badge in its corner. **Tap to wear, no confirm step.**
8. **Items have personality.** Fried-egg hat, sushi hat, station cap. Funny, specific objects, not "Hat 3". That's why people open the shop.

## How it maps to Quire

| Reference | Quire |
|---|---|
| Soft pastel, no outlines, mint selection | Oat paper, **2–3px ink borders**, **hard offset shadows**, selection = **coral border + marigold check** (never green) |
| Fur slot | **Companion** switch: Q or Margo the otter. It sits in the top-left slot so the first choice is *who* you dress |
| Hat / Eyes / Neck / Body / Hand / Bag / Shoes | Hat · Eyes · Neck · Body. Four slots, two tiles each side of Q. Back, Paw and Feet were cut 2026-11-18 to keep v1 small (a back item can't sit behind a front-only layer, and held items floated unless his paw moved too) |
| `Owned` / `Wearing` | `Owned` / `Wearing` / `40 ✦` (price in fireflies, unowned) / `Folio` lock chip |
| Shop pill | Shop opens the item's catalogue. Prices are in **fireflies only**, never money (see the economy rules in CLAUDE.md) |
| Looks pill | Saved outfits (up to 3 on free, unlimited on Folio). Also how you choose what shows on your public profile |
| Ground ellipse | A soft ink-tinted ellipse in the `bgTer` colour, plus a reduced-motion-gated idle bob (the Q component already has one) |

Fonts: Fraunces for the "Closet" title only, Schibsted for item names and tabs, JetBrains Mono for counts and prices (`24 YOURS`, `40 ✦`).

## The constraint that matters most

The reference character is **layered art**: a base body, with every item drawn to fit that base. Q today is 24 single images, one per pose (`assets/q-expressions/`, 440×660), with no layers.

**So the closet needs one dedicated dress-up base**, drawn for this purpose. As built (2026-11-04):

- **The base:** a neutral, front-facing, full-body Q on the existing 440×660 canvas, so `Q.tsx` sizing keeps working. Four **face edits** of that same image (blink, happy, surprised, smug) let Q blink and react without the clothes moving. Margo gets the same set later.
- **Items are standalone pictures placed at slot ANCHORS, not drawn on the base's canvas.** An earlier draft had every item drawn at its final position on a 440×660 canvas. An image generator can't hit an exact spot on someone else's canvas, but it can draw a hat. So each slot has an anchor measured on the base (`SLOTS` in `components/closet/items.ts`), and each item carries a small `fit` nudge (dx, dy, scale, rotate).
- **Swapping in the real base later** means re-measuring the seven anchors. Nothing else changes.
- **Draw order:** base → body → neck → glasses → hat.
- Layer the outfit only on the Closet stage, the Den and the profile. Celebration poses stay as they are.

Prompts are in [docs/art-prompts.md](../art-prompts.md) §3.

**Items are drawn ON Q (decided 2026-11-17).** Items generated on their own, like clothes on a hanger, can't know Q's shape. They showed their own backs (overall straps, the back of a scarf), and the boots and collars sat wrong. Dress-up games draw every item over the character's body template, so we do the same with an edit of `base-neutral.png`: "dress Q in X". Then `node scripts/extract-closet-layer.js` subtracts the base and keeps only the clothing, as an overlay on Q's own canvas, stacked with no anchor or fit:

- **Align first.** Generators shift and stretch slightly. The script finds the shift and scale that put the dressed Q back over the base and warps it there. Tested: 3% bigger and 12px off was recovered.
- **It matches against nearby pixels, not the exact same pixel.** A pixel counts as clothing only if it differs from every base pixel within 3px. That forgives the generator's redraw of Q's outline (tested on the face edits: zero body slivers).
- **Cut by REGION, never by "what changed" alone.** No generator promises to leave the rest of an image untouched. OpenAI's own docs call masks "guidance", and the first real beret came back with Q's face changed. So a pixel is kept only inside its slot's region (a hat above the brows, boots at the feet), and never in the face. Glasses live in the face band, so for them the eyes are cut out. Tested: a changed expression produced clean layers.
- **A layer holds nothing of Q (2026-11-17, after the first phone test).** "Fur at an item's edge is harmless" was wrong: whatever of Q the generator redrew sits a few px off the base, so it drew a SECOND outline over him — eyelid crescents inside the glasses, an ear stroke under the beret, fur and a leg line round the vest. Now every layer pixel must sit within 10px of paint Q doesn't have (never his fur or ink), and his fur colour (measured: r 237–255, g 114–151, b 40–64) is never kept. Glasses can't use the first rule (their rims are near-ink), so they drop Q's warm cream and blush instead, and Q's nose and mouth are traced from the base's own ink and left alone. That is the TikTok-pet model exactly: one base Q, and items that are only the item, front-only, layered on top.
- **Two edits per item (decided 2026-11-17, after the second phone test).** Cutting an item out of the dressed picture has to guess where the item ends and Q begins, and the guesses clipped pieces wherever an item touched Q's lines. So each item also gets an `alone-<id>.png`: an edit of the dressed picture with Q erased. That is the art. The dressed picture only says where it goes: `placeOver()` matches the alone item's silhouette to the cut-out footprint (tested: 40px off and 6% bigger snaps back at 98–100% overlap), and the footprint, closed and grown 5px, guards against stray paint and against an item filled in behind Q's arms. Without an `alone-` file the cut-out is used, as before.
- **Items are the TOP layer, kept whole (2026-11-18).** With an `alone-` picture, nothing is cut out of the item for Q's mouth or eyes (those cut-outs notched the glasses). Only stray fur the eraser left is dropped. Lenses come from the picture itself, clear or see-through, so his eyes and every face show through them (checked on the blink face).
- **Layers are trimmed** to their own edges and stored with their `box` (where they sit on Q's 440×660 canvas, in `art.generated.ts`), at 2x. One image is both the layer on Q and the big thumbnail on a card.
- **One generation per new item (2026-11-18).** An `alone-` picture drawn straight onto Q's canvas from `base-neutral.png` (no dressed picture) is used as drawn; it sat right first time for the mug, quill, slippers and sneakers. The dressed + erase pair is the fallback when one lands off.
- **The cost is three art rules.** First, an item the same colour as the fur under it can't be told apart and comes out with holes (tested on an orange beanie), so nothing that sits on Q uses his orange or cream. Second, hats stay above the eyebrows.

**Why not rigging (researched 2026-11-17).** No verifiable shipped 2D pet or mascot game uses deforming skeletal clothing. They either fix one pose per body and draw items for it (Neopets redrew its pets into standard poses *so that* they could wear clothes; Habitica uses a fixed template), or keep separate front and back layers (Finch's capes and wings render behind the bird). Rigs belong to studios with animators (Duolingo created a "creative technologist" role to run Rive).

For us, Rive (`@rive-app/react-native`, Nitro, 0.x) is the realistic v2 if Q ever needs outfits that move with him. Every soft garment would then need its own mesh and weights, and the face edits would become separate eye and mouth parts. Spine has no React Native runtime. Lottie can't swap images at runtime.

**v1 is one closet pose with layered items, plus whole-body motion.** A cheap next step is to split the base into a head group and a body group, for a head tilt and breathing; items declare which group they belong to.
- **The hanger-style items stay as a fallback** until each one is replaced. `gen-closet-art.js` recognises an overlay by its exact 880×1320 canvas.

**The art pipeline (real art landed 2026-11-17: the base, 4 face edits and all 24 items):**

1. **Encode.** PNGs go in `assets/_originals/closet/`. Then `node scripts/gen-closet-art.js`:
   - The base faces are resized to 440×660, never trimmed, because they're pixel-aligned edits of one image (body drift between them measured under 2%).
   - Items are **trimmed to their painted edges**, because generators return square, 3:2 and 2:1 canvases with different margins.
   - It writes `components/closet/art.generated.ts` (requires + aspect ratios). Nothing is hand-edited.
2. **Fit.** All geometry lives in `components/closet/fit.json`: seven slot boxes (anchor, size, align) and per-item `dx/dy/scale/rotate/front`. Each item is fitted *into* its slot's box.
3. **Check by looking.** `node scripts/check-closet-fit.js out.png` renders every item on Q, plus three full outfits, with the same maths the app uses. `lib/closetFit.test.mjs` fails if that script's layout maths ever stops matching the app's. Tune `fit.json`, re-render, look.

## Interaction spec (research, 2026-11-04)

From Pet Society, Toca Boca, Talking Tom, the Memoji editor, ACNH's fitting room and Pokémon GO's 2023 closet. The prototype (`app/dev-closet.tsx`, dev builds only, More → Prototypes) implements everything marked ✅.

- ✅ **Q is the hero.** The stage takes the top of the screen and the drawer sits in the thumb zone. Categories sit beside the character (slot tiles) and in a bottom tab row, never at the top.
- ✅ **Q reacts to everything:** a hop with squash-and-stretch, sparkles, and a line in a speech bubble, tuned to the slot. The reaction is the reward; there is no score.
- ✅ **Poke Q** for a giggle.
- ✅ **Tap to wear** (fast, accessible). **Long-press and drag onto Q** (tactile). Tapping a worn item takes it off.
- ✅ **Try anything on for free.** Unowned pieces sit on Q at full opacity (they were translucent until 2026-11-18, which read as a bug), and a sticky footer offers "Keep it · 60 ✦" or "34 more fireflies".
- ✅ **Nothing is lost.** The look autosaves, there is an undo with 10 steps of history, and there is no Save button.
- ✅ **Three Looks:** tap to wear, hold to overwrite. Each is drawn as a tiny portrait of Q.
- ✅ **Shuffle die** (owned items only). Each slot lands on its own beat.
- ✅ **Done → Q twirls** and says something.
- ✅ **Rarity** is a coloured seal, never a gacha glow. A **NEW** tag clears when you first wear the item.
- ✅ **Faces.** A grin on wearing, wide eyes on a try-on, smug when admiring or tapping Done, and a random reaction to a poke. There's an idle blink every 3–5s, and after 20s idle Q admires the outfit. All five faces stay mounted and only opacity changes, so a blink never flashes.
- ⬜ A daily shop shelf (4 items seeded by date) with the full catalogue as silhouettes.
- ⬜ Outfit sets that unlock a pose, claimed on Home like every other celebration.
- ⬜ A share card of the finished look.
- ⬜ Free colour variants of owned items.
- ⬜ Gifting, after social exists.

**Avoid:** menus stacked on menus (Infinity Nikki's top complaint), losing unsaved work, members-only walls inside the closet (Club Penguin), and stats or XP on clothes.

Each item needs a slot, a key, a companion (`q | margo | both`), a price in fireflies, `folio: boolean`, and a thumbnail (the cropped item, used in the slot tiles and grid cards). On the server: an `items` catalogue, a `user_items` table that only an RPC writes (the same pattern as `user_curios`), and `user_outfit` slots. Buying an item is a SECURITY DEFINER RPC with a conditional firefly spend, like `open_pouch`.

## Don'ts

- Don't copy the reference's pastel greens and borderless cards. That's their brand.
- No confirm dialog on wear; it's instant and undoable.
- Never sell items or fireflies for money. Folio unlocks *access* to Folio items; it doesn't buy them.
