#!/usr/bin/env node
/* Split the readable source into the fast shell and the background bank. */
const fs = require("fs");
const path = require("path");
const root = __dirname;
const src = fs.readFileSync(path.join(root, "src-readable.js"), "utf8");

function arrayAt(start) {
  let d = 0;
  for (let i = start; i < src.length; i += 1) {
    if (src[i] === "[") d += 1;
    else if (src[i] === "]") { d -= 1; if (!d) return src.slice(start, i + 1); }
  }
  throw new Error("unclosed array");
}

const bankStart = src.indexOf("/* Compact bank:");
const bankAssign = src.indexOf("window.QUIRK =", bankStart);
const bankEnd = src.indexOf(";", bankAssign) + 1;
if (bankStart < 0 || bankAssign < 0 || bankEnd <= 0) throw new Error("bank block missing");
const bankInner = src.slice(bankStart, bankAssign).trimEnd();

const rotMatch = /var ROTATION\s*=\s*\[/.exec(src);
if (!rotMatch) throw new Error("rotation table missing");
const rotation = arrayAt(rotMatch.index + rotMatch[0].indexOf("["));
const rotationData = eval("(" + rotation + ")");

function objectAt(text, start) {
  let d = 0;
  for (let i = start; i < text.length; i += 1) {
    if (text[i] === "{") d += 1;
    else if (text[i] === "}") { d -= 1; if (!d) return text.slice(start, i + 1); }
  }
  throw new Error("unclosed bank object");
}
const bankObjStart = bankInner.indexOf("{", bankInner.indexOf("var BANK"));
const bankData = eval("(" + objectAt(bankInner, bankObjStart) + ")");
const allRows = bankData.a.concat(bankData.b, bankData.c);
const hintCounts = new Map();
for (const row of allRows) hintCounts.set(row[1], (hintCounts.get(row[1]) || 0) + 1);
const hints = Array.from(hintCounts.keys()).filter(h => hintCounts.get(h) > 1).sort();
const hintIndex = new Map(hints.map((h, i) => [h, i]));
for (const pool of ["a", "b", "c"]) {
  bankData[pool] = bankData[pool].map(row => {
    const next = row.slice();
    if (hintIndex.has(next[1])) next[1] = hintIndex.get(next[1]);
    return next;
  });
}
const makeBankText = bankInner.slice(0, bankInner.indexOf("var BANK")).trimEnd()
  .replace("hint: row[1]", "hint: typeof row[1] === \"number\" ? HINTS[row[1]] : row[1]");
const table = rotationData.map(row => row.map(n => n.toString(36).padStart(2, "0")).join("")).join("");
const unpack = "function unpack(s) { var out = [], i, j, row; for (i = 0; i < 120; i += 1) { row = []; for (j = 0; j < 7; j += 1) { row.push(parseInt(s.substr((i * 7 + j) * 2, 2), 36)); } out.push(row); } return out; }";
const bankSource = [
  "(function () {",
  makeBankText,
  "var HINTS = " + JSON.stringify(hints) + ";",
  "var BANK = " + JSON.stringify(bankData) + ";",
  "var ROTATION = unpack(" + JSON.stringify(table) + ");",
  unpack,
  "window.QUIRK = { pools: { a: makeBank(BANK.a), b: makeBank(BANK.b), c: makeBank(BANK.c) }, rotation: ROTATION };",
  "})();"
].join("\n");

const appSource = src.slice(0, bankStart) + src.slice(bankEnd);
const appRotMatch = /var ROTATION\s*=\s*\[/.exec(appSource);
if (!appRotMatch) throw new Error("rotation table missing from app");
const appRotStart = appRotMatch.index + appRotMatch[0].indexOf("[");
const appRotEnd = appRotStart + arrayAtFrom(appSource, appRotStart).length;
function arrayAtFrom(text, start) {
  let d = 0;
  for (let i = start; i < text.length; i += 1) {
    if (text[i] === "[") d += 1;
    else if (text[i] === "]") { d -= 1; if (!d) return text.slice(start, i + 1); }
  }
  throw new Error("unclosed app array");
}
const app = appSource.slice(0, appRotStart) + "[]" + appSource.slice(appRotEnd);

fs.mkdirSync(path.join(root, "tmp"), { recursive: true });
fs.writeFileSync(path.join(root, "tmp", "bank-src.js"), bankSource);
fs.writeFileSync(path.join(root, "tmp", "app-src.js"), app);
console.log("bank source", Buffer.byteLength(bankSource), "app source", Buffer.byteLength(app));
