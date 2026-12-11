# QUIRK

Name the answer nobody else gives. `quir.k.vu`

A daily guessing game. Three questions, one answer each. Rare answers score more, and every point is 10 metres down a mine.

## Play

Open `index.html`, or run a local server from this folder:

```sh
python3 -m http.server 3000
```

Then open <http://localhost:3000>.

## Files

| File | What it does |
|---|---|
| `index.html` | the three screens |
| `style.css` | the look, the shaft, phone sizes |
| `game.js` | preview, timer, answer match, score, save |
| `data.js` | questions, answers, tiers |
| `CNAME` | the custom domain for GitHub Pages |

## Rules

- 3 questions. 3 seconds to read, 25 seconds to type.
- One answer per question. No multiple choice.
- Six tiers: Grit 10, Shale 15, Quartz 30, Silver 60, Gold 85, Quirk 100 points.
- 10 metres per point.
- One dive a day, saved in the browser.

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
