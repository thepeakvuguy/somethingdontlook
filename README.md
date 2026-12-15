# QUIRK

A daily guessing game in a pixel cave. Name the answer nobody else gives.

Live at <https://quir.k.vu>.

## How a dive works

- Seven questions a day, the same questions for everyone. The set is picked by the local date from a bank of 280 (160 plain, 80 place, 40 award) with 7,093 accepted answers spread over the six tiers. A 120-day table sets the order: every question appears three times, a plain question returns after 39 to 41 days and a place or award question after 40 days. No two days have the same set, no day has two questions with the same answer or the same subject, and the easy-answer count per day stays between 96 and 100. Each question takes common plurals for stems of three letters or more, and a "lake / river / mount" head only on its own question. Answers of five letters or more take one typo: one wrong, missing or extra letter, or two adjacent letters swapped. Numbers match whether they are written as digits or words. A typo is refused when it is an accepted form of another question. Answers shorter than five letters take no typo; a two-letter answer is still typed whole. The four plain questions come first, then the two place questions, then the award question.
- One answer per question, typed in under 25 seconds. The clock starts when the field appears.
- Every answer in the list has a tier: Grit 10, Shale 15, Quartz 30, Silver 60, Gold 85, Quirk 100.
- One point is 10 metres. Seven perfect answers are 700 points and 7,000 m.
- Your depth carries over between questions, and the cave changes with it. The palette does not snap at a boundary: over the 100 m before and after 300, 1,000, 2,500 and 4,500 m, the panel, text, accent and button colours interpolate and the rock, moss, fungi and crystal weights cross-fade. The zone name and theme colour change at the midpoint of the blend.
- An answer that is not in the list does not count and does not cost points. The clock keeps running.
- The daily dive ends after the seventh question. The end card and the reload card both have a Replay button. A replay starts again at question one with a fresh clock. It is practice: the saved result is the best of the day, so a weaker replay does not replace it.
- One dive a day is saved in `localStorage`. If storage is blocked or full, the dive still plays and the end screen says the result is not saved. A saved dive is checked before it is shown. One tab claims the local day while a dive is open; a second tab is told to finish the dive there.
- The cave is one fixed place, not a fresh roll. Every dive passes the same four landmarks at 250 m (a wrecked mine cart), 690 m (a collapsed timber bridge), 1,490 m (a crystal shrine) and 2,990 m (a flooded shaft). The tunnel opens into a chamber every 610 m: a vertical shaft, a lava pool, a cavern of hanging roots or a stack of broken scaffolding, in that order. Passing props (chains, wall lanterns, swinging ropes, root tufts, crystal veins, moss, dripstone) sit every 200 m. A special prop or chamber kind does not repeat within 1,600 m. All of it comes from fixed seeds, so the same depth shows the same thing on every device, after every reload, in daily and unlimited mode alike.
- A pass skips a question with no points and no penalty: the Pass button, Enter three times on an empty field, or the word `pass` in the field. The clock stops, the answer is shown in one line, and the dive moves on. A pass cannot submit a typed answer by accident; the triple-Enter gesture only arms on an empty field.
- Unlimited mode has no day lock, no fixed seven and no end card unless the player stops. A run takes questions from a shuffled bag of all 280 in the bank: no question repeats until the bag is empty, then a fresh shuffle starts, and the first question of a new bag never repeats the last question shown. A stop button under the card ends the run at any moment and shows the total depth and every answer so far. A run with no points is not saved as a best. It keeps its own best in `quirk.unlimited.v1`, apart from the daily result in `quirk.dive.v1`; a daily result is never overwritten by an unlimited run. The header shows an `Unlimited` tag, the dive header shows `Unlimited` and the question number, and the end card is headed `Unlimited run`.
- Hidden cave view: on the start screen, the arrow sequence up, up, down, down, left, right, left, right (or the same swipes on a phone) hides every menu and HUD piece, so the cave fills the screen. Nothing shows while the sequence is typed and arrow keys do not move the page; on a phone where the whole start card fits the screen, swipes hold the page still too. A wrong order or a single arrow does nothing. Arrow keys, the mouse wheel and a touch drag or swipe move the view from the surface at 0 m down to the deepest point, 7,000 m. One small depth readout sits in the top-right corner. Escape, a double tap or a double click returns to the normal start screen. No timer runs, no dive starts or stops, and no saved result or best is written or changed.
- After a finished dive, the cached shell and bank can finish another dive with the network off. A reload offline keeps the saved result and the day lock.
- A manual reload in a dive resumes at the question it interrupted. Finished answers and depth are kept; the interrupted question starts again.
- The day changes at local midnight, not UTC. A dive already running keeps its seven questions to the end.

