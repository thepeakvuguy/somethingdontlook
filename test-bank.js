#!/usr/bin/env node
/* QUIRK bank check. Runs the whole bank through the real matcher, checks the
   daily table and 60 days of rotation, and prints PASS or FAIL.
   Usage: node test-bank.js [src-readable.js] [--days 30]
   The readable source is the source of truth. app.js is minified and cannot be
   read by name here. */
const fs = require("fs");
const path = require("path");

const args = process.argv.slice(2);
const srcPath = args.length && !args[0].startsWith("--") ? args[0] : "src-readable.js";
const showDays = args.includes("--days") ? Number(args[args.indexOf("--days") + 1] || 30) : 0;
const src = fs.readFileSync(srcPath, "utf8");
const fail = [];
const fail1 = msg => { if (fail.length < 80) fail.push(msg); };

/* ---------- load the bank, the table and the real functions ---------- */

function objectAt(start, text) {
  const t = text || src;
  let d = 0;
  for (let i = start; i < t.length; i += 1) {
    if (t[i] === "{") d += 1;
    else if (t[i] === "}") { d -= 1; if (d === 0) return t.slice(start, i + 1); }
  }
  throw new Error("unclosed object");
}
function arrayAt(start) {
  let d = 0;
  for (let i = start; i < src.length; i += 1) {
    if (src[i] === "[") d += 1;
    else if (src[i] === "]") { d -= 1; if (d === 0) return src.slice(start, i + 1); }
  }
  throw new Error("unclosed array");
}
function grab(name) {
  const i = src.indexOf("function " + name + "(");
  if (i < 0) throw new Error("missing function " + name);
  let d = 0, on = false;
  for (let j = i; j < src.length; j += 1) {
    if (src[j] === "{") { d += 1; on = true; }
    else if (src[j] === "}") { d -= 1; if (on && d === 0) return src.slice(i, j + 1); }
  }
  throw new Error("unclosed function " + name);
}

