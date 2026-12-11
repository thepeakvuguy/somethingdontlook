# QUIRK

Name the answer nobody else gives. `quir.k.vu`

A daily guessing game. Three questions, one answer each. Rare answers score more, and every point is 10 metres down a cave.

## Play

Open `index.html`, or run a local server from this folder:

```sh
python3 -m http.server 3000
```

Then open <http://localhost:3000>.

## Files

| File | What it does |
|---|---|
| `index.html` | the three screens and the cave canvas |
| `style.css` | pixel theme, card, fuse, phone sizes |
| `art.js` | sprite frames, cave layers, animation loop |
| `game.js` | preview, timer, answer match, score, save |
| `data.js` | questions, answers, tiers |
| `CNAME` | the custom domain for GitHub Pages |

## Rules

- 3 questions. 3 seconds to read, 25 seconds to type.
- One answer per question. No multiple choice.
- Six tiers: Grit 10, Shale 15, Quartz 30, Silver 60, Gold 85, Quirk 100 points.
- 10 metres per point.
- One dive a day, saved in the browser.

## The look

- **Fonts:** Press Start 2P for the wordmark, the depth and the tier stamps. Pixelify Sans for questions and body text. Both load from Google Fonts. If the network blocks them, the page falls back to Courier New and Trebuchet MS.
- **Sprites:** every creature and prop is drawn in `art.js` as a grid of letters plus a palette. Each has its own hand-drawn frames, played on a fixed clock. Nothing is rotated or stretched to fake motion.
  - newt: idle 4, blink 2, fall 3, sad 2, cheer 4
  - lantern: 4
  - glowworm: 3
  - water drip: 3
  - dust mote: 4
  - crystal: 4
- **Cave:** the ceiling is fixed, the walls scroll past, and the rock face behind moves slower.
- **Reduced motion:** `prefers-reduced-motion` stops the particles, the scroll and the camera shake.

## Zones

The palette, the rock and the props hold for the whole zone and change only when you cross a boundary. All of it lives in one table, `ZONES` in `art.js`.

| Depth | Zone | Background |
|---|---|---|
| 0-100 m | the entrance | warm brown rock, timber supports |
| 100-300 m | the moss passage | green light, hanging vines, shallow water |
| 300-1000 m | the dark zone | cold blue rock, old webs |
| 1000-2500 m | the crystal gallery | purple walls, crystal clusters |
| 2500 m and deeper | the rift | red rock, lava seams |

## Add a question

Open `data.js` and add an object to `questions`:

```js
{
  q: "Name a fruit.",
  hint: "Any fruit will do.",
  answers: {
    apple: "grit",
    rambutan: "quirk"
  }
}
```

Keys are lower case, with no accents and no punctuation. The value is a tier id. All questions in the file are used in one dive.

## Host on GitHub Pages

1. Push these files to the repo, branch `main`.
2. Settings → Pages → Source: `main`, folder `/ (root)`.
3. Settings → Pages → Custom domain: `quir.k.vu`, then tick **Enforce HTTPS**.
4. At afraid.org, add a **CNAME** record for `quir` that points to `<your-user>.github.io`.

The site also answers on `<your-user>.github.io/<repo>/` before the domain is set. Asset paths are relative, so both addresses work.

## Prototype notes

- One set of three questions. No date logic yet, so the same dive appears every day.
- The end screen has a "Replay today's dive" link. Remove it before a public launch.
- No accounts, no server, no leaderboard. GitHub Pages is static only.