## Files

- `index.html` — all markup, all CSS, the font faces and the preloads. One file, so the first paint needs no extra request.
- `app.js` — the minified shell: cave art and game flow. It is small enough to paint the start screen without the questions.
- `bank.js` — the minified question bank and 120-day table. It loads in the background after the first paint and sets `window.QUIRK`. Until it arrives, Start shows “Loading the cave…”.
- `fonts/ps2p.woff2` — Press Start 2P, cut down to the characters the UI uses (2.4 KB).
- `fonts/pixelify.woff2` — Pixelify Sans variable font, 400 to 700, cut to the UI characters (6.2 KB).
- `sw.js` — cache worker for repeat visits. It registers after a dive and caches the shell and bank together; a finished dive, and its replay, can then run offline. A page checks for a newer worker when it opens and when it returns to the front. It reloads once on the start or end screen, never in a dive; if an update arrives mid-dive, the end card says it will load on the next open.
- `src-readable.js` — the readable source: compact bank rows, matcher, rotation table, cave art and game flow. The bank is split out at build time.
- `test-bank.js` — the fast bank and rotation check. Run it before any change.

## Editing app.js

Edit `src-readable.js`, then build and check:

```
node build-split.js
npx terser tmp/app-src.js -c -m --comments false -o app.js
npx terser tmp/bank-src.js -c -m --comments false -o bank.js
node --check app.js
node --check bank.js
node test-bank.js
```

Then raise the version in `index.html` (script), in `sw.js` (cache name and asset URLs) and in `BANK_URL` in `src-readable.js`; rebuild. The app and bank must always share the version.

## Test

`node test-bank.js` takes about 35 s. It runs all 280 questions through the matcher, checks that common forms, both spellings, plurals, a leading "the", digit and word numbers and one-letter typos score, and that blanks, two-edit answers, cross-question words and forms, near misses, wrong countries and hint words do not. It also checks the 120-day rotation: three appearances per question, at least 30 days between repeats, 120 distinct daily sets, no shared answer or subject in a day, and a day ease between 96 and 100. `node test-bank.js --days 30` prints a month of sets.

## Performance

Target: iPhone 6s Plus, iOS 15, 2 GB RAM, slow mobile link.

