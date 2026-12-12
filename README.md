# QUIRK

A daily guessing game in a pixel cave. Name the answer nobody else gives.

Live at <https://quir.k.vu>.

## How a dive works

- Seven questions a day, the same questions for everyone.
- One answer per question, typed in under 25 seconds. The clock starts when the field appears.
- Every answer in the list has a tier: Grit 10, Shale 15, Quartz 30, Silver 60, Gold 85, Quirk 100.
- One point is 10 metres. Seven perfect answers are 700 points and 7,000 m.
- Your depth carries over between questions, and the cave changes with it.
- An answer that is not in the list does not count and does not cost points. The clock keeps running.
- The dive ends after the seventh question. One dive a day is saved in `localStorage`.

## Files

- `index.html` — all markup, all CSS, the font faces and the preloads. One file, so the first paint needs no extra request.
- `app.js` — one minified bundle: cave art, the question data and the game flow, in that order. Built from `art.js`, `data.js` and `game.js`.
- `fonts/ps2p.woff2` — Press Start 2P, cut down to the characters the UI uses (2.4 KB).
- `fonts/pixelify.woff2` — Pixelify Sans variable font, 400 to 700 (12 KB).
- `sw.js` — cache worker for repeat visits. It registers after the first finished dive, never during one.
- `art.js`, `data.js`, `game.js` — the readable sources for `app.js`. Not loaded by the page.
- `style.css` — the old stylesheet. The live CSS is inline in `index.html`, so edit it there.

## Build

`app.js` is generated. After a change to `art.js`, `data.js` or `game.js`:

```
cat art.js data.js game.js > /tmp/quirk.js
npx terser /tmp/quirk.js -c -m --comments false -o app.js
```

Then raise the version in `index.html` (fonts and script), in `sw.js` (cache name and asset URLs) and in the `CACHE` constant.

## Performance

Target: iPhone 6s Plus, iOS 15, 2 GB RAM, slow mobile link.

- Fonts are self-hosted, subset and preloaded. No request to Google.
- CSS is inline. The document needs no stylesheet round trip.
- One deferred script, one request, one origin.
- The cave draws into one canvas at art resolution (about 207 × 368) and CSS scales it by a whole number. There is no second full-screen copy.
- The vignette and the five lamp glows are built once per size. No gradients are made per frame.
- Zone props (vines, webs, crystals, lava) are seeded once per size. The loop only moves them.
- The fuse has 22 blocks over 25 s, so it updates about once a second, not every frame.
- The cave stops while the tab is hidden, and it settles when the system asks for reduced motion.
- A resize waits 150 ms and rebuilds nothing when the size did not change. A small height change (the mobile URL bar) keeps the zone layers and the scene.
- `app.js` is minified: 29.6 KB raw, 10.5 KB gzip.
- `sw.js` keeps the versioned files for repeat visits. GitHub Pages does not allow custom cache headers; the version tag (`?v=N`) is what makes an update show.

Raise `N` in `index.html`, `sw.js` and the cache name in `sw.js` together after a change.

## Matched from Krillion

| Rule | QUIRK |
| --- | --- |
| 7 questions | Same |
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
- Three free games a day, accounts, streaks, archives, packs, party mode and 22 languages. Not built.
- One fixed set of seven questions, so the dive repeats each day.

## Zones

| Depth | Zone | Colour |
| --- | --- | --- |
| 0 m | the entrance | warm brown |
| 300 m | the moss passage | green |
| 1,000 m | the dark zone | blue black |
| 2,500 m | the crystal gallery | violet |
| 4,500 m | the rift | red orange |

The palette crossfades as the camera passes a threshold. There is no black wipe.

## Run it

There is no build. Serve the folder:

```
python3 -m http.server 3000
```

Open <http://localhost:3000>.

## Hosting

GitHub Pages from the `main` branch. `CNAME` points to `quir.k.vu`.

## Test answers

`bismuth` (Gold), `twilight imperium` (Quirk), `comoros` (Quirk), `iron` (Grit), `the godfather` (Grit), `hurdy gurdy` (Quirk).