const w = {};
const bankMatch = src.match(/window\.QUIRK\s*=\s*\{/);
if (!bankMatch) { console.error("FAIL: no window.QUIRK in " + srcPath); process.exit(1); }
const srcBank = objectAt(bankMatch.index + bankMatch[0].indexOf("{"));
eval("w.QUIRK = " + srcBank);
const DATA = w.QUIRK;
const tierMatch = src.match(/var TIERS\s*=\s*\{/);
if (!tierMatch) { console.error("FAIL: no TIERS in " + srcPath); process.exit(1); }
const TIERS = eval("(" + objectAt(tierMatch.index + tierMatch[0].lastIndexOf("{")) + ")");
const TIER_NAMES = Object.keys(TIERS);
const epochMatch = src.match(/var DIVE_EPOCH\s*=\s*([^;]+);/);
if (!epochMatch) { console.error("FAIL: no DIVE_EPOCH in " + srcPath); process.exit(1); }
const DIVE_EPOCH = eval(epochMatch[1]);
const mppMatch = src.match(/var METRES_PER_POINT\s*=\s*([^;]+);/);
if (!mppMatch) { console.error("FAIL: no METRES_PER_POINT in " + srcPath); process.exit(1); }
const METRES_PER_POINT = eval(mppMatch[1]);
const appPath = path.join(path.dirname(srcPath), "app.js");
if (!fs.existsSync(appPath)) fail1("app.js is missing");
else {
  const appSrc = fs.readFileSync(appPath, "utf8");
  const appMatch = appSrc.match(/window\.QUIRK\s*=\s*\{/);
  if (!appMatch) fail1("app.js has no bank");
  else {
    const appBank = eval("(" + objectAt(appMatch.index + appMatch[0].indexOf("{"), appSrc) + ")");
    if (JSON.stringify(DATA) !== JSON.stringify(appBank)) fail1("app.js bank is stale; rebuild app.js");
  }
}
const rotMatch = src.match(/var ROTATION\s*=\s*\[/);
const ROTATION = rotMatch ? eval(arrayAt(rotMatch.index + rotMatch[0].indexOf("["))) : null;
if (!ROTATION) { console.error("FAIL: no ROTATION table"); process.exit(1); }
eval([grab("norm"), grab("lookup"), grab("stem"), grab("headsFor"), grab("tierFor"), grab("mod"), grab("dayKey"), grab("dayNumber"), grab("buildQuestions")].join("\n"));

const A = DATA.pools.a, B = DATA.pools.b, C = DATA.pools.c;
const POOL = new Map();
A.forEach(q => POOL.set(q, "a"));
B.forEach(q => POOL.set(q, "b"));
C.forEach(q => POOL.set(q, "c"));
const ALL = A.concat(B, C);
const SUBJECT = q => {
  if (POOL.get(q) === "a") return "plain:" + q.q;
  if (POOL.get(q) === "c") return "award";
  const t = q.q;
  if (/country in/.test(t)) return "country";
  if (/capital city/.test(t)) return "capital";
  if (/^Name a city/.test(t)) return "city";
  if (/US state/.test(t)) return "state";
  return t.replace(/^Name a |\.$/g, "");
};
const T0 = Date.now();
const dayStr = i => new Date(Date.UTC(2026, 11, 11 + i)).toISOString().slice(0, 10);
const qByText = new Map(ALL.map(q => [q.q, q]));
const get = text => {
  const q = qByText.get(text);
  if (!q) throw new Error("missing question: " + text);
  return q;
};
const scores = (q, word) => tierFor(q, word) !== null;

/* ---------- 1. bank shape ---------- */

if (A.length !== 32) fail1("pool a is " + A.length + ", expected 32");
if (B.length !== 24) fail1("pool b is " + B.length + ", expected 24");
if (C.length !== 6) fail1("pool c is " + C.length + ", expected 6");
let answerCount = 0;
for (const q of ALL) {
  const keys = Object.keys(q.answers);
  answerCount += keys.length;
  if (!q.q || !q.hint) fail1("question or hint missing: " + q.q);
  if (keys.length < 12) fail1(q.q + " has only " + keys.length + " answers");
  const seen = new Set();
  const tiers = new Set();
  for (const key of keys) {
    if (key !== norm(key)) fail1(q.q + " has an unnormalised key: " + key);
    if (key.length < 2) fail1(q.q + " has a one-letter key: " + key);
    if (key.length > 60) fail1(q.q + " has an answer longer than the 60-character input: " + key);
    if (seen.has(key)) fail1(q.q + " repeats the key " + key);
    seen.add(key);
    const hit = tierFor(q, key);
    if (!hit) fail1(q.q + " rejects its own key " + key);
    else if (hit.id !== q.answers[key]) fail1(q.q + " scores " + key + " as " + hit.id + ", expected " + q.answers[key]);
    tiers.add(q.answers[key]);
  }
  for (const t of TIER_NAMES) if (!tiers.has(t)) fail1(q.q + " has no " + t + " answer");
  const first = keys[0];
  const other = first.slice(0, 4) === "the " ? first.slice(4) : "the " + first;
  if (!scores(q, other)) fail1(q.q + " refuses the leading-the form " + other);
}

/* ---------- 2. ordinary forms that must score ---------- */

const COMMON = {
  "Name a metal.": ["iron", "gold", "copper"],
  "Name a board game.": ["chess", "monopoly", "scrabble"],
  "Name a fruit.": ["apple", "banana", "orange"],
  "Name a musical instrument.": ["guitar", "piano", "drums"],
  "Name a vegetable.": ["carrot", "potato", "broccoli", "bell pepper", "capsicum"],
  "Name a dog breed.": ["labrador", "pug", "beagle", "shiba inu"],
  "Name a flower.": ["rose", "tulip", "daisy"],
  "Name a tree.": ["oak", "pine", "apple", "cherry"],
  "Name a bird.": ["pigeon", "robin", "chicken", "duck"],
  "Name a sport.": ["football", "tennis", "baseball", "swimming"],
  "Name a car brand.": ["toyota", "ford", "tesla", "volvo"],
  "Name a colour.": ["red", "blue", "black", "white", "grey", "gray", "gold", "silver"],
  "Name a gemstone.": ["diamond", "ruby", "emerald", "opal"],
  "Name a dance.": ["waltz", "salsa", "ballet"],
  "Name a pizza topping.": ["cheese", "pepperoni", "mushroom", "mozzarella"],
  "Name an ice cream flavour.": ["vanilla", "chocolate", "strawberry"],
  "Name a school subject.": ["maths", "math", "english", "biology"],
  "Name a kitchen utensil.": ["spoon", "knife", "pan", "bowl"],
  "Name a tool.": ["hammer", "screwdriver", "drill"],
  "Name an insect.": ["ant", "bee", "butterfly", "caterpillar"],
  "Name a sea creature.": ["fish", "whale", "octopus", "sea lion"],
  "Name a language.": ["english", "spanish", "french", "tagalog"],
  "Name a soft drink.": ["coke", "sprite", "lemonade"],
  "Name a cheese.": ["cheddar", "brie", "feta", "mozzarella"],
  "Name a hat.": ["cap", "beanie", "fedora", "baseball cap"],
  "Name a piece of furniture.": ["chair", "table", "sofa", "couch", "shelves"],
  "Name a home appliance.": ["fridge", "oven", "microwave", "vacuum cleaner"],
  "Name a superhero.": ["superman", "batman", "spider man", "wonder woman"],
  "Name a kind of music.": ["rock", "pop", "jazz", "rap", "r&b"],
  "Name a breakfast food.": ["toast", "eggs", "cereal", "yogurt", "yoghurt", "donut", "doughnut"],
  "Name a toy.": ["ball", "doll", "lego", "teddy bear", "car", "train"],
  "Name a kind of weather.": ["rain", "snow", "sun", "sunny"],
  "Name a country in Africa.": ["egypt", "nigeria", "kenya", "south africa"],
  "Name a European capital city.": ["paris", "london", "berlin"],
  "Name a country in Europe.": ["france", "germany", "italy", "ireland", "russia"],
  "Name a country in Asia.": ["china", "india", "japan", "russia"],
  "Name a country in South America.": ["brazil", "argentina", "chile"],
  "Name a country in North America.": ["usa", "united states", "united states of america", "canada", "mexico"],
  "Name a country in Oceania.": ["australia", "new zealand", "fiji"],
  "Name a US state.": ["california", "texas", "florida", "washington", "arizona"],
  "Name an Asian capital city.": ["tokyo", "beijing", "delhi", "new delhi", "pyongyang"],
  "Name an African capital city.": ["cairo", "nairobi", "pretoria", "accra"],
  "Name a South American capital city.": ["buenos aires", "lima", "santiago"],
  "Name a city in Italy.": ["rome", "milan", "venice", "bologna"],
  "Name a city in France.": ["paris", "lyon", "marseille"],
  "Name a city in Spain.": ["madrid", "barcelona", "seville"],
  "Name a city in Germany.": ["berlin", "munich", "hamburg"],
  "Name a city in Japan.": ["tokyo", "kyoto", "osaka"],
  "Name a river.": ["nile", "amazon", "thames", "river nile"],
  "Name a mountain.": ["everest", "mount everest", "kilimanjaro", "matterhorn"],
  "Name an island.": ["sicily", "bali", "hawaii", "madagascar", "iceland"],
  "Name a sea or ocean.": ["atlantic", "pacific", "mediterranean", "north sea"],
  "Name a desert.": ["sahara", "gobi", "kalahari"],
  "Name a city in the United States.": ["new york", "chicago", "los angeles", "new york city"],
  "Name a city in the United Kingdom.": ["london", "manchester", "birmingham"],
  "Name a lake.": ["victoria", "baikal", "tahoe", "lake victoria"],
  "Name a film that won Best Picture.": ["titanic", "godfather", "the godfather", "parasite"],
  "Name a film that won Best Animated Feature.": ["shrek", "frozen", "toy story 3"],
  "Name a film that won Best International Feature.": ["parasite", "cinema paradiso", "life is beautiful"],
  "Name a film that won Best Visual Effects.": ["star wars", "titanic", "inception"],
  "Name a film with an Oscar-winning song.": ["titanic", "frozen", "la la land"],
  "Name a film that won Best Original Screenplay.": ["pulp fiction", "good will hunting", "juno"]
};
for (const text of Object.keys(COMMON)) {
  const q = get(text);
  for (const word of COMMON[text]) if (!scores(q, word)) fail1(q.q + " refuses common answer " + word);
}
for (const x of ["grey", "gray", "yogurt", "yoghurt", "doughnut", "donut", "aluminium", "aluminum", "chilli", "chili", "aubergine", "eggplant", "courgette", "zucchini"]) {
  let seen = false;
  for (const q of ALL) if (Object.prototype.hasOwnProperty.call(q.answers, x)) seen = true;
  if (!seen) fail1("missing spelling variant " + x);
}
for (const x of ["the godfather", "united states of america", "new delhi", "mount everest", "lake victoria", "river nile", "new york city", "united kingdom"]) {
  let seen = false;
  for (const q of ALL) if (scores(q, x)) seen = true;
  if (!seen) fail1("missing full form " + x);
}
for (const [text, one, two] of [
  ["Name a colour.", "grey", "gray"],
  ["Name a breakfast food.", "yogurt", "yoghurt"],
  ["Name a breakfast food.", "doughnut", "donut"],
  ["Name a metal.", "aluminium", "aluminum"],
  ["Name a pizza topping.", "chilli", "chili"],
  ["Name a vegetable.", "aubergine", "eggplant"],
  ["Name a vegetable.", "courgette", "zucchini"]
]) {
  const q = get(text);
  if (!scores(q, one) || !scores(q, two)) fail1(q.q + " needs both spellings: " + one + " / " + two);
}
for (const [text, from, to] of [
  ["Name a vegetable.", "carrot", "carrots"],
  ["Name a vegetable.", "tomato", "tomatoes"],
  ["Name a dog breed.", "pug", "pugs"],
  ["Name a hat.", "cap", "caps"],
  ["Name a piece of furniture.", "shelf", "shelves"],
  ["Name an insect.", "ant", "ants"],
  ["Name a fruit.", "berry", "berries"]
]) {
  const q = get(text);
  if (!scores(q, from) || !scores(q, to)) fail1(q.q + " needs singular and plural: " + from + " / " + to);
}

/* ---------- 3. wrong answers that must be refused ---------- */

const STOP = new Set(["name", "answers", "answer", "something", "people", "person", "thing", "things", "which", "their", "there", "these", "those", "other", "where", "when", "what", "with", "from", "that", "this", "have", "your", "about", "into", "like", "just", "also", "only", "will", "would", "could", "should", "than", "then", "them", "they", "most", "many", "much", "some", "any", "all", "one", "two", "you", "the", "and", "for", "not", "but", "can", "its", "it's", "know", "play", "played", "kind", "type", "word", "words"]);
for (const q of ALL) {
  const wrong = ["", "   ", "the", "zzzz"];
  const text = q.q;
  if (!/^Name a colour/.test(text)) wrong.push("blue");
  if (!/^Name a piece of furniture/.test(text)) wrong.push("couch");
  if (!/France|European capital/.test(text)) wrong.push("paris");
  if (/^Name a colour/.test(text)) wrong.push("cabbage");
  if (/^Name a piece of furniture/.test(text)) wrong.push("banana");
  if (/^Name a country in/.test(text)) { wrong.push("paris"); if (!/Africa/.test(text)) wrong.push("kenya"); }
  if (/capital city/.test(text)) {
    wrong.push("france");
    if (!/European capital/.test(text)) wrong.push("paris");
  }
  if (/^Name a city in Italy/.test(text)) wrong.push("paris", "france");
  if (/^Name a city in France/.test(text)) wrong.push("berlin", "france");
  if (/^Name a city in (Spain|Germany|Japan|the United States|the United Kingdom)/.test(text)) wrong.push("paris", "france");
  if (/US state/.test(text)) wrong.push("paris", "london");
  if (/^Name a river/.test(text)) wrong.push("paris", "everest", "mount nile", "lake nile");
  if (/^Name a mountain/.test(text)) wrong.push("paris", "nile", "lake everest");
  if (/^Name (an island|a sea or ocean|a desert|a lake)/.test(text)) wrong.push("paris", "france");
  if (/^Name a lake/.test(text)) wrong.push("river victoria");
  if (/^Name a film/.test(text)) wrong.push("jaws");
  const hintWord = (q.hint.toLowerCase().match(/[a-z]{4,}/g) || []).find(w => !STOP.has(w) && norm(w) !== "");
  if (hintWord) wrong.push(hintWord);
  const keys = Object.keys(q.answers);
  const longKey = keys.find(k => k.length >= 5) || keys[0];
  wrong.push("x" + longKey.slice(1));
  const cut = longKey.slice(0, -1);
  if (longKey.length >= 5 && !scores(q, cut)) wrong.push(cut);
  for (const w of wrong) {
    if (!w) { if (scores(q, w)) fail1(q.q + " accepts a blank"); continue; }
    if (scores(q, w) && !(w === hintWord)) fail1(q.q + " accepts wrong answer: " + w);
    if (w === hintWord && scores(q, w)) fail1(q.q + " accepts a word from its hint: " + w);
  }
  for (const key of keys) {
    if (key.length <= 3 && (scores(q, key + "x") || scores(q, "x" + key))) fail1(q.q + " accepts an extension of short answer " + key);
    if (key.length <= 2 && scores(q, key + "s")) fail1(q.q + " accepts a made-up plural of short answer " + key);
  }
}

/* ---------- 4. the 24-day table ---------- */

const conflicts = (x, y) => {
  for (const k of Object.keys(x.answers)) if (tierFor(y, k)) return k;
  for (const k of Object.keys(y.answers)) if (tierFor(x, k)) return k;
  return null;
};
if (!Array.isArray(ROTATION) || ROTATION.length !== 24) fail1("the table must have 24 days");
else if (new Set(ROTATION.map(row => row.join(","))).size !== 24) fail1("the table repeats a day inside 24");
else {
  const ca = new Array(32).fill(0), cb = new Array(24).fill(0), cc = new Array(6).fill(0);
  ROTATION.forEach((row, d) => {
    if (!Array.isArray(row) || row.length !== 7) { fail1("table day " + d + " does not have 7 entries"); return; }
    if (new Set(row.slice(0, 4)).size !== 4) fail1("table day " + d + " repeats a plain question");
    if (row.slice(0, 4).some(i => i < 0 || i >= 32)) fail1("table day " + d + " has a bad plain index");
    if (row[4] === row[5]) fail1("table day " + d + " repeats a place question");
    if (row[4] < 0 || row[4] >= 24 || row[5] < 0 || row[5] >= 24) fail1("table day " + d + " has a bad place index");
    if (row[6] < 0 || row[6] >= 6) fail1("table day " + d + " has a bad award index");
    for (const i of row.slice(0, 4)) ca[i] += 1;
    cb[row[4]] += 1; cb[row[5]] += 1; cc[row[6]] += 1;
    const set = row.slice(0, 4).map(i => A[i]).concat([B[row[4]], B[row[5]], C[row[6]]]);
    for (let i = 0; i < set.length; i += 1) for (let j = i + 1; j < set.length; j += 1) {
      const hit = conflicts(set[i], set[j]);
      if (hit) fail1("table day " + d + " shares the answer " + hit + " between " + set[i].q + " and " + set[j].q);
    }
    if (SUBJECT(B[row[4]]) === SUBJECT(B[row[5]])) fail1("table day " + d + " repeats the place subject " + SUBJECT(B[row[4]]));
  });
  ca.forEach((n, i) => { if (n !== 3) fail1("table plain " + i + " appears " + n + " times, expected 3"); });
  cb.forEach((n, i) => { if (n !== 2) fail1("table place " + i + " appears " + n + " times, expected 2"); });
  cc.forEach((n, i) => { if (n !== 4) fail1("table award " + i + " appears " + n + " times, expected 4"); });
  for (let b = 0; b < 3; b += 1) {
    const seen = new Set();
    for (let d = b * 8; d < b * 8 + 8; d += 1) ROTATION[d].slice(0, 4).forEach(i => seen.add(i));
    if (seen.size !== 32) fail1("plain block " + b + " does not cover all 32 questions");
  }
  for (let b = 0; b < 2; b += 1) {
    const seen = new Set();
    for (let d = b * 12; d < b * 12 + 12; d += 1) { seen.add(ROTATION[d][4]); seen.add(ROTATION[d][5]); }
    if (seen.size !== 24) fail1("place block " + b + " does not cover all 24 questions");
  }
  for (let b = 0; b < 4; b += 1) {
    const seen = new Set();
    for (let d = b * 6; d < b * 6 + 6; d += 1) seen.add(ROTATION[d][6]);
    if (seen.size !== 6) fail1("award block " + b + " does not cover all 6 questions");
  }
}

/* ---------- 5. 60 days of play ---------- */

const ease = q => Object.values(q.answers).filter(t => t === "grit" || t === "shale").length;
const seenOn = new Map(ALL.map(q => [q, []]));
const easeSums = [];
const firstSets = [];
for (let i = 0; i < 60; i += 1) {
  const date = dayStr(i);
  const set = buildQuestions(date);
  if (set.length !== 7) fail1(date + " has " + set.length + " questions");
  for (const q of set) if (seenOn.has(q)) seenOn.get(q).push(i);
  if (new Set(set.map(q => q.q)).size !== 7) fail1(date + " repeats a question");
  const kinds = set.map(q => POOL.get(q)).join("");
  if (kinds !== "aaaabbc") fail1(date + " has the mix " + kinds);
  for (let x = 0; x < set.length; x += 1) for (let y = x + 1; y < set.length; y += 1) {
    const hit = conflicts(set[x], set[y]);
    if (hit) fail1(date + " shares the answer " + hit + " between " + set[x].q + " and " + set[y].q);
  }
  const bs = set.filter(q => POOL.get(q) === "b");
  if (bs.length === 2 && SUBJECT(bs[0]) === SUBJECT(bs[1])) fail1(date + " repeats the place subject " + SUBJECT(bs[0]));
  easeSums.push(set.reduce((n, q) => n + ease(q), 0));
  if (i < 7) firstSets.push(set.map(q => q.q).sort().join("|"));
}
if (new Set(firstSets).size !== 7) fail1("seven fake days do not give seven different sets");
for (const [q, days] of seenOn) {
  const pool = POOL.get(q);
  const gap = pool === "a" ? 8 : pool === "b" ? 12 : 6;
  if (!days.length) { fail1(q.q + " never appears in 60 days"); continue; }
  for (let i = 1; i < days.length; i += 1) {
    const delta = days[i] - days[i - 1];
    if (delta !== gap) fail1(q.q + " has a " + delta + "-day gap, expected " + gap);
  }
}
const maxDepth = 7 * Math.max(...Object.values(TIERS).map(t => t.points)) * METRES_PER_POINT;
if (maxDepth !== 7000) fail1("max depth is " + maxDepth + ", expected 7000");
const easeMin = Math.min(...easeSums), easeMax = Math.max(...easeSums);
if (easeMax - easeMin > 6) fail1("day ease spread is " + (easeMax - easeMin) + " (" + easeMin + " to " + easeMax + ")");

/* ---------- 6. optional day listing ---------- */

if (showDays) {
  console.log("Day        Questions (each offers 10/15/30/60/85/100)                              Ease");
  for (let i = 0; i < Math.min(showDays, 60); i += 1) {
    const set = buildQuestions(dayStr(i));
    console.log(dayStr(i) + "  " + set.map(q => q.q).join(" | ") + "  " + easeSums[i] + "  max 700");
  }
}

/* ---------- report ---------- */

const ms = Date.now() - T0;
if (fail.length) {
  console.log("FAIL " + fail.length + " check" + (fail.length === 1 ? "" : "s") + " in " + ms + " ms");
  for (const f of fail) console.log(" - " + f);
  process.exit(1);
}
console.log("PASS " + ALL.length + " questions, " + answerCount + " answers, table 24 days, 60 days clean, ease " + easeMin + "-" + easeMax + ", 7000 m, " + ms + " ms");