- Fonts are self-hosted, subset and preloaded. No request to Google.
- CSS is inline. The document needs no stylesheet round trip.
- One deferred shell script at first paint, one background bank request after it, one origin.
- The cave is painted from the depth itself, one art pixel at a time, into 64-pixel bands that are cached. Each plate of rock is a cell of a jittered grid: one flat tone, a cut facet, a dark joint and a lit edge on the lamp side. A second, much larger grid gives big masses, and rock beds, cracks, wet streaks, grit and small pressed stones finish the face. There is no baked tile, so there is no tile join, no seam and no repeating block pattern at any depth. The wall tables are 6,900 rows of two numbers, about 55 KB of memory, and the frame stays at 60 fps on a phone.
- The camera puts your own depth just below the question card. It reads the card's height at the start of each question and slides that lead smoothly, so landmarks are in view when you pass them on a phone and on a desktop. In the hidden cave view the lead is zero, so the top of the screen is the depth shown: 0 m is the surface entrance and 7,000 m is the rift lava river.
- The vignette and the lamp glows are built once per size. A band of rock costs about 2 ms to paint and is kept in a 36-band cache; a full phone screen is 14 bands the first time and none after that.
- Cave props (portal, ladders, timber, landmarks, chambers, moss, fungi, crystals, lava falls, rift walls) are drawn from their fixed world positions each frame, in front of the wall. The swinging ropes, the lamp, motes, drips and glints are live.
- The fuse has 22 blocks over 25 s, so it updates about once a second, not every frame.
- The cave stops while the tab is hidden. It does not obey the system "reduce motion" setting: every visitor gets the full animation, by the owner's request. The page never asks whether motion is allowed, so there is no reduced path in the code.
- A resize waits 150 ms and rebuilds nothing when the size did not change. A small height change (the mobile URL bar) keeps the wall; only a width change rebuilds the wall tables.
- `index.html` is 27.9 KB raw and 7.6 KB gzip; the button is ready from the HTML, so the document alone is 7.6 KB on the wire before Start can be tapped. `app.js` is 90.6 KB raw and 30.4 KB gzip; `bank.js` is 94.4 KB raw and 43.6 KB gzip. A full shell plus fonts is about 47 KB gzip; the bank is requested after the first paint. A full visit weighs about 221 KB raw and 90.2 KB compressed (90.2 KB on the wire).
- `sw.js` keeps the versioned files for repeat visits. GitHub Pages does not allow custom cache headers; the version tag (`?v=N`) is what makes an update show.
- The cave watches its own frame time. If 54 of 72 frames arrive over 24 ms, it drops a level:
  fewer particles and no shake. A second slow window drops another level: one mote in three, no
  drips, no shake. A phone that keeps 60 fps stays at level 0, and the look does not change.
- The scene is deterministic: no `Math.random` in the rock. The same depth always shows the same
  place, and the camera height is `depth × 0.75` art pixels, less the lead that puts the player's own depth just below the card. There is no loop and no fade between pictures.
- If `app.js` does not load, a plain message replaces the start button after 7 s. If the cave
  canvas cannot start, the game still plays and the start screen says so. A font failure adds
  a short note.

## iPhone / Safari details

- The canvas is one buffer at art size, scaled by CSS. Three things keep it sharp on iOS:
  the canvas element never gets a CSS transform (Safari drops `image-rendering: pixelated`
  under a transform), the shake moves the drawing inside the canvas, and the context asks for
  `alpha: false` so the layer is opaque.
- The start button is enabled in the HTML, before `app.js` arrives. A tap shows
  “Loading the cave…” and starts the bank download; the shell then picks up the tap and
  opens the first question as soon as the bank lands. The button is never frozen.
- Safari 15 has no `overscroll-behavior`. A passive touch guard stops the downward drag at
  the top of the page, which is the gesture that triggers pull-to-refresh.
- The answer field is 20px (iOS does not zoom on focus) and turns off autocapitalise,
  autocorrect and spellcheck. It caps at 60 characters; the longest accepted answer is 44.
- `touch-action: manipulation`, `-webkit-tap-highlight-color: transparent` and
  `user-select: none` (text stays selectable in the field) stop double-tap zoom and
  long-press selection without changing play.

Raise `N` in `index.html`, `sw.js` and the cache name in `sw.js` together after a change.

## Matched from Krillion

| Rule | QUIRK |
| --- | --- |
| 7 questions | Same |
| One-letter typos on long answers | Same four edits, only 5+ letters |
| Numbers as digits or words | Same |
| 25 seconds per question | Same, as one clock (no separate preview) |
| 10 m per point, 7,000 m maximum | Same |
| Depth carries over | Same |
| Unknown answer asks for a retry | Same |
| Six tiers, 10 / 15 / 30 / 60 / 85 / 100 | Same point values |
| End card with depth and answer list | Same |
| One-tap share | Same (text and tier names, not emoji squares) |
| Cave zones that change with depth | Same idea, our own zone names |

## Not matched

- The 3 second preview time. The user asked for one timer, so a question gets 25 seconds total.
- A free account, three games a day, numbered games and packs, Jelly multiplayer, leagues, pearls and cosmetics, and localisation. Not built.

## Zones

