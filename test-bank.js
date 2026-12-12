#!/usr/bin/env node
/* QUIRK bank check. Runs the whole bank through the real matcher, checks the
   daily table and 120 days of rotation, and prints PASS or FAIL.
   Usage: node test-bank.js [src-readable.js] [--days 30]
   The readable source is the source of truth. app.js is minified and cannot be
   read by name here. */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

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
  return arrayAtIn(src, start);
}
function arrayAtIn(text, start) {
  let d = 0;
  for (let i = start; i < text.length; i += 1) {
    if (text[i] === "[") d += 1;
    else if (text[i] === "]") { d -= 1; if (d === 0) return text.slice(start, i + 1); }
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

const bankMatch = src.match(/var BANK\s*=\s*\{/);
if (!bankMatch) { console.error("FAIL: no BANK in " + srcPath); process.exit(1); }
const BANK = eval("(" + objectAt(bankMatch.index + bankMatch[0].indexOf("{")) + ")");
eval(grab("makeBank"));
const DATA = { pools: { a: makeBank(BANK.a), b: makeBank(BANK.b), c: makeBank(BANK.c) } };
const bootFrom = src.indexOf("/* Compact bank:");
const bootAt = src.indexOf("window.QUIRK = { pools", bootFrom);
if (bootFrom < 0 || bootAt < 0) fail1("compact bank boot block is missing");
else {
  const bootCode = src.slice(bootFrom, src.indexOf(";", bootAt) + 1);
  try {
    const sandbox = { window: {} };
    vm.runInNewContext(bootCode, sandbox);
    const booted = sandbox.window.QUIRK;
    if (!booted || !booted.pools || booted.pools.a.length !== 160 || booted.pools.b.length !== 80 || booted.pools.c.length !== 40) {
      fail1("compact bank does not boot into 280 questions");
    }
  } catch (error) {
    fail1("compact bank boot fails: " + error.message);
  }
}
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
  if (/var BANK\s*=\s*\{/.test(appSrc)) fail1("app.js still contains the bank; rebuild it split");
}
const bankPath = path.join(path.dirname(srcPath), "bank.js");
let bankBooted = null;
if (!fs.existsSync(bankPath)) fail1("bank.js is missing");
else {
  const bankSrc = fs.readFileSync(bankPath, "utf8");
  try {
    const sandbox = { window: {} };
    vm.runInNewContext(bankSrc, sandbox);
    bankBooted = sandbox.window.QUIRK;
    if (!bankBooted || !bankBooted.pools) fail1("bank.js does not boot");
    else if (JSON.stringify(bankBooted.pools) !== JSON.stringify(DATA.pools)) fail1("bank.js bank is stale; rebuild bank.js");
  } catch (error) {
    fail1("bank.js does not boot: " + error.message);
  }
}
const rotMatch = src.match(/var ROTATION\s*=\s*\[/);
const ROTATION = rotMatch ? eval(arrayAt(rotMatch.index + rotMatch[0].indexOf("["))) : null;
if (!ROTATION) { console.error("FAIL: no ROTATION table"); process.exit(1); }
if (bankBooted && JSON.stringify(bankBooted.rotation) !== JSON.stringify(ROTATION)) fail1("bank.js table is stale; rebuild bank.js");

const versionDir = path.dirname(srcPath);
const appSrc = fs.readFileSync(appPath, "utf8");
const indexSrc = fs.readFileSync(path.join(versionDir, "index.html"), "utf8");
const swSrc = fs.readFileSync(path.join(versionDir, "sw.js"), "utf8");
const versionHit = (text, re) => (text.match(re) || [])[1] || null;
const versions = {
  source: versionHit(src, /BANK_URL = "\.\/bank\.js\?v=(\d+)"/),
  app: versionHit(appSrc, /bank\.js\?v=(\d+)/),
  indexApp: versionHit(indexSrc, /app\.js\?v=(\d+)/),
  indexBank: versionHit(indexSrc, /bank\.js\?v=(\d+)/),
  swCache: versionHit(swSrc, /CACHE = "quirk-v(\d+)"/),
  swApp: versionHit(swSrc, /app\.js\?v=(\d+)/),
  swBank: versionHit(swSrc, /bank\.js\?v=(\d+)/)
};
if (Object.values(versions).some(v => !v) || new Set(Object.values(versions)).size !== 1) {
  fail1("version mismatch: " + JSON.stringify(versions));
}
eval([grab("norm"), grab("numberVocab"), grab("parseNumbers"), grab("canonNumbers"), grab("wordsForNumber"), grab("compact"), grab("isLetter"), grab("keyForms"), grab("pluralForms"), grab("knownAnswers"), grab("isKnownAnswer"), grab("oneEdit"), grab("typoEntries"), grab("typoFor"), grab("lookup"), grab("stem"), grab("headsFor"), grab("tierFor"), grab("mod"), grab("dayKey"), grab("dayNumber"), grab("buildQuestions")].join("\n"));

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

if (A.length !== 160) fail1("pool a is " + A.length + ", expected 160");
if (B.length !== 80) fail1("pool b is " + B.length + ", expected 80");
if (C.length !== 40) fail1("pool c is " + C.length + ", expected 40");
let answerCount = 0;
const questionTexts = new Set();
const answerSets = new Map();
for (const q of ALL) {
  const keys = Object.keys(q.answers);
  answerCount += keys.length;
  if (questionTexts.has(q.q)) fail1("repeats the question " + q.q);
  questionTexts.add(q.q);
  const answerSig = keys.slice().sort().join("|");
  if (answerSets.has(answerSig)) fail1(q.q + " has the same answer set as " + answerSets.get(answerSig));
  answerSets.set(answerSig, q.q);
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
for (const q of ALL) {
  const easy = Object.keys(q.answers).find(k => q.answers[k] === "grit");
  if (!easy) fail1(q.q + " has no grit answer");
  else if (!scores(q, easy)) fail1(q.q + " refuses its own common answer " + easy);
}
for (const [text, words] of Object.entries({
  "Name a bread.": ["whole wheat", "whole wheat bread"],
  "Name a crisp flavour.": ["worcestershire sauce", "worcestershire", "chili"],
  "Name a US president.": ["jfk"],
  "Name a football team.": ["dallas cowboys"],
  "Name a film that won Best Director.": ["forrest gump", "schindler s list", "braveheart"],
  "Name a film that won Best Actress.": ["erin brockovich"],
  "Name a fast food chain.": ["mcdonald s"],
  "Name a city or town in China.": ["xi an", "hong kong"],
  "Name a city or town in Russia.": ["st petersburg"],
  "Name a city or town in Canada.": ["quebec"],
  "Name a weapon.": ["bow"],
  "Name a film that won Best Original Score.": ["et"],
  "Name a beach or beach resort.": ["maya bay", "seven mile beach", "bondi", "waikiki"]
})) {
  const q = get(text);
  for (const word of words) if (!scores(q, word)) fail1(q.q + " refuses common answer " + word);
}
for (const [text, words] of Object.entries({
  "Name a film that won Best Director.": ["chicago", "gladiator"],
  "Name a film that won Best Actress.": ["gravity"],
  "Name a capital city in Oceania.": ["koror"],
  "Name a city or town in Greece.": ["santorini"],
  "Name a beach or beach resort.": ["phi phi", "palawan"]
})) {
  const q = get(text);
  for (const word of words) if (scores(q, word)) fail1(q.q + " accepts wrong answer " + word);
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

/* ---------- 2b. number words and one-letter typos ---------- */

const NUMBER_CASES = [
  ["Name a board game.", "7 wonders", "seven wonders"],
  ["Name a board game.", "9 men s morris", "nine men s morris"],
  ["Name a board game.", "9 mens morris", "nine mens morris"],
  ["Name a soft drink.", "7 up", "seven up"],
  ["Name a film that won Best Picture.", "12 years a slave", "twelve years a slave"],
  ["Name a film that won Best Animated Feature.", "toy story 3", "toy story three"],
  ["Name a film that won Best Animated Feature.", "toy story 4", "toy story four"],
  ["Name a film that won Best Animated Feature.", "big hero 6", "big hero six"],
  ["Name a film that won Best Visual Effects.", "1917", "nineteen seventeen"],
  ["Name a film that won Best Visual Effects.", "1917", "one thousand nine hundred seventeen"],
  ["Name a film that won Best Visual Effects.", "blade runner 2049", "blade runner twenty forty nine"],
  ["Name a film that won Best Visual Effects.", "blade runner 2049", "blade runner two thousand forty nine"],
  ["Name a film that won Best Visual Effects.", "spider man 2", "spider man two"],
  ["Name a film that won Best Visual Effects.", "terminator 2", "terminator two"],
  ["Name a film that won Best Visual Effects.", "dune part 2", "dune part two"],
  ["Name a film with an Oscar-winning song.", "8 mile", "eight mile"],
  ["Name a video game.", "the witcher 3", "the witcher three"],
  ["Name a video game.", "red dead redemption 2", "red dead redemption two"],
  ["Name a book.", "1984", "nineteen eighty four"],
  ["Name a film that won Best Cinematography.", "1917", "nineteen seventeen"]
];
for (const [text, digit, word] of NUMBER_CASES) {
  const q = get(text);
  if (!scores(q, digit)) fail1(q.q + " refuses digit form " + digit);
  if (!scores(q, word)) fail1(q.q + " refuses word form " + word);
}

const ALPHA = "abcdefghijklmnopqrstuvwxyz";
const allKnown = knownAnswers();
const knownText = s => !!(allKnown[s] || allKnown[canonNumbers(s)]);
const knownCompact = new Set();
for (const q of ALL) for (const k of Object.keys(q.answers)) knownCompact.add(compact(k));

function findMutation(key, type, own) {
  const chars = Array.from(key);
  const spots = [];
  chars.forEach((ch, i) => { if (/[a-z]/.test(ch)) spots.push(i); });
  const out = [];
  if (type === "sub") {
    for (const pos of spots) for (const ch of ALPHA) if (ch !== chars[pos]) out.push(chars.slice(0, pos).join("") + ch + chars.slice(pos + 1).join(""));
  } else if (type === "del") {
    for (const pos of spots) out.push(chars.slice(0, pos).join("") + chars.slice(pos + 1).join(""));
  } else if (type === "ins") {
    for (let pos = 0; pos <= chars.length; pos += 1) for (const ch of ALPHA) out.push(chars.slice(0, pos).join("") + ch + chars.slice(pos).join(""));
  } else if (type === "swap") {
    for (let pos = 0; pos + 1 < chars.length; pos += 1) {
      if (/[a-z]/.test(chars[pos]) && /[a-z]/.test(chars[pos + 1]) && chars[pos] !== chars[pos + 1]) {
        out.push(chars.slice(0, pos).join("") + chars[pos + 1] + chars[pos] + chars.slice(pos + 2).join(""));
      }
    }
  }
  for (const cand of out) {
    if (cand === key || cand.length < 2 || knownCompact.has(cand) || knownText(cand)) continue;
    let ambiguous = false;
    for (const other of own) {
      if (other !== key && compact(other).length >= 5 && oneEdit(compact(other), cand)) { ambiguous = true; break; }
    }
    if (!ambiguous) return cand;
  }
  return null;
}

const typoTypes = ["sub", "del", "ins", "swap"];
const usedTypes = new Set();
let typoCount = 0;
ALL.forEach((q, qi) => {
  const own = Object.keys(q.answers);
  const usable = own.filter(k => compact(k).length >= 5 && /[a-z]/.test(k));
  const picked = usable.slice(0, 3);
  if (picked.length < 3) fail1(q.q + " has fewer than 3 long keys for typo probes");
  picked.forEach((key, j) => {
    let type = typoTypes[(qi + j) % 4];
    let mut = findMutation(key, type, own);
    if (!mut) {
      for (const t of typoTypes) {
        if (t === type) continue;
        mut = findMutation(key, t, own);
        if (mut) { type = t; break; }
      }
    }
    if (!mut) { fail1(q.q + " could not build a typo for " + key); return; }
    const hit = tierFor(q, mut);
    if (tierFor(q, mut, true)) fail1(q.q + " typo probe was already ordinary: " + mut);
    else if (!hit || hit.id !== q.answers[key]) fail1(q.q + " scores the one-letter typo " + mut + " as " + (hit ? hit.id : "nothing") + ", expected " + q.answers[key]);
    else { typoCount += 1; usedTypes.add(type); }
  });
});
if (usedTypes.size !== 4) fail1("typo probes do not cover all four edits");
for (const [text, word] of [["Name a musical instrument.", "guitxz"], ["Name a kitchen utensil.", "spxxn"]]) {
  const q = get(text);
  if (scores(q, word)) fail1(q.q + " accepts a two-edit wrong answer: " + word);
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
  if (/^Name a film/.test(text)) wrong.push("home alone");
  const hintWord = (q.hint.toLowerCase().match(/[a-z]{4,}/g) || []).find(w => !STOP.has(w) && norm(w) !== "");
  if (hintWord) wrong.push(hintWord);
  const keys = Object.keys(q.answers);
  for (const w of wrong) {
    if (!w) { if (scores(q, w)) fail1(q.q + " accepts a blank"); continue; }
    if (scores(q, w) && !(w === hintWord)) fail1(q.q + " accepts wrong answer: " + w);
    if (w === hintWord && scores(q, w)) fail1(q.q + " accepts a word from its hint: " + w);
  }
  for (const key of keys) {
    if (key.length <= 3 && (scores(q, key + "x") || scores(q, "x" + key))) fail1(q.q + " accepts an extension of short answer " + key);
    if (key.length <= 2 && scores(q, key + "s")) fail1(q.q + " accepts a made-up plural of short answer " + key);
    const short = compact(key);
    if (short.length <= 3 && short.length >= 2 && /[a-z]/.test(short[0]) && /[a-z]/.test(short[1]) && short[0] !== short[1]) {
      const swapped = short[1] + short[0] + short.slice(2);
      if (scores(q, swapped)) fail1(q.q + " accepts a swapped short answer " + swapped + " for " + key);
    }
    if (short.length <= 3 && /[a-z]/.test(short[0])) {
      const sub = (short[0] === "a" ? "b" : "a") + short.slice(1);
      if (scores(q, sub)) fail1(q.q + " accepts a one-letter short answer " + sub + " for " + key);
    }
  }
}

/* ---------- 3b. cross-question words, including a one-edit near miss ---------- */

let crossCount = 0;
let nearCross = 0;
ALL.forEach((q, qi) => {
  const own = Object.keys(q.answers);
  const ownSet = new Set(own);
  const ownCanon = new Set(own.map(canonNumbers));
  const others = ALL.filter(x => x !== q);
  for (let s = 0; s < 3; s += 1) {
    const other = others[(qi * 7 + s * 11) % others.length];
    const keys = Object.keys(other.answers);
    const word = keys[(qi * 3 + s) % keys.length];
    if (ownSet.has(word) || ownCanon.has(canonNumbers(word))) continue;
    if (tierFor(q, word, true)) continue;
    crossCount += 1;
    if (scores(q, word)) fail1(q.q + " accepts the cross-question word " + word + " from " + other.q);
  }
  let found = false;
  for (const other of others) {
    if (found) break;
    for (const word of Object.keys(other.answers)) {
      if (ownSet.has(word) || ownCanon.has(canonNumbers(word))) continue;
      const w = compact(word);
      if (w.length < 4) continue;
      for (const key of own) {
        if (compact(key).length < 5) continue;
        if (oneEdit(compact(key), w)) {
          if (tierFor(q, word, true)) break;
          nearCross += 1;
          if (scores(q, word)) fail1(q.q + " accepts the near-miss answer " + word + " from " + other.q);
          found = true;
          break;
        }
      }
      if (found) break;
    }
  }
});

const CROSS_NORMAL = [
  ["Name a gemstone.", "pears", "Name a fruit."],
  ["Name a flower.", "pans", "Name a kitchen utensil."],
  ["Name a tool.", "clams", "Name a sea creature."],
  ["Name a kind of music.", "clues", "Name a board game."],
  ["Name a sport.", "arts", "Name a school subject."],
  ["Name a fruit.", "derries", "Name a city in the United Kingdom."]
];
for (const [text, word, otherText] of CROSS_NORMAL) {
  const q = get(text);
  const other = get(otherText);
  if (!tierFor(other, word, true)) fail1(other.q + " does not normally accept the cross form " + word);
  if (tierFor(q, word)) fail1(q.q + " accepts the cross normal form " + word + " from " + other.q);
}

/* Every normal form (plural, place head, leading "the" or number form) is
   also a word from another question. A one-edit typo must not take it. */
const NORMAL_FORMS = new Set();
const normalByQ = new Map();
for (const q of ALL) {
  const set = new Set();
  const heads = headsFor(q);
  for (const key of Object.keys(q.answers)) {
    const forms = new Set([key, ...keyForms(key), ...pluralForms(key)]);
    for (const h of heads) forms.add(h + key);
    for (const f of forms) {
      const vars = [f];
      if (f.slice(0, 4) === "the ") vars.push(f.slice(4));
      else vars.push("the " + f);
      for (const v of vars) {
        if (!tierFor(q, v, true)) continue;
        set.add(v);
        NORMAL_FORMS.add(v);
      }
    }
  }
  normalByQ.set(q, set);
}
let normalCross = 0;
const normalList = Array.from(NORMAL_FORMS).map(f => ({ f, c: compact(f) }));
for (const q of ALL) {
  const buckets = new Map();
  for (const key of Object.keys(q.answers)) {
    const c = compact(key);
    if (c.length < 5) continue;
    if (!buckets.has(c.length)) buckets.set(c.length, []);
    buckets.get(c.length).push(c);
  }
  for (const { f, c } of normalList) {
    if (normalByQ.get(q).has(f)) continue;
    const near = (buckets.get(c.length - 1) || []).concat(buckets.get(c.length) || [], buckets.get(c.length + 1) || []);
    if (!near.some(k => oneEdit(k, c))) continue;
    if (tierFor(q, f, true)) continue;
    normalCross += 1;
    if (scores(q, f)) fail1(q.q + " accepts the one-edit cross form " + f);
  }
}

/* ---------- 4. the 120-day table ---------- */

const conflicts = (x, y) => {
  for (const k of Object.keys(x.answers)) if (tierFor(y, k)) return k;
  for (const k of Object.keys(y.answers)) if (tierFor(x, k)) return k;
  return null;
};
if (!Array.isArray(ROTATION) || ROTATION.length !== 120) fail1("the table must have 120 days");
else if (new Set(ROTATION.map(row => row.join(","))).size !== 120) fail1("the table repeats a day inside 120");
else {
  const ca = new Array(A.length).fill(0), cb = new Array(B.length).fill(0), cc = new Array(C.length).fill(0);
  ROTATION.forEach((row, d) => {
    if (!Array.isArray(row) || row.length !== 7) { fail1("table day " + d + " does not have 7 entries"); return; }
    if (new Set(row.slice(0, 4)).size !== 4) fail1("table day " + d + " repeats a plain question");
    if (row.slice(0, 4).some(i => i < 0 || i >= A.length)) fail1("table day " + d + " has a bad plain index");
    if (row[4] === row[5]) fail1("table day " + d + " repeats a place question");
    if (row[4] < 0 || row[4] >= B.length || row[5] < 0 || row[5] >= B.length) fail1("table day " + d + " has a bad place index");
    if (row[6] < 0 || row[6] >= C.length) fail1("table day " + d + " has a bad award index");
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
  cb.forEach((n, i) => { if (n !== 3) fail1("table place " + i + " appears " + n + " times, expected 3"); });
  cc.forEach((n, i) => { if (n !== 3) fail1("table award " + i + " appears " + n + " times, expected 3"); });
  const setSigs = new Set();
  for (const row of ROTATION) {
    const sig = row.slice().sort((x, y) => x - y).join(",");
    if (setSigs.has(sig)) fail1("table repeats a daily set");
    setSigs.add(sig);
  }
}

/* ---------- 5. 120 days of play ---------- */

const ease = q => Object.values(q.answers).filter(t => t === "grit" || t === "shale").length;
const seenOn = new Map(ALL.map(q => [q, []]));
const easeSums = [];
const firstSets = [];
for (let i = 0; i < 120; i += 1) {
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
  if (!days.length) { fail1(q.q + " never appears in 120 days"); continue; }
  if (days.length !== 3) fail1(q.q + " appears " + days.length + " times, expected 3");
  for (let i = 1; i < days.length; i += 1) {
    const delta = days[i] - days[i - 1];
    if (delta < 30) fail1(q.q + " has a " + delta + "-day gap, expected at least 30");
  }
}
const maxDepth = 7 * Math.max(...Object.values(TIERS).map(t => t.points)) * METRES_PER_POINT;
if (maxDepth !== 7000) fail1("max depth is " + maxDepth + ", expected 7000");
const easeMin = Math.min(...easeSums), easeMax = Math.max(...easeSums);
if (easeMin < 90 || easeMax > 100) fail1("day ease range is " + easeMin + " to " + easeMax + ", expected 90 to 100");
if (easeMax - easeMin > 6) fail1("day ease spread is " + (easeMax - easeMin) + " (" + easeMin + " to " + easeMax + ")");

/* ---------- 6. optional day listing ---------- */

if (showDays) {
  console.log("Day        Questions (each offers 10/15/30/60/85/100)                              Ease");
  for (let i = 0; i < Math.min(showDays, 120); i += 1) {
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
console.log("PASS " + ALL.length + " questions, " + answerCount + " answers, " + typoCount + " typos, " + crossCount + " cross words, " + nearCross + " near misses, " + normalCross + " normal cross forms, table 120 days, 120 days clean, ease " + easeMin + "-" + easeMax + ", 7000 m, " + ms + " ms");
