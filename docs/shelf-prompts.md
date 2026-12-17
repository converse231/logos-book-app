# Quire art prompts: the bookshelf

The bookshelf (`app/shelf.tsx`) needs **no new art**. The case is drawn in flat Paper & Ink blocks (`components/shelf/Bookcase.tsx`): crown, sides, back panel, boards, plinth and feet. Every wood is a set of colours in `components/shelf/finishes.ts`. Spines are photographed or drawn, and decorations are the curios that already exist.

The one optional piece is below.

## Q with a camera (spine capture screen)

The capture screen uses `looking-up` for now. Generate this in the same chat as the existing Q expressions, and attach two of them as references: `assets/q-expressions/happy.png` and `reading.png`.

```
Q the fox mascot from the attached reference images, identical character design, proportions, line weight and Paper & Ink palette: a small cheerful fox standing upright, holding a chunky vintage camera up to one eye with both paws, the other eye squeezed shut in concentration, tail curled behind. Same hand-drawn illustration style as the references, flat warm colours with soft ink outlines. Full body, centred, nothing cropped. Fully transparent background. No text, no letters, no frame, no shadow box.
```

Save it as `assets/q-expressions/camera.png`. To wire it in, add `camera` to Q's expression list in `components/shared/Q.tsx`.