| Depth | Zone | Panel | Text | Accent | Lowest ratio |
| --- | --- | --- | --- | --- | --- |
| 0 m | the entrance | `#1e150e` | `#f6ead2` | `#ffcf6b` | 7.68 |
| 300 m | the moss passage | `#101a10` | `#e9f3d8` | `#b8e07a` | 8.66 |
| 1,000 m | the dark zone | `#0c1622` | `#e8f1ff` | `#8fd3ff` | 7.83 |
| 2,500 m | the crystal gallery | `#180f24` | `#f2e8ff` | `#e0a8ff` | 7.02 |
| 4,500 m | the rift | `#22100b` | `#ffeade` | `#ff9e5e` | 7.70 |

The lowest ratio in each zone is the placeholder on the input. All zone text pairs pass AA. The fixed tier stamps sit outside the palette: Grit is 5.82, Shale 6.85, Quartz 13.68, Silver 12.21, Gold 10.12, Quirk 8.12, and the out-of-time stamp is 6.58. Every pair passes AA; the lowest is the Grit stamp at 5.82.

The palette and the cave features blend over 200 m at each boundary, 100 m before and 100 m after, so a zone arrives gradually. The cave itself never snaps back or loops. The worst text contrast during any blend is 7.02 (the placeholder on the input at 4,400 m), so every pair stays above AA through the blend. At 480 px and below the HUD shortens the question count and the zone name, and in unlimited mode it shows `Unlimited` and the question number, so the depth stays readable.

## The cave

One world, 6,900 art px tall, is 9,200 m of cave at `PX_PER_M = 0.75` (a 7,000 m dive uses 5,250 px). A 1,000 m dive moves the camera 750 art px through the same rock, so the entrance, shaft, crystal gallery and rift are places on one map, not slides.

- **Entrance:** an arch of daylight with a rough rock lip, a light beam and dust, a black timber head frame with braces and a lamp, and a ladder climbing out of sight. The mouth stays at the top of the view for the first 150 m, then fades.
- **Shaft:** painted rock at two scales, near walls that are darker and sharper with a lit lip, and far rock that is hazier. Square-set timber frames, wall ladders, rails with sleepers, spikes and a set of points, ore carts on a shelf, a wall of hand tools, lit lamps on posts, hanging stalactites, wet streaks, pools of water that catch the lamp, rubble piles and glowing crystal clusters all sit at fixed depths.
- **Moss passage:** green vines and moss on the lower walls.
- **Dark zone:** glowing blue fungi and the first deep drop.
- **Crystal gallery:** large violet prisms in front of the timber, with a bright tip and a dark base.
- **Rift:** the walls pull back, lava falls run down the rock, and the dive ends in a lava river with black banks.
- **Landmarks, once each:** the wrecked cart at 250 m, the broken bridge at 690 m, the crystal shrine at 1,490 m and the flooded shaft at 2,990 m.
- **Chambers, every 610 m:** a dark chimney going up out of sight, a lava pool with its own fall, a cavern of thick hanging roots, and a stack of leaning scaffolding.
- **Passing props:** chains, wall-bracket lanterns, swinging ropes, root tufts, crystal veins, moss curtains and dripstone. One every 200 m, no kind twice within 1,600 m.
- **Light:** a single lamp hangs just below the card (from the top of the frame in the hidden cave view) and the rock fades into darkness away from it. In-world lanterns and lava add their own small pools of light.
- **The answer effect:** the button presses in and springs back, a light sweeps the card, the card flashes its tier colour, the tier word punches in, the points roll up with a tick, the depth rolls like an odometer and the world slides to the new depth. Dust and sparks fly from the answer, sparks fly to the depth counter, the lamp sways and the top tier shakes the cave by 3 px. Sound is synthesised in the browser, with a mute button in the header. Reduced motion keeps the flash and the count-up and drops the rest.

## Run it

No build is needed to serve the folder. `app.js` is already built:


```
python3 -m http.server 3000
```

Open <http://localhost:3000>.

## Hosting

GitHub Pages from the `main` branch. `CNAME` points to `quir.k.vu`.

## Test answers

`bismuth` (Gold), `twilight imperium` (Quirk), `comoros` (Quirk), `iron` (Grit), `the godfather` (Grit), `hurdy gurdy` (Quirk).
