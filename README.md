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

## Files

- `index.html` — three screens: start, dive, end.
- `style.css` — pixel UI on a 4 px grid.
- `art.js` — cave renderer. Integer scale: `k = floor(width / 300)` clamped to 2–6, so one art pixel is k screen pixels. Crossfades the zone palette while the camera descends.
- `data.js` — seven questions and their tiered answers.
- `game.js` — flow, one 25 second timer, matching, day lock, share.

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

Asset links carry `?v=N`. Raise N in `index.html` after a change so browsers fetch the new files.

## Test answers

`bismuth` (Gold), `twilight imperium` (Quirk), `comoros` (Quirk), `iron` (Grit), `the godfather` (Grit), `hurdy gurdy` (Quirk).
