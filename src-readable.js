try {
window.Art = (function () {
  "use strict";

  var MAX_DEPTH = 7000;
  var PX_PER_M = 0.75;       /* one metre is three quarters of an art pixel */
  var WORLD_H = 6900;        /* 7,000 m of dive, then the lava floor */
  var BAND = 100;            /* metres each side of a zone edge that blend */
  var W = 320;
  var H = 200;

  var view = null;
  var viewCtx = null;

  var s = {
    depth: 0,
    shown: 0,
    flash: 0,
    shake: 0,
    zone: -1,
    lead: 0,
    leadTo: 0,
    t: 0,
    sway: 0,
    dust: 0,
    shakePx: 3
  };

  var cam = { from: 0, to: 0, start: 0, dur: 0, on: false, onLand: null };
  var caveView = false;
  var caveLead = 0;

  var quality = 0;
  var qCount = 0;
  var qLate = 0;
  var qTotal = 0;
  var qWarm = 30;

  function sampleFrame(dt) {
    if (quality >= 2) { return; }
    if (qWarm > 0) { qWarm -= 1; return; }
    qCount += 1;
    qTotal += dt;
    if (dt > 24) { qLate += 1; }
    if (qCount < 72) { return; }
    if (qLate >= 54 && qTotal / qCount > 24) {
      quality += 1;
      qWarm = 30;
      if (quality === 2) { drips.length = 0; }
    }
    qCount = 0;
    qLate = 0;
    qTotal = 0;
  }

  /* ---------------- zones ---------------- */

  var ZONES = [
    { id: "entrance", at: 0, short: "entrance", name: "the entrance", note: "Daylight is still behind you.", glow: [255, 212, 137], rock: [112, 76, 40], wallW: 0.225 },
    { id: "moss", at: 300, short: "moss", name: "the moss passage", note: "Damp stone and green light.", glow: [184, 224, 122], rock: [66, 96, 52], wallW: 0.2 },
    { id: "dark", at: 1000, short: "dark", name: "the dark zone", note: "No daylight reaches here.", glow: [143, 211, 255], rock: [42, 64, 88], wallW: 0.19 },
    { id: "crystal", at: 2500, short: "crystal", name: "the crystal gallery", note: "The walls glitter as you pass.", glow: [224, 168, 255], rock: [70, 46, 98], wallW: 0.185 },
    { id: "rift", at: 4500, short: "rift", name: "the rift", note: "The rock opens up under you.", glow: [255, 158, 94], rock: [94, 40, 20], wallW: 0.165 }
  ];

  function clamp(value, low, high) {
    return value < low ? low : (value > high ? high : value);
  }

  function indexFor(depth) {
    var index = 0;
    for (var i = 0; i < ZONES.length; i += 1) {
      if (depth >= ZONES[i].at) { index = i; }
    }
    return index;
  }

  function zoneFor(depth) { return ZONES[indexFor(depth)]; }

  /* One zone blends into the next across 200 m, 100 m either side of the edge. */
  function zoneMix(depth) {
    for (var i = 1; i < ZONES.length; i += 1) {
      var centre = ZONES[i].at;
      if (depth < centre - BAND) { continue; }
      if (depth <= centre + BAND) {
        return { a: i - 1, b: i, t: (depth - (centre - BAND)) / (BAND * 2) };
      }
    }
    var one = indexFor(depth);
    return { a: one, b: one, t: 0 };
  }

  function zoneWeight(depth, index) {
    var mix = zoneMix(depth);
    if (mix.a === mix.b) { return index === mix.a ? 1 : 0; }
    if (index === mix.a) { return 1 - mix.t; }
    if (index === mix.b) { return mix.t; }
    return 0;
  }

  function mixCol(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }

  function rockAt(depth) {
    var mix = zoneMix(depth);
    if (mix.a === mix.b) { return ZONES[mix.a].rock; }
    return mixCol(ZONES[mix.a].rock, ZONES[mix.b].rock, mix.t);
  }

  /* Fixed places: same depths on every device, reload and mode. */
  var CHAMBERS = [
    { at: 640, kind: "shaft" }, { at: 1260, kind: "lava" },
    { at: 1880, kind: "roots" }, { at: 2500, kind: "scaffold" },
    { at: 3120, kind: "shaft" }, { at: 3740, kind: "lava" },
    { at: 4360, kind: "roots" }, { at: 4980, kind: "scaffold" },
    { at: 5600, kind: "shaft" }, { at: 6220, kind: "lava" }
  ];
  var LANDMARKS = [
    { at: 250, kind: "cart" }, { at: 690, kind: "bridge" },
    { at: 1490, kind: "shrine" }, { at: 2990, kind: "flood" }
  ];
  var PROP_KINDS = ["chain", "bracket", "rope", "fungi", "roots", "vein", "moss", "dripstone"];

  /* The tunnel opens wide at each chamber, then narrows again. */
  function chamberBulge(depth) {
    for (var i = 0; i < CHAMBERS.length; i += 1) {
      var d = Math.abs(depth - CHAMBERS[i].at);
      if (d < 100) {
        var t = 1 - d / 100;
        return t * t * (3 - 2 * t);
      }
    }
    return 0;
  }

  function wallFraction(depth) {
    var frac;
    if (depth > 4500) {
      frac = 0.125 * (1 - clamp((depth - 4500) / 900, 0, 1)) + 0.03 * clamp((depth - 4500) / 900, 0, 1);
    } else {
      var mix = zoneMix(depth);
      frac = mix.a === mix.b ? ZONES[mix.a].wallW
        : ZONES[mix.a].wallW + (ZONES[mix.b].wallW - ZONES[mix.a].wallW) * mix.t;
    }
    var bulge = chamberBulge(depth);
    if (bulge > 0) { frac *= 1 - 0.7 * bulge; }
    return frac;
  }

  var zoneHandler = null;
  var paletteHandler = null;
  var palettes = null;
  var lastPalAt = 0;
  var lastPalT = -1;
  var lastPalZone = -1;

  /* ---------------- sprites ---------------- */

  function sprite(rows, palette) {
    var h = rows.length;
    var w = 0;
    var x;
    var y;
    for (y = 0; y < h; y++) { w = Math.max(w, rows[y].length); }
    var c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    var g = c.getContext("2d");
    for (y = 0; y < h; y++) {
      for (x = 0; x < rows[y].length; x++) {
        var ch = rows[y].charAt(x);
        if (ch === ".") { continue; }
        var colour = palette[ch];
        if (!colour) { continue; }
        g.fillStyle = colour;
        g.fillRect(x, y, 1, 1);
      }
    }
    return c;
  }

  function anim(frames, palette, fps) {
    return {
      frames: frames.map(function (rows) { return sprite(rows, palette); }),
      fps: fps || 6
    };
  }

  function frameOf(a, time) {
    var index = Math.floor(time / 1000 * a.fps) % a.frames.length;
    if (index < 0) { index = 0; }
    return a.frames[index];
  }

  var LAMP_PAL = { o: "#17130d", m: "#7a6446", g: "#f2b544", y: "#ffe9a8", k: "#2a2118" };

  var LAMP = anim([
    ["....o....", "....o....", "...omo...", "..o...o..", ".o.ggg.o.", ".o.gyg.o.", ".o.gyg.o.", ".o.ggg.o.", "..o...o..", "..ommmo..", "...oko...", "....o...."],
    ["....o....", "....o....", "...omo...", "..o...o..", ".o.ggg.o.", ".o.ggy.o.", ".o.gyg.o.", ".o.ggg.o.", "..o...o..", "..ommmo..", "...oko...", "....o...."],
    ["....o....", "....o....", "...omo...", "..o...o..", ".o.ggg.o.", ".o.gyg.o.", ".o.gyy.o.", ".o.ggg.o.", "..o...o..", "..ommmo..", "...oko...", "....o...."],
    ["....o....", "....o....", "...omo...", "..o...o..", ".o.ggg.o.", ".o.gyg.o.", ".o.ggg.o.", ".o.gyg.o.", "..o...o..", "..ommmo..", "...oko...", "....o...."]
  ], LAMP_PAL, 9);

  var DUST_PAL = { a: "#e8c07a", b: "#8a7a5a" };
  var DUST = anim([
    [".a.", "..."],
    ["...", ".a."],
    [".b.", "..."],
    ["a..", "..."]
  ], DUST_PAL, 5);

  var DRIP_PAL = { w: "#9fc8e8", d: "#5a7fa8" };
  var DRIP = anim([
    [".w.", "..."],
    [".w.", ".d."],
    ["...", "wdw"]
  ], DRIP_PAL, 7);

  /* ---------------- world helpers ---------------- */

  var wallL = [];
  var wallR = [];
  var glints = [];
  var items = [];
  var ropes = [];

  function canvas(w, h) {
    var c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }

  /* A cheap integer hash. Same input, same value, on every device. */
  function hash(n) {
    n = Math.floor(n);
    n = (n << 13) ^ n;
    var m = n * (n * n * 15731 + 789221) + 1376312589;
    return (m & 0x7fffffff) / 2147483647;
  }

  function noiseAt(y, scale, seed) {
    var p = y / scale;
    var i = Math.floor(p);
    var f = p - i;
    var t = f * f * (3 - 2 * f);
    return hash(i + seed) * (1 - t) + hash(i + 1 + seed) * t;
  }

  function seeded(seed) {
    var x = seed >>> 0;
    return function () {
      x = (x * 1664525 + 1013904223) >>> 0;
      return x / 4294967296;
    };
  }

  function rgb(c) {
    return "rgb(" + (c[0] | 0) + "," + (c[1] | 0) + "," + (c[2] | 0) + ")";
  }

  function rgba(c, a) {
    return "rgba(" + (c[0] | 0) + "," + (c[1] | 0) + "," + (c[2] | 0) + "," + a + ")";
  }

  function scale(c, k) {
    return [c[0] * k, c[1] * k, c[2] * k];
  }

  function lit(c, k) {
    return mixCol(c, [255, 226, 180], k);
  }

  function buildWalls(w, h) {
    wallL.length = 0;
    wallR.length = 0;
    for (var y = 0; y < h; y += 1) {
      var depth = y / PX_PER_M;
      var base = wallFraction(depth) * w;
      var nl = noiseAt(y, 64, 11) - 0.5;
      var nl2 = noiseAt(y, 17, 91) - 0.5;
      var nl3 = noiseAt(y, 210, 37) - 0.5;
      var nr = noiseAt(y, 59, 47) - 0.5;
      var nr2 = noiseAt(y, 19, 133) - 0.5;
      var nr3 = noiseAt(y, 190, 71) - 0.5;
      var l = base * (1 + nl * 0.55 + nl3 * 0.35) + nl2 * w * 0.035;
      var r = base * (1 + nr * 0.55 + nr3 * 0.35) + nr2 * w * 0.035;
      wallL.push(Math.max(3, Math.round(l)));
      wallR.push(Math.max(3, Math.round(r)));
    }
  }

  function glowSpot(g, x, y, r, colour) {
    var grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, colour);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }

  /* ---------------- props ---------------- */

  function spike(g, x, y, len, wid, up, tone) {
    for (var k = 0; k < len; k += 1) {
      var t = k / len;
      var ww = Math.max(1, Math.round(wid * (1 - t * t * 0.92)));
      var yy = up ? y - k : y + k;
      g.fillStyle = tone.body;
      g.fillRect(x, yy, ww, 1);
      g.fillStyle = tone.hi;
      g.fillRect(x, yy, 1, 1);
      g.fillStyle = tone.dark;
      g.fillRect(x + ww - 1, yy, 1, 1);
      if (k > len - 3) {
        g.fillStyle = tone.tip;
        g.fillRect(x + (ww >> 1), yy, 1, 1);
      }
    }
    g.fillStyle = tone.wet;
    g.fillRect(x + (wid >> 1), up ? y - len - 1 : y + len, 1, 1);
  }

  function crystal(g, x, base, hgt, wdt, tone, alpha) {
    for (var k = 0; k < hgt; k += 1) {
      var t = k / hgt;
      var ww = Math.max(1, Math.round(wdt * (1 - t * 0.55)));
      var xx = x - (ww >> 1);
      var left = Math.max(1, Math.round(ww * 0.42));
      var right = Math.max(1, Math.round(ww * 0.26));
      var mid = Math.max(1, ww - left - right);
      g.fillStyle = tone.hi;
      g.fillRect(xx, base - 1 - k, left, 1);
      g.fillStyle = tone.body;
      g.fillRect(xx + left, base - 1 - k, mid, 1);
      g.fillStyle = tone.dark;
      g.fillRect(xx + left + mid, base - 1 - k, right, 1);
    }
    g.fillStyle = tone.tip;
    g.fillRect(x - (wdt > 3 ? 1 : 0), base - hgt, 2, 1);
    if (alpha < 1) { return; }
    g.fillStyle = tone.wet;
    g.fillRect(x - 1, base - Math.round(hgt * 0.55), 1, 1);
  }

  function drawMoss(g, x, y, len, seed) {
    var clumps = 2 + Math.floor(hash(seed * 1.3) * 4);
    for (var i = 0; i < clumps; i += 1) {
      var mx = x + 2 + Math.floor(hash(seed + i * 7.7) * Math.max(1, len - 5));
      var mh = 2 + Math.floor(hash(seed + i * 3.1) * 4);
      g.fillStyle = i % 2 ? "#4c7434" : "#3c5d29";
      g.fillRect(mx - 1, y, 4, 1);
      g.fillRect(mx, y - 1, 2, 1);
      g.fillStyle = "#7ba84f";
      g.fillRect(mx, y - 1, 1, 1);
      g.fillStyle = "#6f9a4a";
      for (var k = 0; k < mh; k += 1) {
        g.fillRect(mx + (Math.sin(k * 1.7 + i) > 0.35 ? 1 : 0), y + 1 + k, 1, 1);
      }
      g.fillStyle = "#93c25e";
      g.fillRect(mx + 1, y + 1 + mh, 1, 1);
    }
  }

  function drawFungi(g, x, y, len, seed) {
    var n = 2 + Math.floor(hash(seed * 1.9) * 3);
    for (var i = 0; i < n; i += 1) {
      var fx = x + 2 + Math.floor(hash(seed + i * 9.3) * Math.max(1, len - 5));
      var fh = 3 + Math.floor(hash(seed + i * 5.1) * 5);
      var fw = 4 + Math.floor(hash(seed + i * 2.7) * 4);
      g.fillStyle = "rgba(143,211,255,0.16)";
      g.fillRect(fx - 2, y - fh - 2, fw + 4, fh + 4);
      g.fillStyle = "#6f9fae";
      g.fillRect(fx + (fw >> 1), y - fh, 1, fh);
      g.fillStyle = "#3f6f88";
      g.fillRect(fx, y - fh - 2, fw, 1);
      g.fillStyle = "#9fe0ff";
      g.fillRect(fx, y - fh - 1, fw, 1);
      g.fillStyle = "#d8f4ff";
      g.fillRect(fx + 1, y - fh - 1, 1, 1);
    }
  }

  function drawCrystals(g, x, y, len, seed, depth) {
    var n = 2 + Math.floor(hash(seed * 2.3) * 3);
    var tone = {
      hi: "#d8b6ff", body: "#9a6cda", dark: "#4a2c72", tip: "#ffffff", wet: "#ffffff"
    };
    if (depth > 4000) { tone.hi = "#ffc79a"; tone.body = "#e0703a"; tone.dark = "#6d2408"; tone.tip = "#ffe2c4"; }
    glowSpot(g, x + len * 0.5, y - 8, 26, depth > 4000 ? "rgba(255,120,40,0.12)" : "rgba(190,130,255,0.14)");
    for (var i = 0; i < n; i += 1) {
      var cx = x + 3 + Math.floor(hash(seed + i * 8.1) * Math.max(1, len - 6));
      var ch = 9 + Math.floor(hash(seed + i * 3.7) * 22);
      var cw = 3 + Math.floor(hash(seed + i * 6.3) * 6);
      crystal(g, cx, y, ch, cw, tone, 1);
    }
  }

  /* A standing cluster of prisms on the wall. Large enough to read at 1:1. */
  function drawCrystalCluster(g, w, item) {
    var iy = Math.max(0, Math.min(WORLD_H - 1, Math.round(item.y)));
    var l = wallL[iy] || 20;
    var r = wallR[iy] || 20;
    var depth = item.y / PX_PER_M;
    var inward = 18 + Math.floor(hash(item.seed * 1.7) * 28);
    var x = item.side === 0 ? l + inward : w - r - inward;
    var warm = depth > 4250;
    var tone = warm
      ? { hi: "#ffc79a", body: "#d4642e", dark: "#6d2408", tip: "#fff0d8", wet: "#ffffff" }
      : { hi: "#dcbcff", body: "#9a6cda", dark: "#4a2c72", tip: "#ffffff", wet: "#ffffff" };
    glowSpot(g, x, item.y - 14, 72, warm ? "rgba(255,130,40,0.18)" : "rgba(190,130,255,0.2)");
    glowSpot(g, x, item.y - 14, 40, warm ? "rgba(255,160,70,0.24)" : "rgba(208,158,255,0.26)");
    g.fillStyle = "rgba(0,0,0,0.34)";
    g.fillRect(x - 10, item.y + 1, 26, 3);
    var n = 5 + Math.floor(hash(item.seed * 2.9) * 3);
    for (var i = 0; i < n; i += 1) {
      var cx = x + Math.round((i - (n - 1) / 2) * 6) + Math.floor(hash(item.seed + i * 3.1) * 3);
      var ch = 18 + Math.floor(hash(item.seed + i * 5.3) * 34);
      var cw = 5 + Math.floor(hash(item.seed + i * 7.7) * 5);
      crystal(g, cx, item.y, ch, cw, tone, 1);
    }
    /* one tall master prism to make the cluster read at a glance */
    crystal(g, x + 3, item.y + 2, 46 + Math.floor(hash(item.seed) * 28), 9, tone, 1);
  }

  function drawLedge(g, w, item) {
    var y = item.y;
    var depth = y / PX_PER_M;
    var iy = Math.max(0, Math.min(WORLD_H - 1, Math.round(y)));
    var l = wallL[iy] || 20;
    var r = wallR[iy] || 20;
    var side = item.side;
    var tone = rockAt(depth);
    var body = scale(tone, 0.86);
    var dark = scale(tone, 0.4);
    var hi = lit(tone, 0.5);
    var len = 34 + Math.floor(hash(item.seed * 1.7) * 52);
    var th = 14 + Math.floor(hash(item.seed * 2.9) * 14);
    var baseX = side === 0 ? l - 4 : w - r + 4 - len;
    var k;
    for (k = 0; k < th; k += 1) {
      var shrink = Math.round(k * 0.8);
      var x = side === 0 ? baseX + shrink : baseX;
      var ww = Math.max(2, len - shrink);
      g.fillStyle = k === 0 ? rgb(hi) : (k === th - 1 ? rgb(dark) : (k % 3 === 0 ? rgb(lit(tone, 0.12)) : rgb(body)));
      g.fillRect(x, y + k, ww, 1);
      if (k > 1 && k < th - 2 && k % 5 === 0) {
        g.fillStyle = "rgba(0,0,0,0.24)";
        g.fillRect(x + 3, y + k, Math.max(1, ww - 5), 1);
      }
    }
    g.fillStyle = rgba(hi, 0.75);
    g.fillRect(baseX + 1, y - 2, Math.max(2, len - 4), 2);
    g.fillStyle = "rgba(0,0,0,0.5)";
    g.fillRect(baseX + 1, y + th, Math.max(2, len - 2), 2);
    /* wet streak under the shelf */
    if (hash(item.seed * 4.1) > 0.55) {
      var wx = baseX + 3 + Math.floor(hash(item.seed * 5.3) * Math.max(1, len - 6));
      g.fillStyle = "rgba(0,0,0,0.28)";
      g.fillRect(wx, y + th + 1, 2, 6 + Math.floor(hash(item.seed * 6.1) * 12));
      g.fillStyle = "rgba(180,220,255,0.18)";
      g.fillRect(wx, y + th + 1, 1, 4);
    }

    var st = {
      body: rgb(scale(tone, 0.94)),
      hi: rgb(lit(tone, 0.45)),
      dark: rgb(scale(tone, 0.42)),
      tip: rgb(mixCol(tone, [228, 236, 240], 0.6)),
      wet: "rgba(200,232,255,0.7)"
    };
    var n = Math.floor(hash(item.seed * 3.3) * 2);
    for (k = 0; k < n; k += 1) {
      var sx = baseX + 2 + Math.floor(hash(item.seed + k * 4.4) * Math.max(1, len - 6));
      var sl = 9 + Math.floor(hash(item.seed + k * 2.2) * 26);
      spike(g, sx, y + th + 1, sl, 3 + Math.floor(hash(item.seed + k * 5.5) * 5), false, st);
    }
    if (hash(item.seed * 7.7) > 0.55) {
      spike(g, baseX + (len >> 1), y - 2, 7 + Math.floor(hash(item.seed * 8.8) * 14), 4, true, st);
    }

    var moss = zoneWeight(depth, 1);
    if (moss > 0.02) {
      g.globalAlpha = moss;
      drawMoss(g, baseX, y, len, item.seed);
      g.globalAlpha = 1;
    }

    var fungi = zoneWeight(depth, 2);
    if (fungi > 0.02) {
      g.globalAlpha = fungi;
      drawFungi(g, baseX, y - 1, len, item.seed);
      g.globalAlpha = 1;
    }

  }

  function wood(g, x, y, w, h, vertical) {
    var i;
    g.fillStyle = "#332a1c";
    g.fillRect(x, y, w, h);
    g.fillStyle = "#6b5438";
    g.fillRect(x, y, vertical ? 3 : w, vertical ? h : 3);
    g.fillStyle = "#a08654";
    g.fillRect(x, y, vertical ? 1 : w, vertical ? h : 1);
    g.fillStyle = "#3c3020";
    for (i = 4; i < (vertical ? h : w); i += 5) {
      if (vertical) {
        g.fillRect(x + 3 + Math.floor(hash(i) * 3), y + i, 1, 3);
      } else {
        g.fillRect(x + i, y + 3 + Math.floor(hash(i) * 3), 3, 1);
      }
    }
    g.fillStyle = "#1c1408";
    if (vertical) { g.fillRect(x + w - 2, y, 2, h); } else { g.fillRect(x, y + h - 2, w, 2); }
  }

  function drawLantern(g, x, y, big) {
    var w = big ? 11 : 7;
    var h = big ? 16 : 10;
    g.fillStyle = "rgba(0,0,0,0.35)";
    g.fillRect(x + 2, y - 4, 1, 4);
    g.fillStyle = "#3a2c1c";
    g.fillRect(x, y, w, 2);
    g.fillRect(x, y + h - 2, w, 2);
    g.fillRect(x, y + 2, 1, h - 4);
    g.fillRect(x + w - 1, y + 2, 1, h - 4);
    g.fillStyle = "#8a6a3a";
    g.fillRect(x + 1, y + 2, 1, h - 4);
    g.fillRect(x + w - 2, y + 2, 1, h - 4);
    g.fillStyle = "rgba(255,196,92,0.85)";
    g.fillRect(x + 2, y + 3, w - 4, h - 6);
    g.fillStyle = "#fff0c0";
    g.fillRect(x + 3, y + 4, Math.max(1, w - 6), Math.max(1, h - 8));
    g.fillStyle = "rgba(0,0,0,0.35)";
    g.fillRect(x + 2, y + Math.floor(h / 2), w - 4, 1);
  }

  function drawFrame(g, w, item) {
    var y = item.y;
    var iy = Math.max(0, Math.min(WORLD_H - 1, Math.round(y)));
    var l = wallL[iy] || 20;
    var r = wallR[iy] || 20;
    var span = w - l - r;
    var inset = Math.round(span * 0.05);
    var x0 = l + inset;
    var x1 = w - r - inset;
    if (x1 - x0 < 26) { return; }
    var depth = y / PX_PER_M;
    var beam = 15;
    var postH = 62 + Math.floor(hash(item.seed * 1.9) * 30);
    var broken = depth > 3800 && hash(item.seed * 2.4) > 0.62;
    var i;

    /* shadow cast to the right and down */
    g.fillStyle = "rgba(0,0,0,0.42)";
    g.fillRect(x0 + 5, y + beam, Math.max(0, x1 - x0), 6);
    g.fillRect(x1 - 9, y + beam, 7, postH);

    /* the two posts */
    wood(g, x0, y, 13, postH, true);
    wood(g, x1 - 15, y, 13, postH, true);

    /* the cross beam, with end grain at both walls */
    wood(g, x0, y, x1 - x0, beam, false);
    g.fillStyle = "#7d6644";
    g.fillRect(x0 + 1, y, 6, 1);
    g.fillRect(x1 - 11, y, 6, 1);
    g.fillStyle = "#1c1006";
    for (i = x0 + 14; i < x1 - 12; i += 17) {
      g.fillRect(i, y + 1, 1, beam - 2);
      g.fillStyle = "rgba(255,255,255,0.09)";
      g.fillRect(i + 1, y + 1, 1, beam - 2);
      g.fillStyle = "#1c1006";
    }
    /* iron straps and bolts */
    g.fillStyle = "#3b3b44";
    g.fillRect(x0 + 4, y, 4, beam);
    g.fillRect(x1 - 16, y, 4, beam);
    g.fillStyle = "#6c6c78";
    g.fillRect(x0 + 4, y, 4, 1);
    g.fillRect(x1 - 16, y, 4, 1);
    g.fillStyle = "#9a9aa6";
    g.fillRect(x0 + 5, y + 2, 2, 2);
    g.fillRect(x1 - 15, y + 2, 2, 2);
    g.fillRect(x0 + 5, y + 7, 2, 1);

    /* braces under the beam */
    for (i = 0; i < 13; i += 1) {
      g.fillStyle = i < 2 ? "#a08654" : "#58462c";
      g.fillRect(x0 + 10 + i, y + beam + i, 3, 1);
      g.fillRect(x1 - 13 - i, y + beam + i, 3, 1);
    }
    g.fillStyle = "rgba(0,0,0,0.4)";
    g.fillRect(x0 + 10, y + beam + 13, 3, 3);
    g.fillRect(x1 - 23, y + beam + 13, 3, 3);

    if (broken) {
      g.fillStyle = "#1c1006";
      for (i = 0; i < postH - 10; i += 1) {
        var cut = 8 + Math.round(Math.sin(i * 0.9) * 2);
        g.fillRect(x0 + cut, y + 10 + i, 10 - cut, 1);
      }
      g.fillStyle = "#6b5438";
      g.fillRect(x0 + 2, y + 32, 5, 3);
    }

    if (item.lantern) {
      var lx = item.lantern === 1 ? Math.round(x0 + (x1 - x0) * 0.2) : Math.round(x0 + (x1 - x0) * 0.72);
      glowSpot(g, lx + 5, y + 24, 150, "rgba(255,176,74,0.3)");
      glowSpot(g, lx + 5, y + 24, 50, "rgba(255,208,120,0.4)");
      g.fillStyle = "rgba(0,0,0,0.5)";
      g.fillRect(lx + 3, y + beam, 1, 11);
      drawLantern(g, lx, y + beam + 11, true);
    }
  }

  function drawLadder(g, w, item) {
    var y0 = item.y;
    var y1 = Math.min(WORLD_H - 1, y0 + item.len);
    var iy = Math.max(0, Math.min(WORLD_H - 1, Math.round(y0 + item.len * 0.5)));
    var r = wallR[iy] || 20;
    var l = wallL[iy] || 20;
    var x = item.side === 0 ? l + 8 : w - r - 20;
    if (x < 2 || x > w - 18) { return; }
    var i;
    g.fillStyle = "rgba(0,0,0,0.45)";
    g.fillRect(x + 14, y0, 3, y1 - y0);
    for (i = y0; i < y1; i += 1) {
      g.fillStyle = "#58462c";
      g.fillRect(x, i, 4, 1);
      g.fillRect(x + 12, i, 4, 1);
      g.fillStyle = "#9a7c50";
      g.fillRect(x, i, 1, 1);
      g.fillRect(x + 12, i, 1, 1);
    }
    for (i = y0; i < y1; i += 9) {
      g.fillStyle = "#6b5438";
      g.fillRect(x, i, 16, 4);
      g.fillStyle = "#b39462";
      g.fillRect(x, i, 16, 1);
      g.fillStyle = "rgba(0,0,0,0.5)";
      g.fillRect(x, i + 4, 16, 1);
    }
    for (i = y0 + 14; i < y1; i += 42) {
      g.fillStyle = "#4a4a54";
      g.fillRect(x - 3, i, 5, 3);
      g.fillStyle = "#8a8a96";
      g.fillRect(x - 3, i, 5, 1);
    }
  }

  function drawFall(g, item) {
    var top = item.y;
    var bottom = Math.min(WORLD_H - 1, top + item.len);
    var x = Math.round(item.x);
    var y;
    glowSpot(g, x, bottom, 54, "rgba(255,110,30,0.2)");
    glowSpot(g, x, top + (bottom - top) * 0.4, 30, "rgba(255,140,50,0.14)");
    for (y = top; y < bottom; y += 1) {
      var fade = 1 - (y - top) / (bottom - top);
      var wob = Math.round(Math.sin(y * 0.11 + item.seed) * (1 + (1 - fade) * 2));
      g.fillStyle = "rgba(255,96,20," + (0.3 + fade * 0.25) + ")";
      g.fillRect(x - 8 + wob, y, 17, 1);
      g.fillStyle = "rgba(255,126,34," + (0.7 + fade * 0.25) + ")";
      g.fillRect(x - 3 + wob, y, 7, 1);
      g.fillStyle = "rgba(255,226,150," + (0.55 + fade * 0.4) + ")";
      g.fillRect(x + wob, y, 1, 1);
      if (hash(y * 1.7 + item.seed) > 0.86) {
        g.fillStyle = "rgba(255,240,190,0.9)";
        g.fillRect(x + wob + 1, y, 1, 1);
      }
    }
    /* rock lip at the top */
    g.fillStyle = "rgba(0,0,0,0.55)";
    g.fillRect(x - 7, top - 3, 15, 3);
    g.fillStyle = "rgba(255,110,30,0.4)";
    g.fillRect(x - 6, top - 1, 13, 1);
  }

  function drawRiver(g, w, y0, y1) {
    var grad = g.createLinearGradient(0, y0, 0, y1);
    grad.addColorStop(0, "#6b1a04");
    grad.addColorStop(0.3, "#c23a06");
    grad.addColorStop(0.7, "#f56a10");
    grad.addColorStop(1, "#ffab3c");
    g.fillStyle = grad;
    g.fillRect(0, y0, w, y1 - y0);
    /* dark crust plates floating on the river */
    for (var cy = y0 + 24; cy < y1; cy += 54) {
      var cw = 9 + (cy % 23);
      var cx = (cy * 31) % w;
      g.fillStyle = "rgba(36,10,4,0.75)";
      g.fillRect(cx, cy, cw, 3);
      g.fillStyle = "rgba(255,150,50,0.5)";
      g.fillRect(cx, cy + 3, cw, 1);
    }
    var y;
    for (var y = y0; y < y1; y += 1) {
      var t = (y - y0) / Math.max(1, y1 - y0);
      var bank = Math.round(10 + t * 46 + Math.sin(y * 0.021) * 5);
      g.fillStyle = "#150705";
      g.fillRect(0, y, bank, 1);
      g.fillRect(w - bank, y, bank, 1);
      g.fillStyle = "rgba(255,140,40,0.5)";
      g.fillRect(bank, y, 1, 1);
      g.fillRect(w - bank - 1, y, 1, 1);
      if ((y & 3) === 0) {
        var line = (y * 37 + 13) % w;
        var len = 8 + (y % 19);
        g.fillStyle = "rgba(255,140,40,0.7)";
        g.fillRect(line, y, len, 1);
        g.fillStyle = "rgba(255,214,130,0.6)";
        g.fillRect(line + 2, y, Math.max(2, len - 5), 1);
      }
    }
    for (y = y0 + 20; y < y1 - 10; y += 46) {
      var bx = (y * 53) % w;
      g.fillStyle = "rgba(255,236,170,0.85)";
      g.fillRect(bx, y, 2, 2);
      g.fillStyle = "rgba(90,24,4,0.7)";
      g.fillRect(bx - 2, y + 2, 6, 1);
    }
    glowSpot(g, w * 0.5, y0 + 40, w * 0.7, "rgba(255,110,30,0.22)");
  }

  /* The mouth of the shaft. Daylight above, black timber in front of it,
     and a ladder climbing out of sight. Drawn at the top of the world. */
  function drawPortal(g, w) {
    var cw = Math.min(178, Math.round(w * 0.56));
    var cx = Math.round(w * 0.5);
    var left = cx - (cw >> 1);
    var right = left + cw;
    var archY = 56;
    var floorY = 142;
    var i;
    var k;

    /* the lit mouth: an arch of daylight cut into the rock */
    g.beginPath();
    g.moveTo(left, floorY);
    g.lineTo(left, archY);
    for (i = 0; i <= 12; i += 1) {
      var a = Math.PI + i / 12 * Math.PI;
      g.lineTo(Math.round(cx + Math.cos(a) * (cw / 2)), Math.round(archY + Math.sin(a) * 48));
    }
    g.lineTo(right, floorY);
    g.closePath();
    var sky = g.createLinearGradient(0, 0, 0, floorY);
    sky.addColorStop(0, "#eef6ff");
    sky.addColorStop(0.22, "#fff4cf");
    sky.addColorStop(0.52, "#f0c589");
    sky.addColorStop(0.8, "#a8794a");
    sky.addColorStop(1, "#5a3a1c");
    g.fillStyle = sky;
    g.fill();
    glowSpot(g, cx + 10, archY - 20, Math.round(cw * 0.55), "rgba(255,250,226,0.55)");
    /* beams of daylight from above, dust riding in them */
    for (i = 0; i < 3; i += 1) {
      for (k = 0; k < 92; k += 1) {
        var rayA = 0.1 - k / 92 * 0.06;
        g.fillStyle = "rgba(255,250,226," + rayA.toFixed(3) + ")";
        g.fillRect(cx - cw * 0.32 + i * 34 + Math.round(k * 0.16), archY - 14 + k, 7, 1);
      }
    }

    /* daylight spills down the shaft */
    g.beginPath();
    g.moveTo(left + 6, floorY - 6);
    g.lineTo(right - 6, floorY - 6);
    g.lineTo(cx + cw * 0.8, 226);
    g.lineTo(cx - cw * 0.8, 226);
    g.closePath();
    var beam = g.createLinearGradient(0, floorY, 0, 226);
    beam.addColorStop(0, "rgba(255,238,190,0.28)");
    beam.addColorStop(0.5, "rgba(255,226,150,0.1)");
    beam.addColorStop(1, "rgba(255,226,150,0)");
    g.fillStyle = beam;
    g.fill();

    /* a rough rock lip around the mouth, one block at a time */
    for (i = 0; i < 30; i += 1) {
      var t = i / 29;
      var a2 = Math.PI + t * Math.PI;
      var rr = cw / 2 + 5 + Math.round(hash2(i, 7) * 5);
      var bx = Math.round(cx + Math.cos(a2) * (rr - 7));
      var by = Math.round(archY + Math.sin(a2) * (45 + hash2(i, 3) * 5));
      var sz = 6 + Math.round(hash2(i, 11) * 5);
      g.fillStyle = i % 4 === 0 ? "#3a2716" : (i % 3 === 0 ? "#241809" : "#1a1109");
      g.fillRect(bx - (sz >> 1), by - (sz >> 1), sz, sz);
      g.fillStyle = "rgba(255,226,180,0.15)";
      g.fillRect(bx - (sz >> 1), by - (sz >> 1), sz, 1);
    }
    for (i = 0; i < 8; i += 1) {
      var sz2 = 6 + Math.round(hash2(i, 21) * 5);
      g.fillStyle = "#1a1109";
      g.fillRect(left - 2 - (i % 3), archY + 12 + i * 12, sz2, 10);
      g.fillRect(right + 2 + (i % 2) - sz2, archY + 12 + i * 12, sz2, 10);
      g.fillStyle = "rgba(255,226,180,0.1)";
      g.fillRect(left - 2 - (i % 3), archY + 12 + i * 12, 1, 10);
    }

    /* the head frame, black against the daylight */
    var beamY = archY + 38;
    g.fillStyle = "#120c06";
    g.fillRect(left - 9, beamY, cw + 18, 10);
    g.fillRect(left - 5, beamY, 11, floorY - beamY + 10);
    g.fillRect(right - 6, beamY, 11, floorY - beamY + 10);
    g.fillStyle = "rgba(255,214,150,0.45)";
    g.fillRect(left - 9, beamY, cw + 18, 1);
    g.fillRect(left - 5, beamY, 1, floorY - beamY + 10);
    g.fillRect(right + 4, beamY, 1, floorY - beamY + 10);
    for (i = 0; i < 12; i += 1) {
      g.fillStyle = "#120c06";
      g.fillRect(left + 6 + i, beamY + 10 + i, 3, 1);
      g.fillRect(right - 9 - i, beamY + 10 + i, 3, 1);
    }

    /* the ladder out: two stiles, rungs, a rim of daylight on the edge */
    var lx = cx + 5;
    var ly0 = 12;
    var ly1 = floorY + 12;
    g.fillStyle = "#160f08";
    g.fillRect(lx, ly0, 3, ly1 - ly0);
    g.fillRect(lx + 13, ly0, 3, ly1 - ly0);
    for (i = ly0 + 5; i < ly1; i += 9) {
      g.fillStyle = "#160f08";
      g.fillRect(lx, i, 16, 2);
      g.fillStyle = "rgba(255,214,160,0.3)";
      g.fillRect(lx, i, 16, 1);
      g.fillStyle = "rgba(255,214,150,0.4)";
      g.fillRect(lx, i - 4, 1, 4);
    }
    g.fillStyle = "rgba(255,214,150,0.35)";
    g.fillRect(lx, ly0, 1, ly1 - ly0);

    /* a lamp on the beam, and planks leaning on the frame */
    g.fillStyle = "rgba(0,0,0,0.5)";
    g.fillRect(left + 19, beamY + 10, 1, 8);
    drawLantern(g, left + 16, beamY + 18, false);
    glowSpot(g, left + 20, beamY + 24, 46, "rgba(255,196,100,0.24)");
    for (i = 0; i < 28; i += 1) {
      g.fillStyle = i < 2 ? "#7d6644" : "#2a1c0e";
      g.fillRect(right + 6 + i, floorY + 12 - Math.round(i * 0.5), 2, 2);
      g.fillStyle = "rgba(255,214,160,0.1)";
      g.fillRect(right + 6 + i, floorY + 12 - Math.round(i * 0.5), 2, 1);
    }

    /* rubble at the lip, and dust grains in the beam */
    for (i = 0; i < 16; i += 1) {
      var rx = left - 16 + Math.round(hash2(i, 5) * (cw + 32));
      var ry = floorY + 6 + Math.round(hash2(i, 9) * 12);
      g.fillStyle = i % 2 ? "#241708" : "#33220f";
      g.fillRect(rx, ry, 2 + Math.round(hash2(i, 3) * 5), 2);
      g.fillStyle = "rgba(255,206,140,0.28)";
      g.fillRect(rx, ry, 2, 1);
    }
    for (i = 0; i < 24; i += 1) {
      var dy = floorY - 20 + Math.round(hash2(i, 13) * 92);
      var spread = (dy - floorY + 20) / 92;
      var dx = cx + (hash2(i, 17) - 0.5) * cw * (0.7 + spread * 1.1);
      g.fillStyle = i % 3 ? "rgba(255,236,190,0.45)" : "rgba(255,250,225,0.8)";
      g.fillRect(Math.round(dx), dy, 1, 1);
    }
  }

  function drawForeground(g, w, y0, y1) {
    for (var y = Math.max(y0, 320); y < y1; y += 280) {
      var seed = y * 1.3;
      var side = hash(seed) > 0.5 ? 1 : 0;
      var deep = 5 + Math.floor(hash(seed * 2.1) * 9);
      var hgt = 30 + Math.floor(hash(seed * 3.7) * 70);
      var tone = scale(rockAt(y / PX_PER_M), 0.34);
      for (var k = 0; k < hgt; k += 1) {
        var ww = Math.round(deep * (1 - Math.abs(k / hgt - 0.4) * 0.8));
        if (ww < 1) { continue; }
        g.fillStyle = rgba(tone, 0.9);
        g.fillRect(side === 0 ? 0 : w - ww, y + k, ww, 1);
        g.fillStyle = "rgba(255,220,170,0.1)";
        g.fillRect(side === 0 ? ww - 1 : w - ww, y + k, 1, 1);
      }
    }
  }

  /* ---------------- fixed places ---------------- */

  function wallAt(y) {
    var iy = Math.max(0, Math.min(WORLD_H - 1, Math.round(y)));
    return { l: wallL[iy] || 20, r: wallR[iy] || 20 };
  }

  function ring(g, cx, cy, r, col, hi) {
    for (var a = 0; a < 48; a += 1) {
      var x = Math.round(cx + Math.cos(a / 48 * 6.2832) * r);
      var y = Math.round(cy + Math.sin(a / 48 * 6.2832) * r);
      g.fillStyle = a % 8 === 0 ? hi : col;
      g.fillRect(x, y, 1, 1);
    }
  }

  function drawChain(g, x, y, len) {
    var k;
    for (k = 0; k < len; k += 3) {
      var off = (k % 6 === 0) ? 1 : 0;
      g.fillStyle = "#1a1a20";
      g.fillRect(x + off, y + k, 2, 2);
      g.fillStyle = "#6e6e7a";
      g.fillRect(x + off, y + k, 1, 1);
      g.fillStyle = "#9595a2";
      g.fillRect(x + off + 1, y + k + 1, 1, 1);
    }
    g.fillStyle = "#8a8a96";
    g.fillRect(x + 1, y + len, 1, 2);
    g.fillRect(x, y + len + 2, 3, 1);
    g.fillRect(x, y + len + 3, 1, 1);
  }

  function drawBracket(g, x, y, side) {
    var inward = side === 0 ? 1 : -1;
    var ax = side === 0 ? x : x - 13;
    var k;
    wood(g, ax, y, 13, 3, false);
    for (k = 0; k < 6; k += 1) {
      g.fillStyle = k === 0 ? "#9a7c50" : "#4a3a24";
      g.fillRect(ax + (side === 0 ? 10 - k : 2 + k), y + 3 + k, 1, 1);
    }
    var lx = side === 0 ? x + 5 : x - 5;
    g.fillStyle = "rgba(0,0,0,0.5)";
    g.fillRect(lx, y + 3, 1, 7);
    glowSpot(g, lx, y + 16, 44, "rgba(255,186,90,0.26)");
    drawLantern(g, lx - 3, y + 10, false);
    g.fillStyle = "rgba(255,214,140,0.5)";
    g.fillRect(lx + inward, y + 3, 1, 1);
  }

  function drawRoots(g, w, y, seed, count, drop) {
    var walls = wallAt(y);
    var left = walls.l + 5;
    var right = w - walls.r - 5;
    if (right - left < 26) { return; }
    g.fillStyle = "rgba(0,0,0,0.45)";
    g.fillRect(left - 2, y - 4, right - left + 4, 5);
    g.fillStyle = "rgba(120,150,90,0.2)";
    g.fillRect(left - 2, y - 4, right - left + 4, 1);
    for (var i = 0; i < count; i += 1) {
      var rx = left + 3 + Math.floor(hash(seed + i * 3.1) * Math.max(1, right - left - 8));
      var len = Math.round(drop * (0.55 + hash(seed + i * 4.7)));
      var th = i % 3 === 0 ? 3 : 2;
      for (var k = 0; k < len; k += 1) {
        var wob = Math.round(Math.sin(k * 0.055 + i * 1.7) * (1 + k / len * 3));
        var tw = k < len * 0.7 ? th : 1;
        for (var q = 0; q < tw; q += 1) {
          g.fillStyle = q === 0 ? "#54401e" : (q === tw - 1 ? "#251c0c" : "#3e3014");
          g.fillRect(rx + wob + q, y - 4 + k, 1, 1);
        }
        if (k % 7 === 0) {
          g.fillStyle = "rgba(150,176,96,0.45)";
          g.fillRect(rx + wob + tw, y - 4 + k, 1, 1);
        }
      }
      /* one side branch on the bigger roots */
      if (i % 2 === 0 && len > 30) {
        var by = y - 4 + Math.round(len * 0.35);
        var bx = rx + Math.round(Math.sin(len * 0.35 * 0.055 + i * 1.7) * 3);
        var dir = hash(seed + i * 9.1) > 0.5 ? 1 : -1;
        for (k = 0; k < 14; k += 1) {
          g.fillStyle = k < 2 ? "#54401e" : "#251c0c";
          g.fillRect(bx + dir * k, by + Math.round(k * 0.8), 1, 1);
        }
      }
      /* root tip, wet and pale */
      g.fillStyle = "rgba(170,190,130,0.5)";
      g.fillRect(rx + Math.round(Math.sin(len * 0.055 + i * 1.7) * 4), y - 4 + len, 2, 1);
    }
  }

  function drawCrystalVein(g, x, y, seed, warm) {
    var tone = warm
      ? { hi: "#ffc79a", body: "#d4642e", dark: "#6d2408", tip: "#fff0d8", wet: "#fff" }
      : { hi: "#dcbcff", body: "#9a6cda", dark: "#4a2c72", tip: "#fff", wet: "#fff" };
    var n = 3 + Math.floor(hash(seed * 2.1) * 4);
    g.fillStyle = "rgba(0,0,0,0.45)";
    g.fillRect(x - 3, y - 8, 2, 20);
    glowSpot(g, x + 5, y, 22, warm ? "rgba(255,130,40,0.16)" : "rgba(190,130,255,0.18)");
    for (var i = 0; i < n; i += 1) {
      crystal(g, x + i * 4 + Math.floor(hash(seed + i * 3.3) * 3), y + 2,
        10 + Math.floor(hash(seed + i * 5.1) * 20), 3 + Math.floor(hash(seed + i * 7.7) * 4), tone, 1);
    }
  }

  function drawMossCurtain(g, w, y, seed) {
    var walls = wallAt(y);
    var left = walls.l + 4;
    var right = w - walls.r - 4;
    if (right - left < 24) { return; }
    var n = 6 + Math.floor(hash(seed * 3.1) * 5);
    for (var i = 0; i < n; i += 1) {
      var x = left + Math.floor(hash(seed + i * 4.3) * Math.max(1, right - left));
      var len = 14 + Math.floor(hash(seed + i * 2.7) * 46);
      for (var k = 0; k < len; k += 1) {
        g.fillStyle = k < 2 ? "#6a8a4a" : (k % 7 === 0 ? "#43602f" : "#2f471f");
        g.fillRect(x + Math.round(Math.sin(k * 0.2 + i) * 1.2), y - 2 + k, 1, 1);
      }
    }
    g.fillStyle = "rgba(180,220,255,0.35)";
    g.fillRect(left + 2, y - 2, Math.max(1, right - left - 4), 1);
  }

  function drawDripstone(g, w, y, seed) {
    var walls = wallAt(y);
    var left = walls.l + 4;
    var right = w - walls.r - 4;
    if (right - left < 30) { return; }
    var tone = {
      body: rgb(scale(rockAt(y / PX_PER_M), 0.8)),
      hi: rgb(lit(rockAt(y / PX_PER_M), 0.4)),
      dark: rgb(scale(rockAt(y / PX_PER_M), 0.4)),
      tip: "rgba(220,236,245,0.8)",
      wet: "rgba(200,232,255,0.8)"
    };
    var n = 3 + Math.floor(hash(seed * 2.9) * 3);
    for (var i = 0; i < n; i += 1) {
      var x = left + 4 + Math.floor(hash(seed + i * 3.7) * Math.max(1, right - left - 8));
      spike(g, x, y, 8 + Math.floor(hash(seed + i * 5.3) * 22), 3, true, tone);
      if (i < 2) { spike(g, x + 3, y + 14, 4 + Math.floor(hash(seed + i * 7.1) * 8), 2, false, tone); }
    }
  }

  function drawProp(g, w, item) {
    var walls = wallAt(item.y);
    var side = item.side;
    var x = side === 0 ? walls.l + 7 : w - walls.r - 7;
    if (item.kind === "chain") {
      drawChain(g, x, item.y, 34 + Math.floor(hash(item.seed * 2.2) * 60));
      g.fillStyle = "#3a2a18";
      g.fillRect(side === 0 ? x - 2 : x - 1, item.y - 3, 4, 2);
    } else if (item.kind === "bracket") {
      drawBracket(g, x, item.y, side);
    } else if (item.kind === "rope") {
      drawBracket(g, x, item.y, side);
      g.fillStyle = "#c9b78a";
      g.fillRect(side === 0 ? x + 4 : x - 5, item.y + 9, 1, 1);
    } else if (item.kind === "fungi") {
      drawFungi(g, side === 0 ? walls.l + 2 : w - walls.r - 22, item.y, 20, item.seed);
      glowSpot(g, x, item.y, 18, "rgba(143,211,255,0.12)");
    } else if (item.kind === "roots") {
      drawRoots(g, w, item.y, item.seed, 4, 18);
    } else if (item.kind === "vein") {
      drawCrystalVein(g, x, item.y, item.seed, item.y / PX_PER_M > 4250);
    } else if (item.kind === "moss") {
      drawMossCurtain(g, w, item.y, item.seed);
    } else if (item.kind === "dripstone") {
      drawDripstone(g, w, item.y, item.seed);
    }
  }

  /* ---------------- mine works ---------------- */

  /* Every piece below sits at a set depth, so the shaft looks the same
     on every phone, every reload and every mode. */

  var FIXED = [
    [160, "rubble", 0], [330, "lamp", 0],
    [500, "tools", 0], [840, "tools", 0], [930, "pool", 1],
    [1010, "lamp", 0], [1080, "gallery", 1], [1620, "stals", 0],
    [1680, "rubble", 1], [2040, "lamp", 1], [2130, "pool", 0],
    [2220, "tools", 1], [2300, "crystals", 0], [2650, "gallery", 0],
    [2720, "stals", 0], [2790, "rubble", 1], [3300, "lamp", 0],
    [3390, "pool", 1], [3480, "tools", 0], [3560, "crystals", 1],
    [3900, "gallery", 1], [3980, "rubble", 0], [4060, "stals", 0],
    [4150, "pool", 1], [4520, "lamp", 0], [4600, "crystals", 1],
    [4700, "tools", 0], [4780, "pool", 1], [5150, "gallery", 0],
    [5250, "rubble", 1], [5350, "stals", 0], [5780, "lamp", 0],
    [5880, "pool", 1], [5980, "tools", 0], [6400, "gallery", 1],
    [6500, "rubble", 0], [6600, "stals", 1], [6700, "pool", 0],
    [6800, "crystals", 1]
  ];

  /* A chunky rock shelf cut back into the wall. Returns its inner x. */
  function drawShelf(g, w, y, side, len, th) {
    var iy = Math.max(0, Math.min(WORLD_H - 1, Math.round(y)));
    var l = wallL[iy] || 20;
    var r = wallR[iy] || 20;
    var tone = rockAt(y / PX_PER_M);
    var x0 = side === 0 ? l - 3 : w - r - len + 3;
    var i;
    for (i = 0; i < th; i += 1) {
      var shrink = Math.round(i * 1.5);
      var xx = side === 0 ? x0 + shrink : x0;
      var ww = Math.max(2, len - shrink);
      g.fillStyle = i === 0 ? rgb(lit(tone, 0.34)) : (i === th - 1 ? "rgba(0,0,0,0.6)" : rgb(scale(tone, 0.46)));
      g.fillRect(xx, y + i, ww, 1);
      if (i > 1 && i % 3 === 0) {
        g.fillStyle = "rgba(0,0,0,0.3)";
        g.fillRect(xx + 2, y + i, Math.max(1, ww - 6), 1);
      }
    }
    g.fillStyle = rgb(lit(tone, 0.5));
    g.fillRect(x0 + 1, y - 2, Math.max(2, len - 3), 2);
    g.fillStyle = "rgba(255,226,180,0.14)";
    g.fillRect(x0 + 2, y - 2, Math.max(1, len - 8), 1);
    g.fillStyle = "rgba(0,0,0,0.5)";
    g.fillRect(x0 + 4, y + th, Math.max(2, len - 7), 3);
    return x0;
  }

  function drawRails(g, x0, x1, y, seed) {
    var x;
    var i;
    if (x1 - x0 < 24) { return; }
    for (x = x0; x < x1 - 4; x += 9) {
      g.fillStyle = "#1d1106";
      g.fillRect(x, y + 6, 8, 4);
      g.fillStyle = "#54381c";
      g.fillRect(x, y + 6, 7, 2);
      g.fillStyle = "#6b5438";
      g.fillRect(x + 1, y + 6, 3, 1);
    }
    for (i = 0; i < 2; i += 1) {
      var ry = y + (i ? 9 : 1);
      g.fillStyle = "#2a1409";
      g.fillRect(x0, ry + 2, x1 - x0, 2);
      g.fillStyle = "#7a3c1e";
      g.fillRect(x0, ry + 1, x1 - x0, 2);
      g.fillStyle = "#b06a38";
      g.fillRect(x0, ry, x1 - x0, 2);
      g.fillStyle = "#d08a52";
      g.fillRect(x0, ry, x1 - x0, 1);
      for (x = x0 + 3; x < x1 - 2; x += 11) {
        g.fillStyle = hash2(x, y) > 0.55 ? "rgba(60,28,12,0.85)" : "rgba(196,132,74,0.5)";
        g.fillRect(x, ry, 2, 1);
        g.fillStyle = "#8a8a96";
        g.fillRect(x + 2, ry + 2, 1, 1);
      }
    }
    /* a set of points: one rail breaks away toward the wall */
    var px0 = x0 + Math.round((x1 - x0) * 0.42);
    for (i = 0; i < 26; i += 1) {
      g.fillStyle = i > 23 ? "#2a1409" : "#8a4a28";
      g.fillRect(px0 + i, y + 1 - Math.round(i * 0.35), 1, 2);
      if (i % 4 === 0) {
        g.fillStyle = "#c07a44";
        g.fillRect(px0 + i, y + 1 - Math.round(i * 0.35), 1, 1);
      }
    }
    /* the point lever, pulled over */
    g.fillStyle = "#2a2a32";
    g.fillRect(px0 + 8, y - 9, 2, 9);
    g.fillStyle = "#9a9aa6";
    g.fillRect(px0 + 8, y - 9, 1, 3);
    g.fillStyle = "#8a4a28";
    g.fillRect(px0 + 4, y - 12, 10, 2);
    g.fillStyle = "#3b3b44";
    g.fillRect(px0 + 10, y - 3, 4, 4);
    if (hash2(seed, 3) > 0.75) {
      g.fillStyle = "rgba(0,0,0,0.5)";
      g.fillRect(px0 + 20, y - 4, 3, 1);
    }
  }

  function drawOreCart(g, x, y, seed) {
    var i;
    var tone = mixCol([120, 96, 72], [255, 200, 130], hash2(seed, 2) * 0.4);
    /* body: planks, iron bands, full to the brim */
    for (i = 0; i < 20; i += 1) {
      var wobble = Math.round(Math.sin(i * 0.4) * 0.6);
      g.fillStyle = i === 0 ? "#1a1006" : "#33200e";
      g.fillRect(x + wobble, y + i, 34, 1);
      g.fillStyle = "#4a3a24";
      g.fillRect(x + 1 + wobble, y + i, 32, 1);
      if (i % 6 === 2) {
        g.fillStyle = "#20180c";
        g.fillRect(x + 1, y + i, 32, 1);
      }
      if (i === 8 || i === 17) {
        g.fillStyle = "#3b3b44";
        g.fillRect(x, y + i, 34, 2);
        g.fillStyle = "#8a8a96";
        g.fillRect(x + 2, y + i, 1, 1);
        g.fillRect(x + 30, y + i, 1, 1);
      }
    }
    g.fillStyle = "#1c1408";
    g.fillRect(x, y - 2, 34, 3);
    g.fillStyle = "#7d6644";
    g.fillRect(x + 1, y - 2, 32, 1);
    /* ore heaped over the rim */
    for (i = 0; i < 12; i += 1) {
      var ox = x + 2 + Math.floor(hash2(i, seed) * 30);
      var oy = y - 3 - Math.floor(hash2(i + 7, seed) * 4);
      var c = mixCol(tone, i % 3 ? [255, 214, 150] : [130, 200, 220], 0.35);
      g.fillStyle = rgb(scale(c, 0.55));
      g.fillRect(ox, oy, 2 + (i % 2), 2);
      g.fillStyle = rgb(lit(c, 0.55));
      g.fillRect(ox, oy, 1, 1);
    }
    /* wheels */
    for (i = 0; i < 2; i += 1) {
      var wx = x + (i ? 26 : 5);
      ring(g, wx, y + 23, 4, "#2a2a32", "#9a9aa6");
      g.fillStyle = "#6a6a78";
      g.fillRect(wx - 1, y + 22, 2, 2);
      g.fillStyle = "#c8c8d2";
      g.fillRect(wx, y + 23, 1, 1);
    }
    g.fillStyle = "rgba(0,0,0,0.45)";
    g.fillRect(x + 2, y + 27, 32, 2);
    glowSpot(g, x + 17, y - 2, 34, "rgba(255,190,110,0.12)");
  }

  function drawGallery(g, w, item) {
    var y = item.y;
    var side = item.side;
    var len = 74 + Math.floor(hash2(item.seed, 1) * 24);
    var x0 = drawShelf(g, w, y + 26, side, len, 14);
    var x1 = side === 0 ? x0 + len - 6 : x0 + 6;
    var xa = side === 0 ? x1 : x0 + 6;
    var xb = side === 0 ? x0 + 6 : x1;
    drawRails(g, xa, xb, y + 17, item.seed);
    var cart = hash2(item.seed, 9) > 0.42;
    if (cart) {
      drawOreCart(g, side === 0 ? x0 + 10 : x0 + len - 50, y - 3, item.seed);
    } else {
      /* a stack of props on the empty siding */
      var bx = side === 0 ? x0 + 18 : x0 + 30;
      g.fillStyle = "#332a1c";
      g.fillRect(bx, y + 3, 18, 3);
      g.fillRect(bx + 3, y - 1, 18, 3);
      g.fillStyle = "#6b5438";
      g.fillRect(bx, y + 3, 18, 1);
      g.fillRect(bx + 3, y - 1, 18, 1);
      g.fillStyle = "#4a4a54";
      g.fillRect(bx + 22, y + 2, 5, 12);
      g.fillStyle = "#8a8a96";
      g.fillRect(bx + 22, y + 2, 5, 1);
    }
    /* a lamp on the end of the shelf */
    var lx = side === 0 ? x0 + len - 12 : x0 + 8;
    g.fillStyle = "#3a2a18";
    g.fillRect(lx + 3, y - 22, 2, 12);
    glowSpot(g, lx + 4, y - 6, 54, "rgba(255,180,80,0.22)");
    drawLantern(g, lx, y - 10, false);
    /* spilled ore at the foot */
    for (var i = 0; i < 9; i += 1) {
      var ox = x0 + 4 + Math.floor(hash2(i, item.seed) * (len - 12));
      var oy = y + 27 + Math.floor(hash2(i + 3, item.seed) * 5);
      g.fillStyle = i % 2 ? "#3a2a16" : "#4a3a24";
      g.fillRect(ox, oy, 2 + (i % 3), 2);
      g.fillStyle = i % 4 === 0 ? "rgba(255,206,140,0.6)" : "rgba(255,226,180,0.2)";
      g.fillRect(ox, oy, 1, 1);
    }
  }

  function drawToolWall(g, w, item) {
    var y = item.y;
    var side = item.side;
    var iy = Math.max(0, Math.min(WORLD_H - 1, Math.round(y)));
    var l = wallL[iy] || 20;
    var r = wallR[iy] || 20;
    var x = side === 0 ? l + 2 : w - r - 46;
    var i;
    /* two uprights and a head beam */
    wood(g, x, y - 4, 5, 34, true);
    wood(g, x + 40, y - 4, 5, 34, true);
    wood(g, x - 2, y - 9, 49, 6, false);
    /* planked backing */
    g.fillStyle = "#422a14";
    g.fillRect(x + 4, y - 3, 38, 30);
    for (i = 0; i < 29; i += 7) {
      g.fillStyle = "rgba(0,0,0,0.4)";
      g.fillRect(x + 4, y - 3 + i, 38, 1);
      g.fillStyle = "rgba(196,154,92,0.18)";
      g.fillRect(x + 4, y - 2 + i, 38, 1);
    }
    g.fillStyle = "rgba(0,0,0,0.5)";
    g.fillRect(x + 5, y + 27, 36, 2);
    /* pick: handle and head */
    for (i = 0; i < 20; i += 1) {
      g.fillStyle = i < 2 ? "#b39462" : "#6b5438";
      g.fillRect(x + 9 + i, y + 3 + Math.round(i * 0.5), 2, 2);
    }
    g.fillStyle = "#2f2f38";
    g.fillRect(x + 26, y + 2, 12, 3);
    g.fillRect(x + 24, y + 2, 4, 2);
    g.fillRect(x + 36, y + 1, 4, 2);
    g.fillStyle = "#9a9aa6";
    g.fillRect(x + 27, y + 2, 8, 1);
    /* shovel, blade down */
    g.fillStyle = "#6b5438";
    g.fillRect(x + 12, y - 1, 2, 18);
    g.fillStyle = "#7d6644";
    g.fillRect(x + 12, y - 1, 1, 18);
    g.fillStyle = "#2f2f38";
    g.fillRect(x + 10, y + 17, 7, 8);
    g.fillStyle = "#5a5a66";
    g.fillRect(x + 11, y + 17, 5, 7);
    g.fillStyle = "#9a9aa6";
    g.fillRect(x + 11, y + 17, 4, 1);
    /* hammer */
    g.fillStyle = "#6b5438";
    g.fillRect(x + 22, y + 6, 2, 12);
    g.fillStyle = "#2f2f38";
    g.fillRect(x + 20, y + 4, 8, 3);
    g.fillStyle = "#9a9aa6";
    g.fillRect(x + 21, y + 4, 5, 1);
    /* saw, hanging from a nail */
    g.fillStyle = "#2f2f38";
    for (i = 0; i < 10; i += 1) {
      g.fillRect(x + 31 + (i >> 2), y + 10 + i, 1, 1);
      g.fillRect(x + 33 + (i >> 2), y + 10 + i, 1, 1);
    }
    g.fillStyle = "#8a8a96";
    g.fillRect(x + 31, y + 10, 3, 10);
    g.fillStyle = "#4a3a28";
    g.fillRect(x + 32, y + 10, 1, 3);
    /* nails */
    g.fillStyle = "#9a9aa6";
    g.fillRect(x + 8, y + 1, 1, 1);
    g.fillRect(x + 21, y + 3, 1, 1);
    glowSpot(g, x + 22, y + 12, 30, "rgba(255,190,110,0.08)");
  }

  function drawPostLamp(g, w, item) {
    var y = item.y;
    var side = item.side;
    var iy = Math.max(0, Math.min(WORLD_H - 1, Math.round(y)));
    var l = wallL[iy] || 20;
    var r = wallR[iy] || 20;
    var x = side === 0 ? l + 10 : w - r - 16;
    var h = 38 + Math.floor(hash2(item.seed, 5) * 18);
    var i;
    /* foot stones */
    for (i = 0; i < 5; i += 1) {
      g.fillStyle = i % 2 ? "#3a2a18" : "#3c3020";
      g.fillRect(x - 4 + i, y + 3 - (i % 2), 3 + i, 2);
    }
    wood(g, x, y + 3 - h, 6, h, true);
    /* cross arm and brace */
    wood(g, side === 0 ? x : x - 9, y + 3 - h, 15, 4, false);
    for (i = 0; i < 7; i += 1) {
      g.fillStyle = i < 2 ? "#9a7c50" : "#4a3a24";
      g.fillRect(x + (side === 0 ? 4 : -4) + (side === 0 ? i : -i), y - h + 7 + i, 1, 1);
    }
    var lx = side === 0 ? x + 8 : x - 4;
    g.fillStyle = "#2a2118";
    g.fillRect(lx + 3, y - h + 3, 1, 8);
    glowSpot(g, lx + 3, y - h + 16, 60, "rgba(255,182,84,0.28)");
    drawLantern(g, lx, y - h + 11, true);
  }

  function drawPool(g, w, item) {
    var y = item.y;
    var side = item.side;
    var len = 74 + Math.floor(hash2(item.seed, 4) * 22);
    var x0 = drawShelf(g, w, y + 34, side, len, 14);
    var i;
    /* a worn basin, 26 px of water that catches the lamp */
    g.fillStyle = "rgba(0,0,0,0.55)";
    g.fillRect(x0 + 6, y + 6, len - 16, 30);
    for (i = 0; i < 26; i += 1) {
      var t = i / 26;
      var wid = len - 20 - Math.round(i * 0.9);
      g.fillStyle = "rgb(" + Math.round(18 - t * 10) + "," + Math.round(38 - t * 20)
        + "," + Math.round(44 - t * 22) + ")";
      g.fillRect(x0 + 10 + Math.round(i * 0.45), y + 8 + i, Math.max(6, wid), 1);
    }
    g.fillStyle = "rgba(200,240,246,0.7)";
    g.fillRect(x0 + 11, y + 8, len - 26, 1);
    for (i = 0; i < 4; i += 1) {
      g.fillStyle = "rgba(255,206,140,0.5)";
      g.fillRect(x0 + 16 + i * 9, y + 11 + i * 2, 3, 1);
    }
    g.fillStyle = "rgba(190,230,255,0.3)";
    g.fillRect(x0 + 22, y + 20, 9, 1);
    g.fillRect(x0 + 40, y + 26, 6, 1);
    g.fillStyle = rgb(lit(rockAt(y / PX_PER_M), 0.3));
    g.fillRect(x0 + 8, y + 5, len - 18, 1);
    g.fillStyle = "rgba(180,220,255,0.35)";
    g.fillRect(x0 + 14, y + 33, 2, 4);
    g.fillRect(x0 + len - 22, y + 33, 1, 6);
    glowSpot(g, x0 + len * 0.5, y + 14, 52, "rgba(255,170,80,0.18)");
  }

  function drawRubble(g, w, item) {
    var y = item.y;
    var side = item.side;
    var len = 54 + Math.floor(hash2(item.seed, 8) * 30);
    var x0 = drawShelf(g, w, y + 22, side, len, 10);
    var tone = rockAt(y / PX_PER_M);
    var n = 7 + Math.floor(hash2(item.seed, 2) * 6);
    for (var i = 0; i < n; i += 1) {
      var rw = 4 + Math.floor(hash2(i, item.seed) * 9);
      var rh = 3 + Math.floor(hash2(i + 2, item.seed) * 7);
      var rx = x0 + 4 + Math.floor(hash2(i + 4, item.seed) * Math.max(1, len - rw - 8));
      var ry = y + 18 - rh;
      g.fillStyle = "rgba(0,0,0,0.45)";
      g.fillRect(rx + 1, y + 19, rw, 2);
      g.fillStyle = rgb(scale(tone, 0.62));
      g.fillRect(rx, ry, rw, rh);
      g.fillStyle = rgb(lit(tone, 0.28));
      g.fillRect(rx, ry, rw, 1);
      g.fillStyle = rgb(scale(tone, 0.4));
      g.fillRect(rx + rw - 1, ry, 1, rh);
      g.fillStyle = rgb(lit(tone, 0.45));
      g.fillRect(rx, ry, 1, 1);
      if (i % 3 === 0) {
        g.fillStyle = "rgba(255,206,140,0.5)";
        g.fillRect(rx + 2, ry + 1, 1, 1);
      }
    }
    g.fillStyle = "rgba(255,226,180,0.06)";
    g.fillRect(x0 + 4, y + 19, len - 10, 1);
  }

  function drawStals(g, w, item) {
    var y = item.y;
    var iy = Math.max(0, Math.min(WORLD_H - 1, Math.round(y)));
    var l = wallL[iy] || 20;
    var r = wallR[iy] || 20;
    var span = w - l - r;
    if (span < 60) { return; }
    var tone = rockAt(y / PX_PER_M);
    var left = l + Math.round(span * (item.side ? 0.34 : 0.06));
    var width = Math.round(span * 0.55);
    var i;
    /* a heavy band of rock overhead, then teeth of stone below it */
    g.fillStyle = rgb(scale(tone, 0.34));
    for (i = 0; i < 10; i += 1) {
      var inset = Math.round(Math.sin(i * 0.5) * 3);
      g.fillRect(left + inset, y - 26 + i, width - inset * 2, 1);
    }
    g.fillStyle = rgb(lit(tone, 0.34));
    g.fillRect(left + 3, y - 26, width - 8, 1);
    g.fillStyle = "rgba(0,0,0,0.5)";
    g.fillRect(left, y - 16, width, 2);
    var st = {
      body: rgb(scale(tone, 0.72)),
      hi: rgb(lit(tone, 0.46)),
      dark: rgb(scale(tone, 0.34)),
      tip: "rgba(220,236,245,0.7)",
      wet: "rgba(200,232,255,0.55)"
    };
    for (i = 0; i < 7; i += 1) {
      var sx = left + 6 + Math.floor(hash2(i, item.seed) * (width - 14));
      var sl = 16 + Math.floor(hash2(i + 3, item.seed) * 36);
      spike(g, sx, y - 15, sl, 5 + (i % 4), false, st);
      if (i % 3 === 0) {
        g.fillStyle = "rgba(180,220,255,0.5)";
        g.fillRect(sx + 2, y - 15 + sl + 1, 1, 1);
      }
    }
    g.fillStyle = "rgba(0,0,0,0.3)";
    g.fillRect(left, y - 13, width, 3);
  }

  function drawCrystalPatch(g, w, item) {
    var y = item.y;
    var iy = Math.max(0, Math.min(WORLD_H - 1, Math.round(y)));
    var l = wallL[iy] || 20;
    var r = wallR[iy] || 20;
    var side = item.side;
    var inward = 12 + Math.floor(hash2(item.seed, 1) * 22);
    var x = side === 0 ? l + inward : w - r - inward;
    var warm = y / PX_PER_M > 4300;
    var spill = warm ? "rgba(255,140,50,0.2)" : "rgba(186,126,255,0.24)";
    /* light spilling from the cluster onto the rock around it */
    glowSpot(g, x, y - 18, 92, spill);
    glowSpot(g, x, y - 18, 46, warm ? "rgba(255,170,90,0.24)" : "rgba(210,160,255,0.26)");
    drawCrystalCluster(g, w, {
      y: y, side: side, seed: item.seed,
      x: x
    });
  }
  /* ---------------- landmarks ---------------- */

  function drawBridge(g, w, y, seed) {
    var walls = wallAt(y);
    var left = walls.l - 4;
    var right = w - walls.r + 4;
    var span = right - left;
    if (span < 50) { return; }
    var sag = 13;
    var i, k;
    /* two heavy beams, sagging */
    for (i = 0; i <= span; i += 1) {
      var sy = y + 8 + Math.round(Math.sin(i / span * Math.PI) * sag);
      g.fillStyle = i < 2 ? "#9a7c50" : "#58462c";
      g.fillRect(left + i, sy, 1, 5);
      g.fillStyle = "#20180c";
      g.fillRect(left + i, sy + 5, 1, 2);
      g.fillStyle = "#7d6644";
      g.fillRect(left + i, sy, 1, 1);
    }
    /* the deck: planks, with the middle gone */
    for (i = 9; i < span - 9; i += 12) {
      if (i > span * 0.43 && i < span * 0.61) { continue; }
      var px = left + i;
      var py = y + 8 + Math.round(Math.sin(i / span * Math.PI) * sag) - 4;
      if (hash(seed + i * 1.7) > 0.8) {
        for (k = 0; k < 16; k += 1) {
          g.fillStyle = k < 2 ? "#9a7c50" : "#4a3a24";
          g.fillRect(px + Math.round(k * 0.45), py + 4 + k, 9, 1);
        }
      } else {
        g.fillStyle = "#6b5438";
        g.fillRect(px, py, 10, 4);
        g.fillStyle = "#b39462";
        g.fillRect(px, py, 10, 1);
        g.fillStyle = "rgba(0,0,0,0.55)";
        g.fillRect(px, py + 4, 10, 1);
      }
    }
    /* the break: a dark gap with splintered ends */
    var gap0 = left + Math.round(span * 0.43);
    var gap1 = left + Math.round(span * 0.61);
    g.fillStyle = "rgba(0,0,0,0.55)";
    g.fillRect(gap0, y + 4, gap1 - gap0, 10);
    for (i = 0; i < 6; i += 1) {
      g.fillStyle = i % 2 ? "#7d6644" : "#4a3a24";
      g.fillRect(gap0 - 2 - i, y + 9 + i, 4, 2);
      g.fillRect(gap1 - 2 + i, y + 9 + i, 4, 2);
    }
    /* ropes and a lantern hanging in the gap */
    for (i = 0; i < 2; i += 1) {
      var rx = left + Math.round(span * (i === 0 ? 0.445 : 0.585));
      var rlen = 48 + i * 16;
      for (k = 0; k < rlen; k += 1) {
        g.fillStyle = k % 5 === 0 ? "#8a7a5a" : "#c9b78a";
        g.fillRect(rx + Math.round(Math.sin(k * 0.09) * 2), y + 12 + k, 1, 1);
      }
      g.fillStyle = "#8a7a5a";
      g.fillRect(rx, y + 12 + rlen, 2, 2);
    }
    glowSpot(g, left + 12, y + 26, 66, "rgba(255,180,80,0.22)");
    g.fillStyle = "#3a2a18";
    g.fillRect(left + 10, y - 4, 2, 10);
    drawLantern(g, left + 7, y + 6, false);
  }

  function drawShrine(g, w, y, seed) {
    var depth = y / PX_PER_M;
    var cx = Math.round(w * 0.5);
    var tone = rockAt(depth);
    var i, k;
    var stone = rgb(scale(tone, 0.72));
    var stoneHi = rgb(lit(tone, 0.38));
    var top = y + 2;

    glowSpot(g, cx, top + 46, 96, "rgba(196,140,255,0.22)");

    /* plinth: three stone courses */
    for (k = 0; k < 3; k += 1) {
      var cw = 86 - k * 8;
      g.fillStyle = stone;
      g.fillRect(cx - (cw >> 1), top + 62 + k * 11, cw, 10);
      g.fillStyle = stoneHi;
      g.fillRect(cx - (cw >> 1), top + 62 + k * 11, cw, 1);
      g.fillStyle = "rgba(0,0,0,0.45)";
      g.fillRect(cx - (cw >> 1), top + 71 + k * 11, cw, 1);
      for (i = 10; i < cw - 8; i += 15) {
        g.fillStyle = "rgba(0,0,0,0.35)";
        g.fillRect(cx - (cw >> 1) + i, top + 62 + k * 11, 1, 9);
      }
    }
    /* pillars and lintel */
    for (i = 0; i < 2; i += 1) {
      var px = cx + (i === 0 ? -38 : 30);
      g.fillStyle = stone;
      g.fillRect(px, top, 8, 64);
      g.fillStyle = stoneHi;
      g.fillRect(px, top, 1, 64);
      g.fillStyle = "rgba(0,0,0,0.45)";
      g.fillRect(px + 7, top, 1, 64);
      for (k = 0; k < 4; k += 1) {
        g.fillStyle = "rgba(0,0,0,0.3)";
        g.fillRect(px + 1, top + 10 + k * 14, 6, 1);
      }
    }
    g.fillStyle = stone;
    g.fillRect(cx - 46, top - 10, 92, 12);
    g.fillStyle = stoneHi;
    g.fillRect(cx - 46, top - 10, 92, 1);
    g.fillStyle = "rgba(0,0,0,0.45)";
    g.fillRect(cx - 46, top - 1, 92, 1);
    g.fillStyle = rgb(scale(tone, 0.5));
    g.fillRect(cx - 26, top, 52, 2);

    /* the crystal at the heart, tall enough to read */
    var toneC = { hi: "#e6c8ff", body: "#a878e6", dark: "#4a2c72", tip: "#ffffff", wet: "#ffffff" };
    crystal(g, cx, top + 62, 74, 12, toneC, 1);
    crystal(g, cx - 22, top + 62, 30, 7, toneC, 1);
    crystal(g, cx + 23, top + 62, 26, 6, toneC, 1);
    glowSpot(g, cx, top + 40, 40, "rgba(224,168,255,0.34)");
    g.fillStyle = "#f4e6ff";
    g.fillRect(cx - 1, top + 4, 1, 1);
    g.fillRect(cx - 18, top + 22, 1, 1);
    g.fillRect(cx + 14, top + 50, 1, 1);

    /* candles */
    for (i = 0; i < 2; i += 1) {
      var kx = cx + (i === 0 ? -30 : 28);
      g.fillStyle = "#d8c8a8";
      g.fillRect(kx, top + 56, 2, 6);
      g.fillStyle = "#ffe9a8";
      g.fillRect(kx, top + 54, 1, 2);
      glowSpot(g, kx, top + 54, 12, "rgba(255,220,140,0.4)");
    }
    g.fillStyle = "rgba(120,160,80,0.5)";
    g.fillRect(cx - 38, top + 94, 18, 2);
    g.fillRect(cx + 18, top + 94, 22, 2);
  }

  function drawFlood(g, w, y, seed) {
    var depth = y / PX_PER_M;
    var walls = wallAt(y);
    var left = walls.l + 2;
    var right = w - walls.r - 2;
    if (right - left < 50) { return; }
    var tone = rockAt(depth);
    var cx = (left + right) >> 1;
    var top = y + 30;
    var sw = Math.min(76, right - left - 18);
    var bot = top + 150;
    var i, k, x;

    /* the ledge above the flooded working */
    g.fillStyle = rgb(scale(tone, 0.55));
    g.fillRect(left, top - 20, right - left, 20);
    g.fillStyle = rgb(lit(tone, 0.42));
    g.fillRect(left, top - 20, right - left, 2);
    g.fillStyle = "rgba(0,0,0,0.5)";
    g.fillRect(left, top - 2, right - left, 2);

    /* dark rock either side of the vertical shaft */
    g.fillStyle = rgb(scale(tone, 0.34));
    g.fillRect(left, top, right - left, 154);
    g.fillStyle = rgb(scale(tone, 0.46));
    g.fillRect(left, top, right - left, 3);

    /* the shaft mouth, with a lit rim */
    g.fillStyle = "rgba(3,9,13,0.9)";
    g.fillRect(cx - (sw >> 1) - 3, top, sw + 6, 154);
    g.fillStyle = rgb(lit(tone, 0.5));
    g.fillRect(cx - (sw >> 1) - 4, top - 2, sw + 8, 2);
    g.fillStyle = "rgba(0,0,0,0.6)";
    g.fillRect(cx - (sw >> 1) - 4, top + 2, 2, 148);

    /* water fills the shaft: a bright surface, then depth */
    for (k = 0; k < 138; k += 1) {
      var t = k / 138;
      g.fillStyle = "rgb(" + Math.round(17 - t * 9) + "," + Math.round(52 - t * 36) + "," + Math.round(60 - t * 41) + ")";
      var taper = Math.round(k * 0.06);
      g.fillRect(cx - (sw >> 1) + 1 + taper, top + 8 + k, sw - 2 - taper * 2, 1);
    }
    g.fillStyle = "rgba(150,222,236,0.55)";
    g.fillRect(cx - (sw >> 1) + 2, top + 8, sw - 4, 1);
    g.fillStyle = "rgba(210,245,250,0.28)";
    g.fillRect(cx - (sw >> 1) + 4, top + 9, sw - 10, 1);
    /* the lamp on the water: three broken bars of warm light */
    for (i = 0; i < 3; i += 1) {
      g.fillStyle = "rgba(255,206,140," + (0.4 - i * 0.1).toFixed(2) + ")";
      g.fillRect(cx - (sw >> 1) + 6 + i * 9, top + 10 + i * 3, 4, 1);
    }
    /* rock teeth biting into the water on both sides */
    for (k = 0; k < 8; k += 1) {
      var ty = top + 14 + k * 17;
      var tw = 2 + Math.round(hash(seed + k * 2.7) * 4);
      g.fillStyle = rgb(scale(tone, 0.4));
      g.fillRect(cx - (sw >> 1) - 1, ty, tw, 5);
      g.fillRect(cx + (sw >> 1) - tw + 1, ty + 8, tw, 5);
      g.fillStyle = "rgba(255,220,170,0.12)";
      g.fillRect(cx - (sw >> 1) - 1, ty, tw, 1);
    }
    for (i = 0; i < 9; i += 1) {
      var ry = top + 18 + i * 14;
      var rx = cx - (sw >> 1) + 4 + Math.floor(hash(seed + i * 3.3) * Math.max(1, sw - 18));
      g.fillStyle = "rgba(150,220,235,0.2)";
      g.fillRect(rx, ry, 8 + Math.floor(hash(seed + i * 5.1) * 12), 1);
    }
    /* the zone glow on the water */
    var z = zoneFor(depth);
    g.fillStyle = "rgba(" + z.glow[0] + "," + z.glow[1] + "," + z.glow[2] + ",0.05)";
    g.fillRect(cx - (sw >> 1) + 2, top + 10, sw - 4, 30);

    /* a ladder going down into the water */
    var lx = cx - 18;
    for (k = 0; k < 120; k += 1) {
      g.fillStyle = k < 2 ? "#7a5a34" : "#12232b";
      g.fillRect(lx, top + 10 + k, 3, 1);
      g.fillRect(lx + 24, top + 10 + k, 3, 1);
      if (k % 10 === 0) {
        g.fillStyle = "#2a444e";
        g.fillRect(lx, top + 10 + k, 27, 2);
      }
    }
    g.fillStyle = "rgba(255,214,160,0.2)";
    g.fillRect(lx, top + 10, 1, 118);
    /* a half-sunk wheel at the surface */
    ring(g, cx + 26, top + 12, 8, "#2a2a32", "#6a6a78");
    g.fillStyle = "rgba(10,30,38,0.8)";
    g.fillRect(cx + 18, top + 12, 18, 7);

    /* wet lip, moss and a drip */
    g.fillStyle = "rgba(120,160,80,0.45)";
    g.fillRect(left + 4, top - 4, 16, 2);
    g.fillRect(right - 22, top - 4, 16, 2);
    for (i = 0; i < 4; i += 1) {
      var dx = left + 10 + Math.floor(hash(seed + i * 4.3) * Math.max(1, right - left - 20));
      g.fillStyle = "rgba(160,220,230,0.35)";
      g.fillRect(dx, top - 12, 1, 8);
    }
    glowSpot(g, cx, top + 20, 66, "rgba(120,200,220,0.1)");
  }

  function drawLandmark(g, w, item) {
    if (item.kind === "cart") { drawGallery(g, w, { y: item.y, side: 1, seed: item.seed }); }
    else if (item.kind === "bridge") { drawBridge(g, w, item.y, item.seed); }
    else if (item.kind === "shrine") { drawShrine(g, w, item.y, item.seed); }
    else if (item.kind === "flood") { drawFlood(g, w, item.y, item.seed); }
  }

  /* ---------------- chambers ---------------- */

  function drawChamber(g, w, item) {
    var y = item.y;
    var walls = wallAt(y);
    var left = walls.l + 3;
    var right = w - walls.r - 3;
    if (right - left < 40) { return; }
    var i, k;
    if (item.kind === "shaft") {
      var cx = Math.round((left + right) * 0.5);
      var top = y - 196;
      var sw = Math.min(62, right - left - 16);
      var half = sw >> 1;
      /* a cleft in the rock, dark and rough, not a box */
      for (k = 0; k < 236; k += 1) {
        var fade = k < 14 ? k / 14 : (k > 208 ? (236 - k) / 28 : 1);
        var wa = Math.round(Math.sin(k * 0.055) * 3 + Math.sin(k * 0.21) * 1.5);
        var wb = Math.round(Math.sin(k * 0.043 + 2) * 3);
        var lx = cx - half + wa - Math.round(fade * 6);
        var rx = cx + half + wb + Math.round(fade * 6);
        var topness = 1 - k / 236;
        g.fillStyle = "rgba(" + Math.round(5 + topness * 12) + "," + Math.round(8 + topness * 16)
          + "," + Math.round(13 + topness * 22) + "," + (0.9 * fade).toFixed(2) + ")";
        g.fillRect(lx, top + k, rx - lx, 1);
        if (k % 7 === 0) {
          g.fillStyle = "rgba(3,3,5," + (0.7 * fade).toFixed(2) + ")";
          g.fillRect(lx + 2, top + k, 3, 2);
          g.fillRect(rx - 5, top + k, 3, 2);
        }
        if (k > 10 && k < 220) {
          g.fillStyle = "rgba(255,214,160," + (0.2 * fade).toFixed(2) + ")";
          g.fillRect(lx, top + k, 1, 1);
          g.fillStyle = "rgba(120,170,210," + (0.1 * fade).toFixed(2) + ")";
          g.fillRect(rx - 1, top + k, 1, 1);
        }
        if (k % 21 === 0) {
          g.fillStyle = "rgba(150,190,220," + (0.16 * fade).toFixed(2) + ")";
          g.fillRect(lx + 8, top + k, rx - lx - 16, 1);
        }
      }
      /* a ladder in the cleft, seen edge on */
      for (k = 0; k < 9; k += 1) {
        g.fillStyle = "rgba(120,90,60,0.55)";
        g.fillRect(cx + half - 11, top + 26 + k * 18, 7, 2);
        g.fillStyle = "rgba(255,206,150,0.22)";
        g.fillRect(cx + half - 11, top + 26 + k * 18, 7, 1);
      }
      g.fillStyle = "rgba(0,0,0,0.55)";
      g.fillRect(cx - half - 10, y + 30, sw + 20, 5);
      g.fillStyle = "rgba(255,220,170,0.16)";
      g.fillRect(cx - half - 8, y + 30, sw + 16, 1);
      glowSpot(g, cx, top + 30, 34, "rgba(140,180,220,0.06)");
    } else if (item.kind === "lava") {
      var lx = Math.round((left + right) * 0.5);
      var top2 = y + 6;
      /* a fall from the wall feeds the pool */
      drawFall(g, { y: y - 120, len: 130, x: lx + 16, seed: item.seed });
      /* the pool */
      for (k = 0; k < 26; k += 1) {
        var t2 = k / 26;
        var pw = Math.round((44 + t2 * 30) * Math.sqrt(1 - t2 * t2 * 0.7));
        g.fillStyle = "rgba(" + Math.round(120 + t2 * 120) + "," + Math.round(30 + t2 * 40) + ",6,0.95)";
        g.fillRect(lx - pw, top2 + 32 + k, pw * 2, 1);
        g.fillStyle = "rgba(255,190,90,0.4)";
        g.fillRect(lx - pw + 3, top2 + 32 + k, 2, 1);
      }
      g.fillStyle = "rgba(255,226,150,0.85)";
      g.fillRect(lx - 8, top2 + 34, 16, 1);
      for (i = 0; i < 9; i += 1) {
        g.fillStyle = i % 2 ? "#ffce7a" : "#ff8a2a";
        g.fillRect(lx - 30 + Math.floor(hash(item.seed + i * 3.3) * 60), top2 + 30 - Math.floor(hash(item.seed + i * 5.1) * 30), 1, 1);
      }
      glowSpot(g, lx, top2 + 44, 90, "rgba(255,120,30,0.3)");
      /* rock banks around the pool, warm light on the lip */
      var bankTone = rockAt(y / PX_PER_M);
      for (k = 0; k < 18; k += 1) {
        var bankW = 6 + k;
        g.fillStyle = rgb(scale(bankTone, 0.46));
        g.fillRect(left, top2 + 34 + k, bankW, 1);
        g.fillRect(right - bankW, top2 + 34 + k, bankW, 1);
      }
      g.fillStyle = rgb(scale(bankTone, 0.3));
      g.fillRect(left, top2 + 52, right - left, 10);
      g.fillStyle = rgb(lit(bankTone, 0.4));
      g.fillRect(left, top2 + 52, right - left, 1);
      g.fillStyle = "rgba(255,140,50,0.5)";
      g.fillRect(left + 6, top2 + 52, right - left - 12, 1);
    } else if (item.kind === "roots") {
      drawRoots(g, w, y - 120, item.seed, 8, 70);
      drawFungi(g, left + 8, y - 10, 26, item.seed + 2.2);
      drawMoss(g, left + 4, y - 6, 22, item.seed + 4.4);
      glowSpot(g, w * 0.5, y, 60, "rgba(120,170,90,0.08)");
    } else if (item.kind === "scaffold") {
      var sx = Math.round((left + right) * 0.5) - 46;
      /* one tower of timber: two posts, two decks and a brace */
      wood(g, sx, y - 96, 7, 128, true);
      wood(g, sx + 78, y - 96, 7, 128, true);
      for (k = 0; k < 2; k += 1) {
        var oy = y - 84 + k * 62;
        wood(g, sx - 4, oy, 92, 7, false);
        g.fillStyle = "rgba(0,0,0,0.4)";
        g.fillRect(sx - 4, oy + 7, 92, 2);
        for (i = 0; i < 24; i += 1) {
          g.fillStyle = i < 2 ? "#9a7c50" : "#4a3a24";
          g.fillRect(sx + 6 + i, oy + 8 + Math.round(i * 0.5), 2, 2);
        }
      }
      /* a bucket on a chain, a lantern, and moss at the foot */
      g.fillStyle = "#3a2a18";
      g.fillRect(sx + 40, y - 96, 1, 14);
      g.fillStyle = "#5a4430";
      g.fillRect(sx + 36, y - 82, 9, 7);
      g.fillStyle = "#7d6644";
      g.fillRect(sx + 36, y - 82, 9, 1);
      glowSpot(g, sx + 50, y - 40, 40, "rgba(255,180,80,0.16)");
      drawLantern(g, sx + 47, y - 48, false);
      drawMoss(g, sx + 4, y + 30, 30, item.seed);
    }
  }

  /* ropes are drawn live, so they can swing */
  function drawRopes(now, scroll) {
    for (var i = 0; i < ropes.length; i += 1) {
      var r = ropes[i];
      var sy = r.y - scroll;
      if (sy < -20 || sy > H + 20) { continue; }
      var sway = Math.sin(now / 900 + r.seed) * 2.5;
      for (var k = 0; k < r.len; k += 1) {
        var x = r.x + Math.round(sway * (k / r.len));
        viewCtx.fillStyle = k % 9 === 0 ? "#8a7a5a" : "#c9b78a";
        viewCtx.fillRect(x, Math.round(sy + k), 1, 1);
      }
      viewCtx.fillStyle = "#8a7a5a";
      viewCtx.fillRect(r.x + Math.round(sway), Math.round(sy + r.len), 2, 2);
    }
  }

  function buildItems(w) {
    items.length = 0;
    glints.length = 0;
    var y;
    var i;
    /* standing crystal clusters through the gallery */
    for (y = Math.round(2500 * PX_PER_M) + 20; y < Math.round(4500 * PX_PER_M) - 20; y += 150 + Math.floor(hash(y * 3.3) * 110)) {
      items.push({ type: "crystal", y: y, side: hash(y * 4.1) > 0.5 ? 1 : 0, seed: y * 1.9 });
    }
    /* rock shelves with spikes, moss, fungi and crystals */
    for (y = 150; y < WORLD_H - 90; y += 150 + Math.floor(hash(y * 2.3) * 120)) {
      items.push({
        type: "ledge", y: y, side: hash(y * 3.1) > 0.5 ? 1 : 0, seed: y * 1.7
      });
    }
    /* square-set timber, with a lantern on one in three. A landmark keeps
       the shaft clear, so its own art is not hidden by a frame. */
    var n = 0;
    for (y = 260; y < WORLD_H - 120; y += 330 + Math.floor(hash(y * 5.9) * 150)) {
      var frameClear = true;
      for (i = 0; i < LANDMARKS.length; i += 1) {
        if (Math.abs(y - LANDMARKS[i].at * PX_PER_M) < 140) { frameClear = false; }
      }
      if (!frameClear) { continue; }
      items.push({
        type: "frame", y: y, seed: y * 2.1, lantern: n % 2 === 0 ? (n % 4 < 2 ? 1 : 2) : 0
      });
      n += 1;
    }
    /* ladders on alternating walls */
    for (y = 120; y < WORLD_H - 320; y += 350 + Math.floor(hash(y * 7.3) * 190)) {
      var depth = y / PX_PER_M;
      if (depth > 4400 && hash(y * 1.9) > 0.5) { continue; }
      var ladClear = true;
      for (i = 0; i < LANDMARKS.length; i += 1) {
        if (Math.abs(y - LANDMARKS[i].at * PX_PER_M) < 90) { ladClear = false; }
      }
      if (!ladClear) { continue; }
      items.push({
        type: "ladder", y: y, len: 80 + Math.floor(hash(y * 3.3) * 130),
        side: hash(y * 4.4) > 0.5 ? 1 : 0
      });
    }
    /* lava falls in the rift */
    for (y = Math.round(4500 * PX_PER_M) - 30; y < WORLD_H - 60; y += 150 + Math.floor(hash(y * 3.7) * 120)) {
      var side = hash(y * 5.1) > 0.5 ? 1 : 0;
      var ix = Math.max(0, Math.min(WORLD_H - 1, Math.round(y)));
      var edge = side === 0 ? (wallL[ix] || 20) : w - (wallR[ix] || 20);
      items.push({
        type: "fall", y: y, len: 120 + Math.floor(hash(y * 2.9) * 260),
        x: side === 0 ? edge + 8 : edge - 8, seed: hash(y) * 9
      });
    }
    /* fixed landmarks: one of each, at a set depth */
    for (i = 0; i < LANDMARKS.length; i += 1) {
      items.push({ type: "landmark", y: LANDMARKS[i].at * PX_PER_M + 60, kind: LANDMARKS[i].kind, seed: 40 + i * 13.7 });
    }
    /* fixed chambers, same places on every device */
    for (i = 0; i < CHAMBERS.length; i += 1) {
      var chamberY = CHAMBERS[i].at * PX_PER_M;
      if (chamberY > WORLD_H - 120) { continue; }
      items.push({ type: "chamber", y: chamberY, kind: CHAMBERS[i].kind, seed: 70 + i * 9.7 });
    }
    /* passing props: one every 200 m, no kind within 1,600 m of itself */
    var slot = 0;
    for (y = 300; y < WORLD_H - 140; y += 240) {
      slot += 1;
      if (chamberBulge(y / PX_PER_M) > 0.12) { continue; }
      var nearLandmark = false;
      for (i = 0; i < LANDMARKS.length; i += 1) {
        if (Math.abs(y - LANDMARKS[i].at * PX_PER_M) < 120) { nearLandmark = true; }
      }
      if (nearLandmark) { continue; }
      items.push({
        type: "prop", y: y, kind: PROP_KINDS[(slot * 3) % 8],
        side: hash(slot * 2.7) > 0.5 ? 1 : 0, seed: slot * 4.1
      });
    }
    /* the mine works: rails, carts, lamps, tools, water and rubble */
    for (i = 0; i < FIXED.length; i += 1) {
      var f = FIXED[i];
      items.push({
        type: "fixed", kind: f[1], side: f[2], y: f[0] * PX_PER_M, seed: f[0] * 1.7 + 3
      });
    }
    /* ropes swing in the live layer, from the same fixed spots */
    ropes.length = 0;
    for (i = 0; i < items.length; i += 1) {
      if (items[i].type !== "prop" || items[i].kind !== "rope") { continue; }
      var ropeItem = items[i];
      var riy = Math.max(0, Math.min(WORLD_H - 1, Math.round(ropeItem.y)));
      var rl = wallL[riy] || 20;
      var rr = wallR[riy] || 20;
      ropes.push({
        y: ropeItem.y + 10,
        x: ropeItem.side === 0 ? rl + 12 : w - rr - 12,
        len: 46 + Math.floor(hash(ropeItem.seed * 2.3) * 54),
        seed: ropeItem.seed
      });
    }

    /* glints sit on the crystal ledges */
    for (i = 0; i < items.length; i += 1) {
      var item = items[i];
      if (item.type !== "ledge") { continue; }
      var d = item.y / PX_PER_M;
      if (d < 2450 || d > 4550) { continue; }
      var cw = zoneWeight(d, 3);
      if (cw < 0.2) { continue; }
      var iy = Math.max(0, Math.min(WORLD_H - 1, Math.round(item.y)));
      var wall = item.side === 0 ? (wallL[iy] || 20) : w - (wallR[iy] || 20);
      glints.push({
        y: item.y - 4 - Math.floor(hash(item.seed * 2.2) * 10),
        x: item.side === 0 ? wall + 4 + Math.floor(hash(item.seed * 3.4) * 16)
          : wall - 4 - Math.floor(hash(item.seed * 3.9) * 16),
        ph: hash(item.seed) * 6.28,
        w: cw
      });
    }
  }

  /* ---------------- lights and scene bits ---------------- */

  var lampGlows = [];
  var motes = [];
  var drips = [];
  var dripTimer = 0;
  var vignette = null;

  function buildGlows() {
    var radius = Math.round(W * 0.78);
    lampGlows = ZONES.map(function (zone) {
      var c = canvas(radius * 2, radius * 2);
      var g = c.getContext("2d");
      var grad = g.createRadialGradient(radius, radius, 2, radius, radius, radius);
      grad.addColorStop(0, "rgb(" + zone.glow[0] + "," + zone.glow[1] + "," + zone.glow[2] + ")");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, radius * 2, radius * 2);
      return c;
    });
  }

  /* One lamp, low and left. The rock fades into darkness away from it. */
  function buildVignette() {
    var lx = W * 0.13;
    var ly = s.lead + 52;
    var near = Math.min(W, H) * 0.16;
    var far = Math.max(W, H) * 0.9;
    vignette = viewCtx.createRadialGradient(lx, ly, near, lx, ly, far);
    vignette.addColorStop(0, "rgba(2,2,3,0)");
    vignette.addColorStop(0.4, "rgba(2,2,3,0.16)");
    vignette.addColorStop(0.72, "rgba(2,2,3,0.38)");
    vignette.addColorStop(1, "rgba(2,2,3,0.62)");
  }

  function seedScene() {
    motes = [];
    drips = [];
    var rand = seeded(7);
    for (var i = 0; i < 22; i += 1) {
      motes.push({ x: Math.floor(rand() * W), y: Math.floor(rand() * H), sp: 0.2 + rand() * 0.7, ph: Math.floor(rand() * 4) });
    }
  }

  /* ---------------- the cave face ---------------- */

  /* The rock is painted one art pixel at a time into bands of the world.
     A band is BAND_H rows tall and belongs to fixed depths, so every load
     shows the same face: no tile join and no repeat.
     Each plate of rock is one cell of a jittered grid. The cell edge gives
     the dark joint, the left edge catches the lamp, grit breaks the faces. */

  var BAND_H = 64;
  var BAND_KEEP = 36;
  var bands = new Map();
  var bandOrder = [];
  var GRID = 44;
  var GRID2 = 112;
  var STRATA = null;

  function hash2(a, b) {
    var h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) * 2.3283064365386963e-10;
  }

  function initStrata() {
    if (STRATA) { return; }
    STRATA = new Float32Array(512);
    for (var i = 0; i < 512; i += 1) {
      var a = i / 512;
      STRATA[i] = Math.sin(a * 6.2832) * 0.5 + Math.sin(a * 18.85 + 1.1) * 0.3
        + Math.sin(a * 43.98 + 0.4) * 0.16;
    }
  }

  /* Eight steps from near-black to a warm edge light. */
  var LEVELS = [0.26, 0.36, 0.48, 0.62, 0.8, 1.0, 1.25, 1.55];

  function quant(v) {
    var q = Math.round(v / 8) * 8;
    return q < 0 ? 0 : (q > 248 ? 248 : q);
  }

  function rampRow(depth, out, at) {
    var base = mixCol(rockAt(depth), [84, 90, 100], 0.46);
    for (var i = 0; i < 8; i += 1) {
      var lv = LEVELS[i];
      var c = scale(base, lv);
      c = mixCol(c, [4, 6, 12], (1 - (lv > 1 ? 1 : lv)) * 0.52);
      if (i > 5) { c = mixCol(c, [255, 226, 180], 0.13 + (i - 5) * 0.15); }
      out[at + i * 3] = quant(c[0]);
      out[at + i * 3 + 1] = quant(c[1]);
      out[at + i * 3 + 2] = quant(c[2]);
    }
  }

  function buildBand(bi) {
    initStrata();
    var top = bi * BAND_H;
    var cw = W;
    var c = canvas(cw, BAND_H);
    var g = c.getContext("2d");
    var img = g.createImageData(cw, BAND_H);
    var px = img.data;
    var ramp = new Uint8Array(BAND_H * 24);
    var haze = new Float32Array(cw);
    var x;
    var ry;

    for (ry = 0; ry < BAND_H; ry += 1) { rampRow((top + ry) / PX_PER_M, ramp, ry * 24); }
    for (x = 0; x < cw; x += 1) {
      var t = Math.abs(x / cw - 0.5) * 2;
      haze[x] = 0.05 + 0.1 * (1 - t);
    }
    /* dust hangs in the middle of the shaft, so the far face loses contrast */
    var base = rockAt((top + BAND_H * 0.5) / PX_PER_M);
    var fog = mixCol(scale(base, 0.7), [110, 108, 116], 0.35);
    var fogR = fog[0];
    var fogG = fog[1];
    var fogB = fog[2];
    var off = 0;

    /* a second, much larger grid gives big masses of rock: light and dark
       seams of ground hundreds of pixels across, not just small plates */
    var bw = Math.ceil(cw / 4);
    var bh = Math.ceil(BAND_H / 4);
    var coarse = new Float32Array(bw * bh);
    for (var by2 = 0; by2 < bh; by2 += 1) {
      for (var bx2 = 0; bx2 < bw; bx2 += 1) {
        var cxx = bx2 * 4 + 2;
        var cyy = top + by2 * 4 + 2;
        var bgx = (cxx / GRID2) | 0;
        var bgy = (cyy / GRID2) | 0;
        var cb = 1e9;
        var cbid = 0;
        for (var oy = -1; oy <= 1; oy += 1) {
          for (var ox = -1; ox <= 1; ox += 1) {
            var cpx = (bgx + ox) * GRID2 + hash2(bgx + ox, bgy + oy + 501) * GRID2;
            var cpy = (bgy + oy) * GRID2 + hash2(bgx + ox + 77, bgy + oy - 19) * GRID2;
            var ddx = cxx - cpx;
            var ddy = cyy - cpy;
            var ddd = ddx * ddx + ddy * ddy;
            if (ddd < cb) { cb = ddd; cbid = hash2(bgx + ox, bgy + oy + 501); }
          }
        }
        coarse[by2 * bw + bx2] = (cbid - 0.5) * 2;
      }
    }

    for (ry = 0; ry < BAND_H; ry += 1) {
      var wy = top + ry;
      var ll = wallL[wy < 0 ? 0 : (wy > WORLD_H - 1 ? WORLD_H - 1 : wy)] || 0;
      var rr = wallR[wy < 0 ? 0 : (wy > WORLD_H - 1 ? WORLD_H - 1 : wy)] || 0;
      var nearL = ll;
      var nearR = cw - rr;
      var rowAt = ry * 24;
      for (x = 0; x < cw; x += 1) {
        var gx = (x / GRID) | 0;
        var gy = (wy / GRID) | 0;
        var best = 1e9;
        var second = 1e9;
        var px0 = 0;
        var py0 = 0;
        var bid = 0;
        var gX;
        var gY;
        for (gY = gy - 1; gY <= gy + 1; gY += 1) {
          for (gX = gx - 1; gX <= gx + 1; gX += 1) {
            var r1 = hash2(gX, gY + 40);
            var cx0 = gX * GRID + r1 * GRID;
            var cy0 = gY * GRID + hash2(gX + 9173, gY - 31) * GRID;
            var dx = x - cx0;
            var dy = wy - cy0;
            var dd = dx * dx + dy * dy;
            if (dd < best) {
              second = best;
              best = dd;
              px0 = cx0;
              py0 = cy0;
              bid = r1;
            } else if (dd < second) {
              second = dd;
            }
          }
        }
        var d1 = Math.sqrt(best);
        var bd = (Math.sqrt(second) - d1) * 0.5;
        var relX = (px0 - x) / GRID;
        var relY = (py0 - wy) / GRID;
        var co = coarse[((ry >> 2) * bw) + (x >> 2)];
        /* one flat tone per plate, and one cut facet on its shadow side */
        var lvl = 2.45 + (bid - 0.5) * 3.3 + co * 1.3;
        var facet = relX + relY * 1.2;
        if (facet < -0.5) { lvl -= 0.9; } else if (facet > 0.55) { lvl += 0.5; }
        var strata = STRATA[(wy + ((bid * 173) | 0)) & 511];
        if (strata > 0.4) { lvl -= 0.7; }
        lvl -= (x / cw) * 1.9;
        var lit = relX + relY * 0.6 > 0;
        if (bd < 1.5 && bid > 0.36) {
          lvl = 0.05;
        } else if (bd < 3.1 && lit) {
          lvl += 2.1;
        } else if (bd < 3.1 && bid > 0.66) {
          lvl -= 1.15;
        } else if (bd < 6 && !lit) {
          lvl -= 0.35;
        }
        var gr = hash2(x + 131, wy * 7 + 17);
        if (gr > 0.977) { lvl += 1.0; } else if (gr < 0.02) { lvl -= 0.9; }

        var hz = haze[x];
        var near = x < nearL || x > nearR;
        if (near) {
          var lip = x < nearL ? nearL - x : x - nearR;
          lvl = 0.4 + (lvl - 2.7) * 1.0 - lip * 0.04;
          if (lip < 3) { lvl += 5.2; } else if (lip < 6) { lvl += 1.5; }
          hz = 0;
        } else {
          var edge = x - nearL < nearR - x ? x - nearL : nearR - x;
          if (edge < 22) { lvl -= (22 - edge) * 0.1; }
          lvl = 2.25 + (lvl - 2.7) * 0.95;
        }
        var li = lvl | 0;
        if (li < 0) { li = 0; } else if (li > 7) { li = 7; }
        var cr = ramp[rowAt + li * 3];
        var cg = ramp[rowAt + li * 3 + 1];
        var cb = ramp[rowAt + li * 3 + 2];
        if (hz > 0) {
          cr += (fogR - cr) * hz;
          cg += (fogG - cg) * hz;
          cb += (fogB - cb) * hz;
        }
        px[off] = cr;
        px[off + 1] = cg;
        px[off + 2] = cb;
        px[off + 3] = 255;
        off += 4;
      }
    }
    g.putImageData(img, 0, 0);
    coarseBand(g, top);
    detailBand(g, top, bi);
    return c;
  }

  /* Rock beds with a dark base line and a lit top, so the face has geology. */
  function coarseBand(g, top) {
    var i;
    var k;
    var sfirst = Math.floor((top - 40) / 104);
    var slast = Math.floor((top + BAND_H + 40) / 104);
    var rand = seeded(top * 0.37 + 3);
    for (i = sfirst; i <= slast; i += 1) {
      if (hash2(i, 31) < 0.36) { continue; }
      var st = i * 104 + Math.round(hash2(i, 32) * 62);
      var th = 5 + Math.round(hash2(i, 33) * 16);
      for (k = 0; k < th; k += 1) {
        var sy3 = st + k - top;
        if (sy3 < 0 || sy3 >= BAND_H) { continue; }
        g.fillStyle = "rgba(0,0,0,0.09)";
        g.fillRect(0, sy3, W, 1);
        if (k === 0) {
          g.fillStyle = "rgba(255,226,186,0.09)";
          g.fillRect(0, sy3, W, 1);
        }
        if (k === th - 1) {
          for (var xx = 0; xx < W; xx += 1) {
            var segY = Math.round(Math.sin(xx * 0.04 + i) * 2);
            g.fillStyle = "rgba(0,0,0,0.2)";
            g.fillRect(xx, sy3 + segY, 1, 1);
          }
        }
      }
      /* a few broken blocks along the bed */
      for (k = 0; k < 4; k += 1) {
        var bx = Math.round(rand() * W);
        var bw2 = 8 + Math.round(rand() * 22);
        var byy = st + Math.round(rand() * th) - top;
        if (byy < 0 || byy >= BAND_H) { continue; }
        g.fillStyle = "rgba(255,230,190,0.05)";
        g.fillRect(bx, byy, bw2, 1);
        g.fillStyle = "rgba(0,0,0,0.16)";
        g.fillRect(bx, byy + 1, bw2, 1);
      }
    }
  }

  /* Seams, cracks, wet streaks and mineral specks, drawn in whole pixels. */
  function detailBand(g, top, bi) {
    var rand = seeded(bi * 3.7 + 11);
    var cw = W;
    var i;
    var k;
    var y;

    if (hash2(bi, 91) > 0.34) {
      y = Math.round(rand() * BAND_H);
      var amp = 2 + rand() * 4;
      var ph = rand() * 6.28;
      var run = 0;
      while (run < cw) {
        var seg = 18 + Math.floor(rand() * 46);
        var gap = 6 + Math.floor(rand() * 22);
        for (k = run; k < Math.min(cw, run + seg); k += 1) {
          var sy = Math.round(y + Math.sin(k * 0.05 + ph) * amp);
          if (sy < 0 || sy >= BAND_H) { continue; }
          g.fillStyle = "rgba(0,0,0,0.42)";
          g.fillRect(k, sy, 1, 2);
          g.fillStyle = "rgba(255,226,180,0.1)";
          g.fillRect(k, sy + 2, 1, 1);
        }
        run += seg + gap;
      }
    }

    var cracks = 2 + Math.floor(rand() * 3);
    for (i = 0; i < cracks; i += 1) {
      var cx = Math.round(rand() * cw);
      var len = 20 + Math.floor(rand() * 74);
      var st = Math.round(rand() * (BAND_H - len));
      g.fillStyle = "rgba(0,0,0,0.42)";
      for (k = 0; k < len; k += 2) {
        var xx = cx + Math.round(Math.sin(k * 0.25 + i) * 2);
        g.fillRect(xx, st + k, 1, 2);
        if (k % 6 === 0) { g.fillRect(xx + 1, st + k, 1, 1); }
      }
      g.fillStyle = "rgba(255,230,190,0.08)";
      g.fillRect(cx + 1, st, 1, Math.min(6, len));
    }

    var wets = 1 + Math.floor(rand() * 3);
    for (i = 0; i < wets; i += 1) {
      var wx = Math.round(rand() * cw);
      var wl = 18 + Math.floor(rand() * 44);
      var wt = Math.round(rand() * (BAND_H - wl));
      var ww = 1 + Math.floor(rand() * 3);
      g.fillStyle = "rgba(10,16,20,0.3)";
      g.fillRect(wx, wt, ww, wl);
      g.fillStyle = "rgba(180,220,255,0.15)";
      g.fillRect(wx, wt, 1, Math.max(1, wl - 4));
      g.fillStyle = "rgba(0,0,0,0.24)";
      g.fillRect(wx - 1, wt + 3, 1, wl - 3);
    }

    for (i = 0; i < 14; i += 1) {
      var ox = Math.round(rand() * cw);
      var oy = Math.round(rand() * BAND_H);
      var warm = rand() > 0.72;
      g.fillStyle = warm ? "rgba(255,198,120,0.5)" : "rgba(150,200,230,0.26)";
      g.fillRect(ox, oy, 1, 1);
      if (warm && rand() > 0.6) { g.fillRect(ox + 1, oy, 1, 1); }
    }

    /* small stones pressed into the rock face, with a lit top */
    for (i = 0; i < 30; i += 1) {
      var sx2 = Math.round(rand() * cw);
      var sy4 = Math.round(rand() * BAND_H);
      var sw3 = 2 + Math.floor(rand() * 5);
      var sh3 = 3 + Math.floor(rand() * 6);
      g.fillStyle = "rgba(0,0,0,0.22)";
      g.fillRect(sx2, sy4, sw3, sh3);
      g.fillStyle = "rgba(255,226,186,0.06)";
      g.fillRect(sx2, sy4, sw3 - 1, 1);
      g.fillStyle = "rgba(0,0,0,0.3)";
      g.fillRect(sx2, sy4 + sh3, sw3 + 1, 1);
    }
  }

  function bandFor(bi) {
    var c = bands.get(bi);
    if (c) { return c; }
    c = buildBand(bi);
    bands.set(bi, c);
    bandOrder.push(bi);
    if (bandOrder.length > BAND_KEEP) { bands.delete(bandOrder.shift()); }
    return c;
  }

  function dropBands() {
    bands = new Map();
    bandOrder = [];
  }

  function drawWallBands(scroll) {
    var first = Math.floor(scroll / BAND_H);
    var last = Math.floor((scroll + H) / BAND_H);
    for (var bi = first; bi <= last; bi += 1) {
      viewCtx.drawImage(bandFor(bi), 0, bi * BAND_H - scroll);
    }
  }

  function drawFixed(g, w, item) {
    if (item.kind === "gallery") { drawGallery(g, w, item); }
    else if (item.kind === "tools") { drawToolWall(g, w, item); }
    else if (item.kind === "lamp") { drawPostLamp(g, w, item); }
    else if (item.kind === "pool") { drawPool(g, w, item); }
    else if (item.kind === "rubble") { drawRubble(g, w, item); }
    else if (item.kind === "stals") { drawStals(g, w, item); }
    else if (item.kind === "crystals") { drawCrystalPatch(g, w, item); }
  }

  function drawScene(now, scroll) {
    var g = viewCtx;
    var i;
    var top = scroll;
    var bottom = scroll + H;

    var bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, rgb(scale(rockAt(Math.max(0, top) / PX_PER_M), 0.42)));
    bg.addColorStop(1, rgb(scale(rockAt(Math.min(WORLD_H, bottom) / PX_PER_M), 0.28)));
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);

    drawWallBands(scroll);

    g.save();
    g.translate(0, -scroll);

    for (i = 0; i < items.length; i += 1) {
      var ch = items[i];
      if (ch.type !== "chamber") { continue; }
      if (ch.y + 260 < top || ch.y - 280 > bottom) { continue; }
      drawChamber(g, W, ch);
    }

    for (i = 0; i < items.length; i += 1) {
      var item = items[i];
      if (item.type === "chamber") { continue; }
      if (item.type === "ledge") {
        if (item.y + 46 < top || item.y - 24 > bottom) { continue; }
        drawLedge(g, W, item);
      } else if (item.type === "frame") {
        if (item.y + 70 < top || item.y - 14 > bottom) { continue; }
        drawFrame(g, W, item);
      } else if (item.type === "ladder") {
        if (item.y + item.len < top - 2 || item.y > bottom + 2) { continue; }
        drawLadder(g, W, item);
      } else if (item.type === "fall") {
        if (item.y + item.len < top || item.y > bottom) { continue; }
        drawFall(g, item);
      } else if (item.type === "landmark") {
        if (item.y + 150 < top || item.y - 180 > bottom) { continue; }
        drawLandmark(g, W, item);
      } else if (item.type === "prop") {
        if (item.y + 160 < top || item.y - 30 > bottom) { continue; }
        drawProp(g, W, item);
      } else if (item.type === "fixed") {
        if (item.y + 170 < top || item.y - 120 > bottom) { continue; }
        drawFixed(g, W, item);
      }
    }

    for (i = 0; i < items.length; i += 1) {
      var cr = items[i];
      if (cr.type !== "crystal") { continue; }
      if (cr.y + 30 < top || cr.y - 44 > bottom) { continue; }
      var cw = zoneWeight(cr.y / PX_PER_M, 3);
      if (cw < 0.02) { continue; }
      g.globalAlpha = cw;
      drawCrystalCluster(g, W, cr);
      g.globalAlpha = 1;
    }

    if (bottom > 5050) {
      drawRiver(g, W, Math.max(5050, top), Math.min(WORLD_H, bottom));
    }
    drawForeground(g, W, top, bottom);

    g.restore();

    /* the shaft mouth sits at the top of the view while you are near it */
    var portalA = clamp(1 - (s.shown - 90) / 150, 0, 1);
    if (portalA > 0.01) {
      g.globalAlpha = portalA;
      drawPortal(g, W);
      g.globalAlpha = 1;
    }

    /* the lamp is the only source: warm at its side, dark across the shaft */
    var wash = g.createLinearGradient(0, 0, W, 0);
    wash.addColorStop(0, "rgba(255,196,126,0.1)");
    wash.addColorStop(0.4, "rgba(255,180,110,0.02)");
    wash.addColorStop(1, "rgba(0,0,0,0.42)");
    g.fillStyle = wash;
    g.fillRect(0, 0, W, H);

    /* light bounces back off the rock near the lamp */
    var bx = W * 0.1;
    var by = s.lead + 40;
    var bounce = g.createRadialGradient(bx, by, 4, bx, by, Math.max(120, W * 0.5));
    bounce.addColorStop(0, "rgba(255,186,96,0.1)");
    bounce.addColorStop(0.55, "rgba(255,150,70,0.035)");
    bounce.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = bounce;
    g.fillRect(0, 0, W, H);
  }

  function drawLamp(now) {
    var mix = zoneMix(s.shown);
    var swing = Math.round(Math.sin(now / 900) * (1 + s.sway * 2));
    var x = Math.round(W * 0.1) + swing;
    /* the lamp hangs just below the card, so its light is always in view */
    var rope = Math.round(s.lead + 34);
    for (var y = 0; y < rope; y += 1) {
      viewCtx.fillStyle = (y & 3) === 0 ? "#4a3d2a" : "#7a6a4a";
      viewCtx.fillRect(x + 8, y, 1, 1);
    }
    var glowA = lampGlows[mix.a];
    var glowB = lampGlows[mix.b];
    var r = glowA ? glowA.width / 2 : 0;
    viewCtx.globalCompositeOperation = "lighter";
    if (glowA) {
      viewCtx.globalAlpha = (0.26 + 0.03 * Math.sin(now / 380)) * (1 - mix.t);
      viewCtx.drawImage(glowA, x + 8 - r, rope + 12 - r);
    }
    if (glowB && mix.b !== mix.a) {
      viewCtx.globalAlpha = (0.26 + 0.03 * Math.sin(now / 380)) * mix.t;
      viewCtx.drawImage(glowB, x + 8 - r, rope + 12 - r);
    }
    viewCtx.globalCompositeOperation = "source-over";
    viewCtx.globalAlpha = 1;
    var img = frameOf(LAMP, now);
    viewCtx.drawImage(img, x, rope, img.width * 2, img.height * 2);
  }

  function drawMotes(now, index) {
    var frame = Math.floor(now / 300);
    var step = quality === 0 ? 1 : (quality === 1 ? 2 : 3);
    for (var i = 0; i < motes.length; i += step) {
      var m = motes[i];
      m.y += m.sp * (0.4 + s.dust * 1.6);
      if (m.y > H) { m.y = 0; m.x = Math.floor(Math.random() * W); }
      viewCtx.globalAlpha = 0.5;
      if (index === 4) {
        viewCtx.fillStyle = frame % 2 === 0 ? "#ffb066" : "#ff7a3a";
        viewCtx.fillRect(m.x, Math.round(m.y), 1, 1);
      } else if (index === 2) {
        viewCtx.fillStyle = frame % 2 === 0 ? "#8fd3ff" : "#c2e8ff";
        viewCtx.fillRect(m.x, Math.round(m.y), 1, 1);
      } else {
        viewCtx.drawImage(DUST.frames[(frame + m.ph) % 4], m.x, Math.round(m.y));
      }
    }
    viewCtx.globalAlpha = 1;
  }

  function drawDrips(dt, index) {
    if (quality >= 2) { return; }
    if (index === 4) { return; }
    dripTimer -= dt;
    if (dripTimer <= 0) {
      dripTimer = 900 + Math.random() * 1400;
      drips.push({ x: Math.round(W * 0.08) + Math.floor(Math.random() * Math.round(W * 0.84)), y: Math.round(H * 0.2), age: 0 });
      if (drips.length > 6) { drips.shift(); }
    }
    for (var i = drips.length - 1; i >= 0; i -= 1) {
      var d = drips[i];
      d.age += dt;
      d.y += 1.1 * Math.min(2, dt / 16);
      var img = DRIP.frames[Math.min(2, Math.floor(d.age / 140))];
      viewCtx.drawImage(img, d.x, Math.round(d.y));
      if (d.y > H) { drips.splice(i, 1); }
    }
  }

  function drawGlints(now, scroll) {
    var w = zoneWeight(s.shown, 3);
    if (w < 0.05) { return; }
    for (var i = 0; i < glints.length; i += 1) {
      var g = glints[i];
      var yy = g.y - scroll;
      if (yy < 0 || yy >= H) { continue; }
      viewCtx.globalAlpha = (0.2 + 0.8 * Math.abs(Math.sin(now / 700 + g.ph))) * w;
      viewCtx.fillStyle = "#f6e6ff";
      viewCtx.fillRect(g.x, Math.round(yy), 1, 1);
    }
    viewCtx.globalAlpha = 1;
  }

  /* ---------------- palettes ---------------- */

  function setPalettes(list) {
    palettes = list || null;
  }

  function blendToken(a, b, t) {
    if (!a || !b) { return null; }
    var out = [];
    for (var i = 0; i < Math.max(a.length, b.length); i += 1) {
      var av = a[i] === undefined ? 1 : a[i];
      var bv = b[i] === undefined ? 1 : b[i];
      out.push(av + (bv - av) * t);
    }
    return out;
  }

  function paletteAt(mix) {
    if (!palettes) { return null; }
    var a = palettes[ZONES[mix.a].id];
    var b = palettes[ZONES[mix.b].id];
    if (!a || !b) { return null; }
    var out = {};
    for (var key in a) {
      if (!Object.prototype.hasOwnProperty.call(a, key)) { continue; }
      var value = blendToken(a[key], b[key], mix.t);
      if (!value) { continue; }
      var alpha = value.length > 3 ? value[3] : 1;
      out[key] = alpha < 0.999
        ? "rgba(" + Math.round(value[0]) + "," + Math.round(value[1]) + "," + Math.round(value[2]) + "," + Math.round(alpha * 1000) / 1000 + ")"
        : "rgb(" + Math.round(value[0]) + "," + Math.round(value[1]) + "," + Math.round(value[2]) + ")";
    }
    return out;
  }

  function pushPalette(now, force) {
    if (!paletteHandler || !palettes) { return; }
    var mix = zoneMix(s.shown);
    var zone = indexFor(s.shown);
    var tq = Math.round(mix.t * 40) / 40;
    if (!force) {
      if (now - lastPalAt < 40) { return; }
      if (zone === lastPalZone && tq === lastPalT) { return; }
    }
    lastPalAt = now;
    lastPalT = tq;
    lastPalZone = zone;
    paletteHandler(paletteAt(mix), ZONES[zone], tq);
  }

  /* ---------------- paint ---------------- */

  function render(now, dt) {
    var index = indexFor(s.shown);
    if (index !== s.zone) {
      s.zone = index;
      if (zoneHandler) { zoneHandler(ZONES[index]); }
    }

    s.lead += (s.leadTo - s.lead) * 0.12;
    if (Math.abs(s.leadTo - s.lead) < 0.5) { s.lead = s.leadTo; }
    var scroll = Math.round(s.shown * PX_PER_M - s.lead);

    var shakeX = 0;
    var shakeY = 0;
    if (s.shake > 0 && quality === 0) {
      shakeX = Math.round((Math.random() - 0.5) * s.shakePx);
      shakeY = Math.round((Math.random() - 0.5) * s.shakePx);
    }

    viewCtx.setTransform(1, 0, 0, 1, 0, 0);
    viewCtx.fillStyle = "#050302";
    viewCtx.fillRect(0, 0, W, H);
    if (shakeX || shakeY) { viewCtx.setTransform(1, 0, 0, 1, shakeX, shakeY); }

    drawScene(now, scroll);

    drawRopes(now, scroll);
    drawGlints(now, scroll);
    drawLamp(now);
    drawDrips(dt, index);
    drawMotes(now, index);

    if (vignette) {
      viewCtx.fillStyle = vignette;
      viewCtx.fillRect(0, 0, W, H);
    }
    if (s.flash > 0) {
      viewCtx.fillStyle = "rgba(255,236,180," + (s.flash * 0.4).toFixed(3) + ")";
      viewCtx.fillRect(0, 0, W, H);
    }

    pushPalette(now, false);
  }

  var running = false;

  function wake() {
    if (running || document.hidden) { return; }
    running = true;
    s.t = 0;
    requestAnimationFrame(loop);
  }

  function loop(now) {
    if (document.hidden) { running = false; return; }
    if (!s.t) { s.t = now; }
    var dt = Math.min(60, now - s.t);
    s.t = now;

    if (cam.on) {
      var p = Math.min(1, (now - cam.start) / cam.dur);
      var e = 1 - Math.pow(1 - p, 3) + Math.sin(p * Math.PI) * 0.03;
      s.shown = cam.from + (cam.to - cam.from) * e;
      if (p >= 1) {
        cam.on = false;
        s.shown = cam.to;
        var land = cam.onLand;
        cam.onLand = null;
        if (land) { land(); }
      }
    } else {
      s.shown += (s.depth - s.shown) * Math.min(1, dt / (caveView ? 70 : 180));
      if (Math.abs(s.depth - s.shown) < 0.4) { s.shown = s.depth; }
    }

    if (s.flash > 0) { s.flash = Math.max(0, s.flash - dt / 260); }
    if (s.shake > 0) { s.shake = Math.max(0, s.shake - dt); }
    if (s.sway > 0) { s.sway = Math.max(0, s.sway - dt / 1400); }
    if (s.dust > 0) { s.dust = Math.max(0, s.dust - dt / 900); }
    sampleFrame(dt);

    try { render(now, dt); } catch (error) { window.__ART_ERROR = String((error && error.stack) || error); running = false; return; }

    requestAnimationFrame(loop);
  }

  var lastCW = 0;
  var lastCH = 0;
  var resizeTimer = 0;

  function onResize() {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(function () {
      try { resize(); } catch (error) { running = false; }
    }, 150);
  }

  function resize() {
    var cw = document.documentElement.clientWidth || window.innerWidth;
    var ch = window.innerHeight;
    if (cw === lastCW && ch === lastCH) { return; }

    /* One art pixel is one CSS pixel on a phone, so the art carries detail.
       Wider screens step up the scale to keep the bake and the frame cheap. */
    var k = cw <= 520 ? 1 : (cw <= 900 ? 2 : (cw <= 1400 ? 3 : 4));
    var nextW = Math.max(150, Math.floor(cw / k));
    var oldW = W;
    lastCW = cw;
    lastCH = ch;
    W = nextW;
    H = Math.max(180, Math.floor(ch / k));
    if (!caveView && !s.leadTo) { s.leadTo = Math.round(H * 0.56); s.lead = s.leadTo; }

    view.width = W;
    view.height = H;
    view.style.width = (W * k) + "px";
    view.style.height = (H * k) + "px";
    view.style.left = Math.floor((cw - W * k) / 2) + "px";
    viewCtx = view.getContext("2d");
    viewCtx.imageSmoothingEnabled = false;

    if (!wallL.length || W !== oldW) {
      dropBands();
      initStrata();
      buildWalls(W, WORLD_H);
      buildItems(W);
    }
    buildGlows();
    buildVignette();
    seedScene();
    s.zone = -1;
    lastPalT = -1;
    lastPalZone = -1;
    qWarm = 30;
    qCount = 0;
    qLate = 0;
    qTotal = 0;
    wake();
  }

  function init(element) {
    view = element;
    viewCtx = view.getContext("2d", { alpha: false });
    resize();
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", wake);
    wake();
  }

  /* Hidden cave view: the whole frame is cave art, no card overhead. The
     camera sits at the top of the view, so depth 0 is the surface at the
     top of the screen and 7,000 m is the lava floor. */
  function enterCave(metres) {
    if (!caveView) {
      caveView = true;
      caveLead = s.leadTo || Math.round(H * 0.56);
    }
    cam.on = false;
    cam.onLand = null;
    s.leadTo = 0;
    s.lead = 0;
    s.flash = 0;
    s.shake = 0;
    s.sway = 0;
    s.dust = 0;
    var at = clamp(metres || 0, 0, MAX_DEPTH);
    s.depth = at;
    s.shown = at;
    /* The page hides its scrollbar gutter for this view, so the cave gains
       the full screen width. Pick that width up at once. */
    resize();
    buildVignette();
    syncPalette();
    wake();
  }

  function leaveCave() {
    if (!caveView) { return; }
    caveView = false;
    s.leadTo = caveLead || Math.round(H * 0.56);
    s.lead = s.leadTo;
    resize();
    buildVignette();
    wake();
  }

  function caveAt(metres) {
    if (!caveView) { return; }
    s.depth = clamp(metres, 0, MAX_DEPTH);
    cam.on = false;
    cam.onLand = null;
    wake();
  }

  function setLead(px) {
    var next = clamp(Math.round(px), Math.round(H * 0.3), Math.round(H * 0.92));
    if (Math.abs(next - s.leadTo) < 6) { return; }
    s.leadTo = next;
    buildVignette();
    wake();
  }

  function syncPalette(now) {
    pushPalette(now || performance.now(), true);
  }

  function setDepth(metres) {
    s.depth = Math.max(0, Math.min(MAX_DEPTH, metres));
    s.shown = s.depth;
    cam.on = false;
    cam.onLand = null;
    syncPalette();
    wake();
  }

  function descendTo(metres, ms, onLand) {
    var target = Math.max(0, Math.min(MAX_DEPTH, metres));
    cam.from = s.shown;
    cam.to = target;
    cam.start = performance.now();
    cam.dur = ms || 1500;
    cam.on = true;
    cam.onLand = onLand || null;
    s.depth = target;
    s.dust = 1;
    s.sway = 3;
    wake();
  }

  /* a small warm bloom; the score is saved before this is called */
  function hit(strong) {
    s.flash = 0.6;
    s.dust = 1;
    if (strong) { s.shake = 150; s.shakePx = 3; }
  }

  function sway(px) { s.sway = Math.max(s.sway, px || 2); wake(); }
  function shake(px) { s.shake = 150; s.shakePx = px || 3; wake(); }
  function puff() { s.dust = 1; wake(); }

  function reset() {
    s.depth = 0;
    s.shown = 0;
    s.flash = 0;
    s.shake = 0;
    cam.on = false;
    s.sway = 0;
    s.dust = 0;
    syncPalette();
  }

  return {
    init: init,
    setDepth: setDepth,
    setLead: setLead,
    descendTo: descendTo,
    hit: hit,
    shake: shake,
    sway: sway,
    puff: puff,
    reset: reset,
    enterCave: enterCave,
    leaveCave: leaveCave,
    caveAt: caveAt,
    onZone: function (fn) { zoneHandler = fn; },
    onPalette: function (fn) { paletteHandler = fn; },
    setPalettes: setPalettes,
    syncPalette: syncPalette,
    quality: function () { return quality; },
    guard: function () { return { quality: quality, count: qCount, late: qLate, total: qTotal, warm: qWarm, avg: qCount ? qTotal / qCount : 0 }; },
    depth: function () { return s.shown; },
    zoneAt: zoneFor,
    world: function () { return { w: W, h: H, worldH: WORLD_H, maxDepth: MAX_DEPTH, tiles: 0, pxPerM: PX_PER_M }; }
  };
})();
} catch (error) {
  window.__ART_ERROR = String((error && error.stack) || error);
  window.Art = null;
}
/* QUIRK question bank. Three pools: plain (a), place (b), award (c).
   Every question accepts answers in all six tiers, so it can score at any depth. */
/* Compact bank: one row [question, hint, grit|shale|quartz|silver|gold|quirk].
   makeBank expands it into the question objects the game uses. */
function makeBank(rows) {
  var names = ["grit", "shale", "quartz", "silver", "gold", "quirk"];
  return rows.map(function (row) {
    var answers = {}, groups = row[2].split(";"), i, j, keys;
    for (i = 0; i < groups.length; i += 1) {
      keys = groups[i] ? groups[i].split("|") : [];
      for (j = 0; j < keys.length; j += 1) { answers[keys[j]] = names[i]; }
    }
    return { q: row[0], hint: row[1], answers: answers };
  });
}
var BANK = {"a":[["Name a metal.","Pick a metal element.","iron;aluminium|aluminum|copper|gold;calcium|lead|mercury|nickel|silver|sodium|tin|zinc;chromium|cobalt|lithium|magnesium|manganese|platinum|potassium|titanium|uranium;bismuth|cadmium|gallium|iridium|osmium|palladium|tungsten|vanadium|zirconium;dysprosium|gadolinium|hafnium|indium|molybdenum|neodymium|niobium|rhenium|rhodium|scandium|tantalum|yttrium"],["Name a board game.","A game played on a board, not on a screen.","chess|monopoly;checkers|clue|cluedo|draughts|ludo|risk|scrabble|snakes and ladders|snakesandladders|sorry;backgammon|blokus|carrom|catan|dominion|go|mahjong|othello|parcheesi|reversi|settlers of catan|splendor|ticket to ride;7 wonders|agricola|azul|carcassonne|dixit|hanabi|pandemic|power grid|puerto rico|scythe|wingspan;brass birmingham|cascadia|everdell|gloomhaven|root|spirit island|terraforming mars|twilight struggle;ark nova|die macher|dominant species|food chain magnate|here i stand|nine men s morris|nine mens morris|roads and boats|senet|through the ages|tigris and euphrates|twilight imperium|war of the ring"],["Name a fruit.","Any fruit, from the common to the strange.","apple|banana|orange;grape|mango|peach|pear|strawberry|watermelon;blueberry|cherry|coconut|grapefruit|kiwi|lemon|lime|pineapple|plum|raspberry;apricot|avocado|berries|berry|blackberry|cranberry|fig|melon|nectarine|papaya|pomegranate;custard apple|dragon fruit|guava|lychee|passion fruit|persimmon|plantain|quince|starfruit|tamarind;african horned melon|breadfruit|cherimoya|durian|jackfruit|longan|mangosteen|rambutan|salak|sapodilla"],["Name a musical instrument.","Anything played to make music.","drums|guitar|piano;bass|cello|flute|saxophone|trumpet|violin;banjo|bassoon|clarinet|harmonica|harp|oboe|trombone|tuba|ukulele|viola;accordion|bagpipes|french horn|harpsichord|mandolin|marimba|organ|recorder|sitar|xylophone;balalaika|bouzouki|concertina|didgeridoo|duduk|erhu|kalimba|lute|shamisen|theremin;berimbau|clavichord|dulcimer|glass harmonica|hurdy gurdy|jaw harp|kora|mbira|ondes martenot|waterphone"],["Name a vegetable.","Any vegetable, raw or cooked.","broccoli|carrot|lettuce|onion|potato|tomato;bean|cabbage|corn|cucumber|mushroom|pea|pepper|spinach;beetroot|cauliflower|celery|courgette|pumpkin|radish|turnip|zucchini;artichoke|asparagus|aubergine|bell pepper|capsicum|eggplant|garlic|leek;brussels sprouts|ginger|kale|okra|sprouts|sweet potato;butternut squash|kohlrabi|parsnip|romanesco"],["Name a dog breed.","A breed, not a dog's name.","beagle|bulldog|german shepherd|husky|labrador|poodle|pug;border collie|boxer|chihuahua|dachshund|dalmatian|golden retriever|great dane|rottweiler|shih tzu;cocker spaniel|collie|corgi|doberman|french bulldog|mastiff|pomeranian;akita|bichon frise|cavalier|greyhound|shar pei|springer spaniel|staffordshire bull terrier|staffy|weimaraner;bernese mountain dog|newfoundland|saint bernard|samoyed|shiba inu|st bernard|vizsla;komondor|maltese|papillon|saluki"],["Name a flower.","Any flower you know by name.","daisy|lily|orchid|rose|sunflower|tulip;carnation|chrysanthemum|dahlia|iris|lavender|peony|poppy|violet;bluebell|daffodil|foxglove|freesia|geranium|hyacinth|marigold|snowdrop;begonia|jasmine|lilac|lotus|magnolia|pansy|petunia|primrose;azalea|baby s breath|babys breath|camellia|clematis|sweet pea;corpse flower|forget me not|lily of the valley|protea"],["Name a tree.","Any kind of tree.","birch|cedar|maple|oak|palm|pine|redwood|willow;apple|ash|beech|cherry|elm|fig|fir|olive|poplar|spruce;chestnut|coconut|cypress|lemon|orange|peach|pear|plum|sycamore|walnut;acacia|banana|eucalyptus|juniper|larch|magnolia|mahogany|mangrove|rowan|teak;alder|apple tree|cherry tree|fig tree|hawthorn|holly|olive tree;banyan|baobab|ginkgo|sequoia"],["Name a bird.","Any bird, common or not.","eagle|owl|parrot|penguin|pigeon|robin|sparrow;chicken|crow|duck|flamingo|goose|hummingbird|peacock|swan|turkey;emu|falcon|hawk|magpie|ostrich|seagull|starling|vulture|woodpecker;budgie|canary|crane|dove|heron|kingfisher|pelican|raven|stork;cuckoo|finch|jay|kiwi|pheasant|swallow|wren;cockatoo|macaw|puffin|toucan"],["Name a sport.","A sport people play or watch.","basketball|cricket|football|golf|hockey|rugby|tennis|volleyball;badminton|baseball|boxing|cycling|running|skiing|swimming|table tennis;archery|gymnastics|judo|karate|skating|snowboarding|surfing|wrestling;climbing|darts|handball|polo|rowing|sailing|snooker|squash;billiards|bowling|lacrosse|netball|pool|skateboarding;curling|fencing|rounders|taekwondo"],["Name a car brand.","A maker of cars.","audi|bmw|ford|honda|mercedes|nissan|porsche|toyota|volkswagen;chevrolet|chrysler|dodge|ferrari|hyundai|jeep|kia|mazda|subaru|tesla|volvo;alfa romeo|bentley|citroen|fiat|jaguar|lamborghini|land rover|mini|peugeot|renault|rolls royce;aston martin|buick|cadillac|lexus|maserati|mclaren|mitsubishi|opel|seat|skoda|suzuki;bugatti|byd|dacia|daewoo|holden|lada|lotus|saab;koenigsegg|pagani|polestar|rivian"],["Name a colour.","Any colour with a name.","black|blue|brown|green|orange|pink|purple|red|yellow;cyan|gold|gray|grey|indigo|teal|turquoise|violet|white;beige|bronze|cream|lime|magenta|maroon|navy|olive|silver;amber|aqua|coral|crimson|lavender|lilac|peach|salmon|scarlet;charcoal|copper|ivory|mauve|mint|plum|tan;burgundy|chartreuse|rose|vermilion"],["Name a gemstone.","A stone used in jewellery.","diamond|emerald|ruby;amethyst|jade|opal|pearl|sapphire|topaz;aquamarine|citrine|garnet|moonstone|onyx|turquoise;amber|coral|lapis lazuli|malachite|obsidian|tourmaline;agate|alexandrite|quartz|tanzanite;labradorite|peridot|spinel"],["Name a dance.","A dance people do.","ballet|hip hop|salsa|tango|waltz;bolero|flamenco|foxtrot|mambo|rumba|samba|swing;cha cha|contemporary|jazz|jive|polka|quickstep|tap;breakdance|conga|line dance|macarena|moonwalk|square dance|twist;bachata|ballroom|disco|merengue|street dance;bharatanatyam|capoeira|kathak"],["Name a pizza topping.","Something that goes on a pizza.","cheese|ham|mushroom|pepperoni|pineapple;anchovy|artichoke|bacon|olives|onion|pepper|sausage;beef|bell pepper|capsicum|chicken|chili|peppers|salami;basil|chilli|corn|garlic|jalapeno|spinach|tomato;egg|feta|mozzarella|parmesan|tuna;arugula|prosciutto|rocket|truffle"],["Name an ice cream flavour.","A flavour you can buy.","chocolate|mint|strawberry|vanilla;banana|blueberry|caramel|coffee|mango|pistachio|raspberry;bubblegum|coconut|cookie dough|cookies and cream|cotton candy|lemon|peanut butter;almond|cherry|hazelnut|passion fruit|peach|salted caramel|tiramisu;chocolate chip|matcha|mint choc chip|neapolitan|rum raisin;black sesame|lavender|stracciatella"],["Name a school subject.","A subject taught at school.","art|english|geography|history|math|maths|physics|science;biology|chemistry|computing|drama|ict|music|pe|physical education;civics|french|german|latin|literature|religious studies|social studies|spanish;accounting|business studies|calculus|cooking|design technology|economics|philosophy|statistics;handwriting|health|reading|sociology|spelling|writing;home economics|metalwork|psychology|woodwork"],["Name a kitchen utensil.","A tool used in the kitchen.","fork|knife|ladle|pan|pot|spatula|spoon|whisk;bowl|colander|frying pan|grater|mortar|peeler|pestle|saucepan|tongs|wok;baking tray|chopping board|chopsticks|jug|mixing bowl|plate|rolling pin|scissors|sieve|tray;bottle opener|can opener|corkscrew|funnel|garlic press|measuring cup|potato masher|scales|strainer|thermometer;cleaver|cup|juicer|pastry brush|slotted spoon|wooden spoon|zester;kitchen scissors|mandoline|mezzaluna|mug"],["Name a tool.","A tool for making or fixing.","chisel|drill|hammer|level|pliers|saw|screwdriver|wrench;clamp|crowbar|file|plane|ratchet|sander|socket|spanner|vice;axe|hatchet|hoe|mallet|pickaxe|rake|shovel|spade|trowel;awl|bolt cutter|chainsaw|hacksaw|jigsaw|nail gun|punch|staple gun|tape measure;box cutter|pick|secateurs|sledgehammer|square|stanley knife|utility knife;auger|multimeter|router|soldering iron"],["Name an insect.","A small creature with six legs.","ant|bee|beetle|butterfly|fly|mosquito;cicada|dragonfly|grasshopper|ladybird|ladybug|mantis|moth;caterpillar|cockroach|cricket|earwig|hornet|termite|wasp;aphid|firefly|flea|glowworm|louse|mite|tick;bumblebee|hoverfly|locust|mayfly|silverfish|weevil;centipede|dung beetle|millipede|stag beetle"],["Name a sea creature.","An animal that lives in the sea.","crab|dolphin|fish|jellyfish|octopus|shark|whale;lobster|manta ray|narwhal|prawn|seahorse|shrimp|squid|starfish|stingray|turtle;clam|cod|eel|mussel|otter|oyster|scallop|sea urchin|seal|walrus;angelfish|barracuda|clownfish|cuttlefish|marlin|pufferfish|salmon|sea lion|swordfish|tuna;blue whale|great white|hammerhead|humpback|killer whale|manatee|orca;anemone|goldfish|moray|nautilus"],["Name a language.","A language people speak.","arabic|cantonese|english|french|german|hindi|italian|japanese|korean|mandarin|portuguese|russian|spanish|urdu;bengali|farsi|greek|hebrew|indonesian|malay|persian|punjabi|tamil|telugu|thai|turkish|vietnamese;czech|danish|dutch|finnish|hungarian|irish|latin|norwegian|polish|romanian|swedish|ukrainian|welsh;afrikaans|burmese|catalan|gaelic|gujarati|kannada|kazakh|khmer|malayalam|marathi|mongolian|sinhala|tagalog;amharic|basque|esperanto|hausa|igbo|somali|swahili|xhosa|yoruba|zulu;kurdish|pashto|sign language|yiddish"],["Name a soft drink.","A fizzy or sweet drink.","coca cola|coke|dr pepper|fanta|pepsi|sprite;7 up|7up|cream soda|ginger ale|lemonade|limeade|orangeade|root beer|tonic water;coke zero|cola|diet coke|mello yello|mountain dew|pepsi max|perrier|schweppes|sierra mist;appletiser|gatorade|lucozade|monster|powerade|red bull|ribena|rockstar|san pellegrino;club soda|fresca|seltzer|soda water|sparkling water|squirt|vimto;chinotto|dandelion and burdock|irn bru|tizer"],["Name a cheese.","A cheese you can name.","brie|cheddar|feta|gouda|mozzarella|parmesan;blue cheese|camembert|edam|emmental|gruyere|manchego|pecorino|stilton|swiss;cottage cheese|cream cheese|halloumi|havarti|mascarpone|paneer|provolone|ricotta|roquefort;caerphilly|cheshire|double gloucester|fontina|gorgonzola|lancashire|red leicester|taleggio|wensleydale;american cheese|asiago|burrata|monterey jack|pepper jack|romano;caciocavallo|colby|limburger|muenster"],["Name a hat.","Something you wear on your head.","beanie|beret|bowler|cap|fedora;baseball cap|cowboy hat|deerstalker|fez|panama|sombrero|top hat|trilby;boater|bonnet|bucket hat|flat cap|hood|pork pie|sun hat|turban;cloche|hard hat|helmet|kippah|mitre|pillbox|straw hat|yarmulke;balaclava|bandana|headband|snood|ushanka|visor;bicorne|snapback|tricorne|trucker hat"],["Name a piece of furniture.","Something in a room you use.","bed|bookshelf|chair|desk|dresser|sofa|table|wardrobe;armchair|bench|cabinet|chaise longue|chest of drawers|couch|drawer|sideboard|stool;bedside table|bunk bed|coffee table|dining table|footstool|futon|ottoman|recliner|rocking chair;bookcase|coat rack|cot|crib|cupboard|high chair|shoe rack|tv stand|vanity;loveseat|mattress|pouffe|rack|sectional|shelf|side table;davenport|escritoire|filing cabinet|stand"],["Name a home appliance.","A machine for the home.","blender|dishwasher|fridge|kettle|microwave|oven|toaster|washing machine;air fryer|coffee machine|dryer|food processor|freezer|hoover|iron|sewing machine|vacuum|vacuum cleaner;espresso machine|fan|grinder|hand mixer|juicer|mixer|pressure cooker|rice cooker|slow cooker|stand mixer;air conditioner|boiler|bread maker|deep fryer|dehumidifier|extractor fan|heater|humidifier|range hood|water heater;air purifier|clothes dryer|electric toothbrush|hair dryer|hair straightener|ice cream maker|tumble dryer;ceiling fan|sous vide|space heater|thermomix"],["Name a superhero.","A hero from comics or films.","batman|iron man|spider man|spiderman|superman|wonder woman;aquaman|black widow|captain america|flash|green arrow|green lantern|hulk|thor;ant man|black panther|captain marvel|doctor strange|hawkeye|scarlet witch|vision|wasp;cyclops|daredevil|jean grey|professor x|punisher|quicksilver|storm|wolverine;deadpool|hellboy|nightwing|robin|supergirl|venom;batgirl|martian manhunter|shazam|squirrel girl"],["Name a kind of music.","A genre of music.","blues|classical|country|folk|hip hop|jazz|pop|rap|reggae|rock;baroque|bluegrass|drill|emo|heavy metal|metal|punk|reggaeton|rock and roll|trap;calypso|dancehall|disco|funk|house|lo fi|opera|r b|rhythm and blues|soul;alternative|drum and bass|dubstep|edm|electronic|grime|grunge|indie|techno|trance;bossa nova|gospel|j pop|k pop|latin|salsa|ska|swing;afrobeat|ambient|shoegaze|vaporwave"],["Name a breakfast food.","Something people eat in the morning.","bacon|bagel|cereal|croissant|eggs|pancakes|porridge|toast|waffles|yogurt;coffee|fruit|granola|hash browns|muesli|oatmeal|orange juice|sausage|tea|yoghurt;boiled eggs|crumpet|english muffin|french toast|fried eggs|muffin|omelette|poached eggs|scone|scrambled eggs;apple|avocado toast|banana|beans on toast|danish|doughnut|huevos rancheros|kippers|shakshuka|smoothie;berries|cinnamon roll|donut|fry up|full english|granola bar|orange|pop tart;congee|hash brown|iced coffee|kedgeree"],["Name a toy.","Something a child plays with.","ball|car|doll|kite|lego|puzzle|teddy bear|train|yo yo|yoyo;action figure|barbie|frisbee|hot wheels|kaleidoscope|matchbox|playmobil|rubik s cube|spinning top|train set;building blocks|hula hoop|jacks|marble|play doh|rocking horse|skipping rope|slime|toy car|toy train;bubble wand|dollhouse|drone|jack in the box|plush|remote control car|robot|stuffed animal|water gun|wooden blocks;abacus|model kit|nerf gun|rag doll|soft toy|stuffed toy|toy soldiers|trading cards;beyblade|diabolo|pokemon cards|whirligig"],["Name a kind of weather.","A type of weather.","fog|rain|rainy|snow|storm|sun|sunny|wind;clear|cold|drizzle|hail|hot|sleet|snowy|thunder|tornado|windy;cloudy|dry|freezing|humid|monsoon|muggy|overcast|sunshine|warm|wet;blizzard|cyclone|frost|gale|heatwave|humidity|hurricane|lightning|mist|typhoon;dew|downpour|dust storm|rainbow|sandstorm|showers|smog|thunderstorm;breeze|graupel|haboob|squall"],["Name a card game.","A game played with a pack of cards.","blackjack|go fish|poker|snap|uno;bridge|cheat|crazy eights|hearts|old maid|rummy|sevens|solitaire|spades|war;baccarat|canasta|cribbage|euchre;gin rummy|pinochle|skat;patience|whist;spit"],["Name a video game.","A game played on a screen.","fortnite|mario|minecraft|pac man|tetris;among us|call of duty|fifa|grand theft auto|mortal kombat|overwatch|pokemon|sonic|street fighter|zelda;animal crossing|god of war|halo|last of us|league of legends|roblox;dark souls|red dead redemption 2|witcher 3;final fantasy|half life;katamari damacy"],["Name a TV show.","A programme with episodes.","breaking bad|friends|game of thrones|office|simpsons;crown|doctor who|grey s anatomy|lost|seinfeld|sherlock|sopranos|star trek|stranger things|wire;black mirror|mad men|twin peaks|west wing;deadwood|twilight zone|x files;fleabag|leftovers;prisoner"],["Name a singer.","A person who sings.","adele|beyonce|ed sheeran|elvis presley|taylor swift;bob dylan|elton john|frank sinatra|freddie mercury|lady gaga|madonna|michael jackson|prince|rihanna|whitney houston;aretha franklin|ariana grande|billie eilish|david bowie|johnny cash|stevie wonder;bob marley|bruce springsteen|kate bush;nina simone|tom waits;bjork"],["Name a band.","A group that plays music.","abba|beatles|nirvana|queen|u2;ac dc|coldplay|fleetwood mac|guns n roses|led zeppelin|metallica|pink floyd|radiohead|rolling stones|who;aerosmith|black sabbath|clash|doors|green day;joy division|pearl jam|smiths;sonic youth|velvet underground;can"],["Name a book.","A book people know.","bible|harry potter|hobbit|lord of the rings|pride and prejudice;1984|catcher in the rye|dracula|frankenstein|great gatsby|jane eyre|moby dick|to kill a mockingbird|war and peace|wuthering heights;brave new world|crime and punishment|da vinci code|don quixote|hunger games|picture of dorian gray;beloved|middlemarch|ulysses;gravity s rainbow|infinite jest;recognitions"],["Name a dessert.","Something sweet after a meal.","apple pie|cake|cheesecake|chocolate|ice cream;biscuit|brownie|cookie|custard|donut|doughnut|jelly|pie|pudding|tiramisu;baklava|creme brulee|macaron|meringue;panna cotta|profiteroles|sticky toffee pudding;crepes suzette|tarte tatin;baked alaska"],["Name a sandwich filling.","Something between two slices of bread.","cheese|chicken|egg|ham|tuna;bacon|beef|cucumber|jam|lettuce|peanut butter|pickle|salmon|tomato|turkey;avocado|hummus|pastrami|prawn;brie|coronation chicken|cranberry;falafel|salami;marmite"],["Name a pasta shape.","A shape of pasta.","fusilli|lasagne|macaroni|penne|spaghetti;cannelloni|farfalle|fettuccine|gnocchi|lasagna|linguine|ravioli|rigatoni|tagliatelle|tortellini;bucatini|conchiglie|orecchiette|pappardelle;campanelle|cavatelli|strozzapreti;pici|trofie;fregola"],["Name a bread.","A loaf or a flat bread.","baguette|brown bread|sourdough|toast|white bread;bagel|brioche|ciabatta|croissant|focaccia|naan|pita|rye|tortilla|wholemeal;bannock|challah|cornbread|soda bread|whole wheat|whole wheat bread;fougasse|pain de campagne|pumpernickel;injera|lavash;matzo"],["Name a cocktail.","A mixed alcoholic drink.","cosmopolitan|margarita|martini|mojito|pina colada;aperol spritz|bloody mary|daiquiri|gin and tonic|mai tai|manhattan|moscow mule|negroni|old fashioned|whiskey sour;boulevardier|espresso martini|paloma|sazerac|sidecar;aviation|clover club|corpse reviver;last word|penicillin;bijou"],["Name a coffee drink.","A drink made with coffee.","americano|cappuccino|espresso|flat white|latte;black coffee|cortado|decaf|filter coffee|iced coffee|instant coffee|lungo|macchiato|mocha|ristretto;affogato|cafe au lait|turkish coffee|vienna coffee;bulletproof coffee|irish coffee|red eye;cold brew|nitro cold brew;yuanyang"],["Name a snack.","A small food between meals.","chips|chocolate|crisps|nuts|popcorn;biscuits|cheese|cookies|crackers|fruit|granola bar|pretzels|trail mix|yoghurt|yogurt;hummus|olives|pork scratchings|rice cakes;beef jerky|edamame|seaweed;scotch egg|wasabi peas;pork pie"],["Name a fast food chain.","A chain that sells fast food.","burger king|kfc|mcdonalds|pizza hut|subway;chipotle|domino s|dunkin|five guys|greggs|nando s|popeyes|starbucks|taco bell|wendy s;chick fil a|in n out|panera|shake shack;culver s|sonic|whataburger;hesburger|jollibee;mos burger"],["Name a supermarket.","A shop that sells food.","aldi|asda|lidl|tesco|walmart;carrefour|coop|costco|kroger|morrisons|sainsbury s|target|trader joe s|waitrose|whole foods;albertsons|marks and spencer|publix|safeway;h e b|wegmans|woolworths;jumbo|migros;rema 1000"],["Name a job.","Work a person does.","doctor|firefighter|nurse|police officer|teacher;accountant|builder|chef|electrician|engineer|farmer|lawyer|mechanic|plumber|waiter;architect|dentist|pharmacist|pilot;journalist|scientist|vet;paramedic|surveyor;actuary"],["Name a football team.","A club that plays football.","arsenal|chelsea|liverpool|manchester united|real madrid;ac milan|ajax|barcelona|bayern munich|celtic|inter milan|juventus|manchester city|psg|tottenham;atletico madrid|borussia dortmund|dallas cowboys|napoli|roma;benfica|galatasaray|porto;boca juniors|river plate;deportivo la coruna"],["Name an airline.","A company that flies people.","british airways|delta|easyjet|emirates|ryanair;air france|american airlines|cathay pacific|jetblue|klm|lufthansa|qantas|singapore airlines|united airlines|virgin atlantic;etihad|qatar airways|southwest|swiss|turkish airlines;air canada|ana|jal;ethiopian airlines|iberia;garuda indonesia"],["Name a currency.","Money used in a country.","dollar|euro|pound|rupee|yen;dirham|franc|krone|lira|peso|real|rouble|ruble|won|yuan;baht|rand|ringgit|riyal;forint|koruna|zloty;dinar|shekel;kyat"],["Name a crisp flavour.","A flavour of potato crisps.","cheese and onion|prawn cocktail|ready salted|salt and pepper|salt and vinegar;barbecue|beef|chicken|chili|chilli|paprika|pickled onion|smoky bacon|sour cream and onion|tomato ketchup|worcester sauce;flame grilled steak|mature cheddar and onion|sea salt and cider vinegar|sweet chilli and sour cream|worcestershire|worcestershire sauce;jalapeno|truffle|wasabi;grilled chorizo|maple bacon;roast ox"],["Name a holiday.","A day or season people celebrate.","christmas|easter|halloween|new year|thanksgiving;boxing day|chinese new year|diwali|eid|father s day|hanukkah|independence day|mother s day|st patrick s day|valentine s day;day of the dead|easter monday|mardi gras|ramadan;passover|rosh hashanah|vaisakhi;carnival|holi;nowruz"],["Name a shape.","A form with a name.","circle|oval|rectangle|square|triangle;cone|cube|cylinder|diamond|heart|hexagon|octagon|pentagon|sphere|star;parallelogram|rhombus|trapezium|trapezoid;heptagon|nonagon|pyramid;decagon|dodecahedron;tesseract"],["Name a body part.","A part of the body.","eye|foot|hand|head|nose;arm|back|ear|finger|heart|knee|leg|mouth|neck|shoulder;brain|kidney|liver|lung|skin|stomach;ankle|elbow|wrist;pancreas|spleen;diaphragm"],["Name a disease.","An illness with a name.","cancer|chickenpox|cold|flu|measles;aids|arthritis|asthma|covid|diabetes|hiv|malaria|polio|smallpox|tuberculosis;alzheimer s|cholera|hepatitis|parkinson s|rabies|stroke|typhoid;leprosy|plague|yellow fever;ebola|zika;guinea worm"],["Name a weapon.","A thing used to fight.","bomb|bow and arrow|gun|knife|sword;axe|cannon|club|grenade|mace|missile|pistol|rifle|spear|tank;bow|crossbow|halberd|katana|rapier;flamethrower|machine gun|mortar;ballista|trebuchet;atlatl"],["Name a US president.","A US president, any of them.","abraham lincoln|barack obama|donald trump|george washington|joe biden;bill clinton|dwight eisenhower|franklin roosevelt|george bush|jimmy carter|john f kennedy|richard nixon|ronald reagan|theodore roosevelt|thomas jefferson;andrew jackson|harry truman|jfk|lyndon johnson|woodrow wilson;james madison|john adams|ulysses s grant;calvin coolidge|william mckinley;chester arthur"],["Name a Greek god.","A god from Greek myth.","apollo|athena|hades|poseidon|zeus;aphrodite|ares|artemis|cronus|demeter|dionysus|hephaestus|hera|hermes|hestia;eros|nemesis|pan|persephone|uranus;hecate|iris|nyx;eos|selene;phanes"],["Name a musical.","A stage show with songs.","cats|les miserables|lion king|phantom of the opera|wicked;annie|chicago|grease|hamilton|mamma mia|mary poppins|matilda|oliver|sound of music|west side story;book of mormon|chitty chitty bang bang|guys and dolls|king and i|rent|south pacific;company|into the woods|sweeney todd;fiddler on the roof|sunday in the park with george;pacific overtures"],["Name a Greek letter.","Pick one of the letters in the Greek alphabet.","alpha|beta|gamma|phi;epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu;pi|rho;sigma;tau;upsilon"],["Name an SI prefix.","Name a prefix used with metric units.","micro|milli|centi|nano;mega|giga|tera|kilo|pico|deci|deca|hecto|exa;peta|femto;atto;zepto;yocto"],["Name a chess opening.","Pick an opening move sequence in chess.","sicilian defence|sicilian defense|french defence|french defense|caro kann defence|caro kann defense|ruy lopez;italian game|kings gambit|queens gambit|london system|english opening|kings indian defence|kings indian defense|nimzo indian defence|nimzo indian defense|queens indian defence|queens indian defense|gruenfeld defence|grunfeld defence|gruenfeld defense|grunfeld defense|dutch defence;dutch defense|scotch game;vienna game;pirc defence|pirc defense;alekhine defence|alekhine defense"],["Name a Shakespeare play.","Name a play by William Shakespeare.","a midsummer nights dream|much ado about nothing|twelfth night|the tempest;king lear|macbeth|titus andronicus|julius caesar|antony and cleopatra|romeo and juliet|the merchant of venice|as you like it|the taming of the shrew;measure for measure|the winters tale;henry v;richard iii;the two noble kinsmen"],["Name a dinosaur.","Name a kind of dinosaur.","tyrannosaurus rex|t rex|triceratops|stegosaurus|velociraptor;brachiosaurus|diplodocus|ankylosaurus|spinosaurus|allosaurus|apatosaurus|iguanodon|parasaurolophus|pachycephalosaurus;deinonychus|argentinosaurus;carnotaurus;therizinosaurus;gallimimus"],["Name a constellation.","Name a pattern of stars in the night sky.","ursa major|ursa minor|cassiopeia|orion;cygnus|lyra|scorpius|sagittarius|taurus|gemini|virgo|aquarius|pisces;aries|capricornus;pegasus;andromeda;pyxis"],["Name a moon of Jupiter.","Name a moon that orbits Jupiter.","ganymede|callisto|europa|io;himalia|elara|pasiphae|sinope|lysithea|carme|ananke|leda|thebe;metis|adrastea;megaclite;callirrhoe;amalthea"],["Name a moon of Saturn.","Name a moon that orbits Saturn.","titan|enceladus|mimas|rhea;dione|tethys|iapetus|phoebe|hyperion|janus|epimetheus|prometheus|pandora;polydeuces|daphnis;helene;telesto;methone"],["Name a moon of Uranus.","Name a moon that orbits Uranus.","titania|oberon|umbriel|ariel;miranda|puck|sycorax|portia|juliet|belinda|cressida|rosalind|desdemona;bianca|ophelia;cordelia;caliban;stephano"],["Name a Roman emperor.","Name a ruler of ancient Rome.","augustus|tiberius|caligula|claudius;nero|vespasian|titus|domitian|trajan|hadrian|antoninus pius|marcus aurelius|commodus;septimius severus|caracalla;diocletian;constantine;theodosius"],["Name a pharaoh.","Name a ruler of ancient Egypt.","tutankhamun|tutankhamen|ramesses ii|ramses ii|cleopatra|khufu;hatshepsut|thutmose iii|akhenaten|seti i|ramesses iii|ramses iii|merneptah|amenhotep iii|thutmose i|narmer;djoser|sneferu;senusret iii;ahmose i;userkaf"],["Name a Norse god.","Name a god from Norse mythology.","baldur|balder|odin|loki|freya|freyja;heimdall|tyr|njord|frey|frigg|hel|bragi|idun|sif;skadi|ull;vidar;vali;hodr"],["Name an Egyptian god.","Name a god from ancient Egyptian myth.","anubis|osiris|isis|horus;set|seth|bastet|thoth|sekhmet|hathor|sobek|ptah|amun|amon|mut;khonsu|nephthys|nepthys;ra;montu;anuket"],["Name a Hindu deity.","Name a deity in Hinduism.","vishnu|shiva|brahma|ganesha;krishna|rama|lakshmi|saraswati|durga|kali|hanuman|indra|surya;agni|varuna;yama;parvati;kartikeya"],["Name a tarot card.","Name a card in the Major Arcana of tarot.","the fool|fool|the magician|magician|the high priestess|high priestess|the empress|empress;the emperor|emperor|the hierophant|hierophant|the lovers|lovers|the chariot|chariot|strength|the hermit|hermit|wheel of fortune|justice|the world|world;death|temperance;the devil|devil;the tower|tower;the hanged man|hanged man"],["Name a unit of measurement.","Pick a standard unit used for length, mass, time, data or temperature.","kilometre|kilometer|centimetre|centimeter|millimetre|millimeter|kilogram|kilogramme;litre|liter|hectare|second|minute|hour|byte|hertz|kelvin|celsius;fahrenheit|ampere;ohm;mole;candela"],["Name a programming language.","Pick a language used to write software.","javascript|typescript|python|objective c;kotlin|fortran|cobol|haskell|prolog|smalltalk|clojure|erlang|elixir;julia|lua;perl;sql;assembly"],["Name a star.","Pick a bright point of light in the night sky.","betelgeuse|sirius|canopus|arcturus;vega|capella|rigel|procyon|achernar|altair|aldebaran|antares|spica;pollux|fomalhaut;deneb;regulus;castor"],["Name a keyboard key.","Pick a key you press on a computer keyboard.","space bar|enter key|enter|return|shift key|shift|control key|control|ctrl;alt key|alt|escape key|escape|esc|tab key|tab|caps lock|capslock|backspace|delete key|delete|function key|function|home key|home|end key|end|page up;pageup|page down|pagedown;print screen|printscreen;menu key|menu;command key|command"],["Name a web browser.","Pick a program used to view web pages.","chrome|firefox|safari|edge;samsung internet|uc browser|vivaldi|seamonkey|internet explorer|ie|netscape navigator|netscape|konqueror|lynx|w3m;mosaic|maxthon;palemoon;waterfox;falkon"],["Name a font.","Pick a typeface used for printed or screen text.","times new roman|arial|helvetica|courier new|courier;optima|verdana|comic sans|comic sans ms|calibri|garamond|futura|gill sans|baskerville|palatino;cambria|tahoma;rockwell;impact;papyrus"],["Name a video game console.","Pick a machine made for playing video games.","playstation|xbox|nintendo switch|switch|super nintendo|snes;nintendo 64|n64|game boy|gameboy|sega genesis|sega saturn|dreamcast|gamecube|wii|wii u|atari 2600|sega master system;master system|neo geo;turbografx 16|pc engine;intellivision;colecovision"],["Name a mathematician.","Pick a person known for work with numbers and proof.","gauss|euler|archimedes|euclid;riemann|hilbert|noether|ramanujan|godel|cantor|poincare|jacobi|abel;galois|wiles;tao;mirzakhani;weierstrass"],["Name a scientist.","Pick a person known for a discovery about the natural world.","albert einstein|einstein|isaac newton|newton|robert hooke|hooke|marie curie|curie;galileo galilei|galileo|michael faraday|faraday|james clerk maxwell|maxwell|niels bohr|bohr|werner heisenberg|heisenberg|erwin schrodinger|schrodinger|richard feynman|feynman|stephen hawking|hawking|louis pasteur|pasteur|gregor mendel;mendel|alexander fleming|fleming;carl linnaeus|linnaeus;antonie van leeuwenhoek|leeuwenhoek;johannes kepler|kepler"],["Name a philosopher.","Pick a person known for writing about ideas.","immanuel kant|kant|friedrich nietzsche|nietzsche|soren kierkegaard|kierkegaard|arthur schopenhauer|schopenhauer;georg hegel|hegel|karl marx|marx|john stuart mill|mill|bertrand russell|russell|ludwig wittgenstein|wittgenstein|david hume|hume|john locke|locke|thomas hobbes|hobbes|rene descartes|descartes|baruch spinoza;spinoza|gottfried leibniz|leibniz;jean paul sartre|sartre;simone de beauvoir|beauvoir;hannah arendt|arendt"],["Name a Roman poet.","Pick a poet from ancient Rome.","virgil|ovid|horace|catullus;lucretius|juvenal|martial|propertius|tibullus|lucan|statius|silius italicus|valerius flaccus;claudian|ausonius;ennius;persius;sulpicia"],["Name a Greek philosopher.","Pick a thinker from ancient Greece.","socrates|plato|aristotle|epicurus;zeno of citium|zeno|diogenes|heraclitus|parmenides|democritus|anaxagoras|thales|pythagoras|empedocles;protagoras|gorgias;plotinus;epictetus;cleanthes"],["Name a British prime minister.","Pick a person who led the British government.","winston churchill|churchill|margaret thatcher|thatcher|tony blair|blair|david cameron|cameron;theresa may|may|boris johnson|johnson|clement attlee|attlee|harold wilson|wilson|edward heath|heath|james callaghan|callaghan|john major|major|neville chamberlain|chamberlain|stanley baldwin;baldwin|david lloyd george|lloyd george|herbert asquith|asquith;benjamin disraeli|disraeli;william gladstone|gladstone;robert peel|peel"],["Name a French king.","Pick a monarch who ruled France.","louis xiv|louis xvi|louis xv|louis xiii;francis i|francois i|henry iv|henri iv|charles vii|charles v|philip ii|philip iv|louis vii|hugh capet|louis x;louis ix|louis xi;louis xii;francis ii;henry iii|henri iii"],["Name an English monarch.","Pick a monarch who ruled England or Britain.","elizabeth i|elizabeth ii|henry viii|henry vii;george i|charles i|charles ii|james i|james ii|george iii|george vi|william i|william iii;mary i|mary ii;edward i;edward vii;george iv"],["Name a Russian monarch.","Pick a ruler of Russia before 1917.","ivan the terrible|feodor i|boris godunov|michael i;alexis i|feodor iii|ivan v|peter the great|catherine i|peter ii|anna of russia|ivan vi|elizabeth of russia;peter iii|catherine the great;paul i;alexander i;nicholas i"],["Name a Chinese dynasty.","Pick a ruling family from Chinese history.","han dynasty|tang dynasty|song dynasty|ming dynasty;qing dynasty|yuan dynasty|qin dynasty|zhou dynasty|shang dynasty|sui dynasty|jin dynasty|liao dynasty|northern wei;western xia|xin dynasty;liu song;southern qi;chen dynasty"],["Name a NASA spacecraft.","Pick a robot or telescope sent beyond Earth.","hubble space telescope|james webb space telescope|voyager 1|voyager 2;cassini|mariner 9|pioneer 11|new horizons|curiosity rover|perseverance rover|opportunity rover|spirit rover|sojourner rover;parker solar probe|kepler space telescope;chandra x ray observatory;spitzer space telescope;magellan spacecraft"],["Name a Linux distribution.","Pick a free operating system built on the same core.","ubuntu|debian|arch linux|linux mint;opensuse|centos|red hat enterprise linux|gentoo|slackware|kali linux|manjaro|elementary os|zorin os;pop os|almalinux;rocky linux;puppy linux;void linux"],["Name a text editor.","Pick a program used to change plain text or code.","visual studio code|sublime text|notepad plus plus|vim;emacs|jedit|brackets|textmate|bbedit|pluma|gedit|kate|geany;bluefish|ultraedit;notepad;acme;ed"],["Name an opera.","Pick a staged musical drama with sung roles.","the magic flute|the marriage of figaro|la traviata|la boheme;carmen|don giovanni|rigoletto|il trovatore|aida|tosca|madama butterfly|turandot|the barber of seville;william tell|norma;lucia di lammermoor;eugene onegin;prince igor"],["Name a classical composer.","Pick a writer of orchestral or chamber music.","beethoven|mozart|bach|haydn;handel|schubert|chopin|brahms|tchaikovsky|wagner|liszt|mendelssohn|schumann;debussy|ravel;stravinsky;mahler;telemann"],["Name a painter.","Pick a famous person who made pictures with paint.","sandro botticelli|titian|caravaggio|rembrandt;vincent van gogh|claude monet|pablo picasso|johannes vermeer|francisco goya|edvard munch|gustav klimt|henri matisse|pierre auguste renoir;paul cezanne|salvador dali;frida kahlo;diego rivera;wassily kandinsky"],["Name a sculptor.","Pick a famous person who made figures in stone or bronze.","donatello|bernini|rodin|praxiteles;phidias|canova|henry moore|barbara hepworth|louise bourgeois|constantin brancusi|alberto giacometti|alexander calder|isamu noguchi;daniel chester french|augustus saint gaudens;myron;polykleitos;jean antoine houdon"],["Name a jazz standard.","Pick a tune that many jazz players have recorded.","take the a train|autumn leaves|all the things you are|body and soul;round midnight|misty|my funny valentine|blue monk|so what|giant steps|stella by starlight|night and day|i got rhythm;take five|straight no chaser;mood indigo;cotton tail;satin doll"],["Name a book by Charles Dickens.","Pick a long work from the Victorian author.","a tale of two cities|oliver twist|david copperfield|great expectations;bleak house|hard times|a christmas carol|nicholas nickleby|the pickwick papers|martin chuzzlewit|dombey and son|little dorrit|our mutual friend;the old curiosity shop|barnaby rudge;the mystery of edwin drood;the cricket on the hearth;the haunted man"],["Name a novel by Stephen King.","Pick a long work from the American horror writer.","the tommyknockers|needful things|dolores claiborne|gerald s game;bag of bones|duma key|the outsider|doctor sleep|the institute|joyland|revival|11 22 63|the dead zone;firestarter|cujo;christine;the talisman;the dark half"],["Name a novel by Agatha Christie.","Pick a long work from the English crime writer.","the murder of roger ackroyd|the seven dials mystery|peril at end house|why didn t they ask evans;death in the clouds|cards on the table|murder is easy|sad cypress|evil under the sun|five little pigs|the moving finger|towards zero|the pale horse;the mirror crack d from side to side|a caribbean mystery;the hollow;sleeping murder;curtain"],["Name a Sherlock Holmes story.","Pick a case from the London detective.","a study in scarlet|the hound of the baskervilles|the sign of four|the valley of fear;a scandal in bohemia|the red headed league|the speckled band|the final problem|the empty house|the blue carbuncle|the dancing men|the six napoleons|the bruce partington plans;the man with the twisted lip|the engineer s thumb;the naval treaty;the crooked man;the greek interpreter"],["Name a hero from Greek myth.","Pick a mortal or demigod from the old Greek tales.","hercules|heracles|achilles|odysseus|perseus;theseus|jason|atalanta|bellerophon|cadmus|meleager|peleus|telamon|diomedes;hippolytus|philoctetes;patroclus;orpheus;oedipus"],["Name a chess grandmaster.","Pick a top player at the board game.","magnus carlsen|garry kasparov|bobby fischer|anatoly karpov;viswanathan anand|vladimir kramnik|sergey karjakin|fabiano caruana|hikaru nakamura|judit polgar|mikhail tal|boris spassky|tigran petrosian;viktor korchnoi|levon aronian;wesley so;ding liren;ian nepomniachtchi"],["Name a tennis player.","Pick a famous player from the racket sport.","roger federer|rafael nadal|novak djokovic|serena williams;venus williams|pete sampras|andre agassi|bjorn borg|john mcenroe|jimmy connors|martina navratilova|chris evert|steffi graf;monica seles|billie jean king;rod laver;boris becker;stefan edberg"],["Name a US Supreme Court justice.","Pick a judge who has served on the highest court of the United States.","john marshall|earl warren|thurgood marshall|sandra day o connor;ruth bader ginsburg|antonin scalia|anthony kennedy|william rehnquist|warren burger|hugo black|felix frankfurter|oliver wendell holmes|louis brandeis;benjamin cardozo|harry blackmun;byron white;potter stewart;john paul stevens"],["Name an asteroid.","Pick a main-belt, Trojan or near-Earth asteroid.","vesta|pallas|hygiea|juno;psyche|ida|gaspra|mathilde|itokawa|bennu|ryugu|apophis|hektor;lutetia|icarus;kleopatra;toutatis;eunomia"],["Name a knot.","Pick a way of tying rope or cord.","bowline|reef knot|clove hitch|figure eight;sheet bend|alpine butterfly|constrictor knot|double fisherman|prusik|timber hitch|taut line hitch|half hitch|overhand knot;blood knot|granny knot;lark s head;uni knot;palomar knot"],["Name an architectural style.","Pick a way that buildings have been designed and built.","gothic|romanesque|byzantine|renaissance;palladian|rococo|neoclassical|neoclassic|art deco|art nouveau|brutalist|brutalism|modernist|modernism|victorian|tudor;colonial|craftsman;prairie school;international style;deconstructivism"],["Name an art movement.","Pick a group or period in the history of painting and sculpture.","impressionism|post impressionism|expressionism|cubism;surrealism|realism|romanticism|pop art|minimalism|dada|dadaism|futurism|fauvism|pointillism;symbolism|constructivism;abstract expressionism;op art;mannerism"],["Name a type of polygon.","Pick a closed flat shape made from straight sides.","equilateral triangle|isosceles triangle|scalene triangle|right triangle;acute triangle|obtuse triangle|cyclic quadrilateral|regular polygon|convex polygon|concave polygon|star polygon|simple polygon|quadrilateral;hendecagon|dodecagon;tridecagon;tetradecagon;pentadecagon"],["Name a named wind.","Pick a local or seasonal movement of air with its own name.","mistral|sirocco|tramontane|bora;foehn|fohn|chinook|santa ana|harmattan|khamsin|shamal|leveche|zonda|pampero;berg wind|etesian;knik wind;diablo wind;williwaw"],["Name a cryptographic algorithm.","Pick a method used to scramble messages or check their integrity.","diffie hellman|rsa|elliptic curve|aes;triple des|blowfish|twofish|serpent|chacha20|chacha 20|poly1305|sha 256|sha256|md5|bcrypt;scrypt|argon2;ed25519;x25519;idea"],["Name a sorting algorithm.","Pick a method that puts a list of items in order.","bubble sort|insertion sort|selection sort|quicksort|quick sort;mergesort|merge sort|heapsort|heap sort|shell sort|timsort|tim sort|radix sort|counting sort|bucket sort|cocktail sort|comb sort;gnome sort|cycle sort;pigeonhole sort;introsort|intro sort;smoothsort|smooth sort"],["Name an HTML element.","Pick a tag used to mark up a page on the web.","section|article|footer|nav;aside|main|figure|figcaption|details|summary|dialog|canvas|video;audio|iframe;script;style;template"],["Name a CSS property.","Pick a rule used to set the look or layout of a web page.","display|position|margin|padding;border|background|color|font family|font size|line height|text align|flex direction|grid template;align items|justify content;box shadow;border radius;transition"],["Name a Unix command.","Pick a program typed at a terminal on a Unix-like system.","chmod|chown|mkdir|grep;less|more|touch|sudo|rm|cp|mv|cat|echo;kill|ps;df;du;tar"],["Name a musical form.","Pick a structure used for a piece of classical music.","symphony|concerto|sonata|fugue;canon|rondo|minuet|oratorio|cantata|motet|madrigal|prelude|etude;nocturne|ballade;tone poem;suite;fantasia"],["Name a Nobel literature laureate.","Pick a writer who received the Swedish prize for literature.","toni morrison|gabriel garcia marquez|ernest hemingway|william faulkner;george bernard shaw|samuel beckett|albert camus|rudyard kipling|rabindranath tagore|yasunari kawabata|kenzaburo oe|seamus heaney|derek walcott;nadine gordimer|j m coetzee|jm coetzee;orhan pamuk;mo yan;kazuo ishiguro"],["Name a chess term.","Pick a word used to describe play on the 64 squares.","checkmate|stalemate|castling|en passant;promotion|gambit|fianchetto|zugzwang|blunder|sacrifice|discovered check|double check|back rank;passed pawn|isolated pawn;endgame;middlegame;tempo"],["Name a prime number.","Pick a whole number greater than one with only two factors.","seventeen|thirteen|nineteen|twenty three;twenty nine|thirty one|thirty seven|forty one;forty three|forty seven|fifty three|fifty nine;sixty one|sixty seven|seventy one|seventy three;seventy nine|eighty three|eighty nine|ninety seven;one hundred one|one hundred three|one hundred seven|one hundred nine"],["Name a type of rock.","Pick a rock class or a common rock.","igneous|sedimentary|metamorphic|granite;basalt|limestone|sandstone|andesite|slate|gneiss|pumice|pegmatite|quartzite;chalk|coal;conglomerate;dolomite;breccia"],["Name a type of poem.","Pick a poetic form.","sonnet|haiku|rondeau|ode;elegy|epic|ballad|free verse|acrostic|cinquain|tanka|villanelle|sestina;pantoum|ghazal;prose poem;limerick;blank verse"],["Name a type of bridge.","Pick a bridge design or use.","beam bridge|arch bridge|suspension bridge|cantilever bridge;truss bridge|cable stayed bridge|covered bridge|drawbridge|bascule bridge|swing bridge|pontoon bridge|viaduct|aqueduct;culvert|footbridge;girder bridge;box girder bridge;tied arch bridge"],["Name a type of fabric.","Pick a cloth or textile.","cotton|silk|wool|linen;nylon|polyester|rayon|acrylic|spandex|velvet|denim|corduroy|satin;chiffon|lace;tweed;flannel;hemp"],["Name a type of boat.","Pick a small craft or a larger vessel.","canoe|kayak|sailboat|ferry;tugboat|barge|yacht|rowboat|catamaran|trimaran|schooner|sloop|dinghy;pontoon boat|houseboat;speedboat;trawler;gondola"],["Name a punctuation mark.","Pick a mark used in writing.","semicolon|period|comma|colon;apostrophe|question mark|exclamation mark|hyphen|dash|parentheses|angle brackets|braces|ellipsis;slash|backslash;quotation mark;square brackets;em dash"],["Name a type of soup.","Pick a soup or a style of soup.","tomato soup|chicken soup|mushroom soup|onion soup;potato soup|lentil soup|minestrone|gazpacho|bisque|chowder|consomme|borscht|pho;ramen|miso soup;tom yum;gumbo;french onion soup"],["Name a type of salad.","Pick a salad or a salad style.","caesar salad|greek salad|garden salad|potato salad;pasta salad|fruit salad|tuna salad|chicken salad|egg salad|coleslaw|waldorf salad|caprese salad|nicoise salad;tabbouleh|fattoush;panzanella;beet salad;spinach salad"],["Name a biscuit.","A small sweet baked biscuit.","chocolate chip cookie|oatmeal raisin cookie|shortbread|gingerbread;macaroon|biscotti|snickerdoodle|peanut butter cookie|sugar cookie|fortune cookie|oreo|digestive biscuit|hobnob;speculoos|stroopwafel;linzer cookie;pizzelle;amaretti"],["Name a sandwich.","Fillings between slices of bread.","ham sandwich|cheese sandwich|tuna sandwich|chicken sandwich;blt|club sandwich|reuben|panini|peanut butter and jelly|grilled cheese|egg salad sandwich|falafel sandwich|banh mi;croque monsieur|muffuletta;po boy;lobster roll;meatball sub"],["Name a spice.","A dried seed, bark or root used to flavour food.","cinnamon|cumin|caraway|turmeric;nutmeg|cloves|cardamom|coriander|saffron|chili powder|allspice|fenugreek|sumac;star anise|black pepper;white pepper;cayenne;five spice"],["Name a herb.","A leafy plant used to flavour food.","lemon balm|summer savory|parsley|rosemary;thyme|sage|dill|cilantro|oregano|chives|tarragon|bay leaf|lemongrass;marjoram|fennel;chervil;lovage;sorrel"],["Name a nut.","A hard-shelled seed or fruit.","sweet chestnut|peanut|cashew|pecan;ginkgo nut|shea nut|macadamia|brazil nut|pine nut|kola nut|beechnut|butternut|hickory nut;acorn;candlenut;mongongo;pili nut"],["Name a citrus fruit.","A fruit from the citrus family.","tangerine|oroblanco|clementine|pomelo;kumquat|bergamot|yuzu|blood orange|citron|finger lime|tangelo|ugli fruit|sudachi;buddha s hand|calamansi;kaffir lime;meyer lemon;satsuma"],["Name a fish.","A fish with a common name.","pollock|hake|sole|trout;perch|carp|catfish|haddock|halibut|mackerel|sardine|mullet|herring;tilapia|bream;pike;barramundi;sturgeon"],["Name a reptile.","A scaled, cold-blooded animal.","kingsnake|lizard|terrapin|crocodile;alligator|gecko|chameleon|iguana|tortoise|komodo dragon|rattlesnake|cobra|viper;skink|monitor lizard;anaconda;boa;gila monster"],["Name an amphibian.","An animal that lives partly in water.","frog|toad|salamander|newt;axolotl|caecilian|tree frog|bullfrog|poison dart frog|fire salamander|mudpuppy|hellbender|spring peeper;common frog|cane toad;midwife toad;olm;waterdog"],["Name a big cat.","A large member of the cat family.","lion|tiger|leopard|cheetah;cougar|snow leopard|clouded leopard|canada lynx|bobcat|ocelot|serval|caracal|margay;jaguarundi|oncilla;eurasian lynx;iberian lynx;pallas cat"],["Name a monkey.","A primate that is not an ape.","baboon|macaque|capuchin|marmoset;tamarin|spider monkey|howler monkey|squirrel monkey|vervet monkey|mandrill|colobus|langur|proboscis monkey;golden lion tamarin|night monkey;uakari;saki;titi monkey"],["Name a whale.","A large marine mammal.","antarctic minke whale|humpback whale|sperm whale|fin whale;minke whale|gray whale|beluga whale|sowerby s beaked whale|bowhead whale|right whale|sei whale|bryde s whale|pilot whale;beaked whale|false killer whale;melon headed whale;pygmy right whale;pygmy sperm whale"],["Name a shark.","A cartilaginous fish with a name.","great white shark|hammerhead shark|tiger shark|bull shark;whale shark|nurse shark|blue shark|shortfin mako|thresher shark|basking shark|wobbegong|lemon shark|sand tiger shark;blacktip shark|oceanic whitetip shark;goblin shark;megamouth shark;frilled shark"],["Name a cat breed.","A breed of domestic cat.","persian cat|siamese cat|maine coon|bengal cat;ragdoll|sphynx|british shorthair|abyssinian|birman|tonkinese|russian blue|scottish fold|norwegian forest cat;exotic shorthair|manx;oriental shorthair;turkish angora;savannah cat"],["Name a horse breed.","A breed of horse or pony.","arabian horse|thoroughbred|quarter horse|appaloosa;clydesdale|shire horse|mustang|paint horse|morgan horse|andalusian horse|friesian horse|haflinger|connemara pony;welsh pony|shetland pony;icelandic horse;akhal teke;paso fino"],["Name a musical note or rest.","A written note value or rest.","whole note|half note|quarter note|eighth note;sixteenth note|whole rest|half rest|quarter rest|eighth rest|sixteenth rest|breve|semibreve|minim;crotchet|quaver;semiquaver;demisemiquaver;hemidemisemiquaver"],["Name a film genre.","A kind of film.","comedy|slasher film|horror|action;thriller|romance|science fiction|fantasy|western|documentary|animation|musical|crime;mystery|spy film;adventure;film noir;biographical"],["Name a video game character.","A named character from a game.","diddy kong|tails|link|pikachu;lara croft|master chief|kratos|ganon|bowser|luigi|kirby|samus aran|nathan drake;cloud strife|spyro;crash bandicoot;solid snake;aloy"],["Name a villain.","A famous fictional villain.","darth vader|the joker|thanos|voldemort;mystique|magneto|lex luthor|green goblin|doctor octopus|bane|two face|scarecrow|ultron;red skull|apocalypse;galactus;sauron;morgoth"],["Name a cartoon character.","A character from animation.","mickey mouse|bugs bunny|homer simpson|scooby doo;tom cat|jerry mouse|popeye|spongebob squarepants|wallace|bart simpson|donald duck|doraemon|pink panther;woody woodpecker|fred flintstone;george jetson;charlie brown;betty boop"],["Name a fairy tale.","A traditional story with magic.","cinderella|snow white|sleeping beauty|little red riding hood;hansel and gretel|rapunzel|rumplestiltskin|jack and the beanstalk|the fisherman and his wife|the little mermaid|puss in boots|the ugly duckling|the frog prince;thumbelina|the pied piper;the golden goose;the twelve dancing princesses;the snow queen"],["Name a nursery rhyme.","A short rhyme for children.","humpty dumpty|jack and jill|mary had a little lamb|twinkle twinkle little star;hey diddle diddle|little miss muffet|baa baa black sheep|jack be nimble|old macdonald|row row row your boat|the wheels on the bus|itsy bitsy spider|little boy blue;three blind mice|pat a cake;this little piggy;hickory dickory dock;london bridge is falling down"],["Name a famous painting.","A painting with a common name.","mona lisa|the starry night|the scream|girl with a pearl earring;the last supper|the birth of venus|guernica|the card players|american gothic|the night watch|water lilies|the persistence of memory|cafe terrace at night;the creation of adam|las meninas;the garden of earthly delights;nighthawks;the hay wain"],["Name a famous sculpture.","A sculpture with a common name.","david|venus de milo|the thinker|winged victory of samothrace;pieta|ecstasy of saint teresa|apollo belvedere|laocoon and his sons|dying gaul|bust of nefertiti|terracotta army|the burghers of calais|the kiss;little dancer of fourteen years|cloud gate;balloon dog;rabbit;love sculpture"],["Name a museum.","A museum with a common name.","louvre|british museum|metropolitan museum of art|hermitage museum;uffizi gallery|prado museum|museum of modern art|guggenheim museum|smithsonian institution|national gallery|van gogh museum|american museum of natural history|science museum;acropolis museum|egyptian museum;rodin museum;picasso museum;anne frank house"],["Name a poet.","A poet with a common name.","homer|dante alighieri|william shakespeare|john milton;william blake|william wordsworth|samuel taylor coleridge|lord byron|percy shelley|john keats|alfred tennyson|robert browning|emily dickinson;walt whitman|robert frost;maya angelou;pablo neruda;federico garcia lorca"],["Name a photographer.","A photographer with a common name.","ansel adams|henri cartier bresson|robert capa|dorothea lange;edward steichen|alfred stieglitz|diane arbus|richard avedon|helmut newton|annie leibovitz|sebastiao salgado|steve mccurry|cindy sherman;jeff wall|andreas gursky;man ray;vivian maier;gordon parks"],["Name a fashion designer.","A designer of clothes.","coco chanel|christian dior|gianni versace|giorgio armani;ralph lauren|calvin klein|tom ford|donatella versace|vivienne westwood|alexander mcqueen|stella mccartney|karl lagerfeld|yves saint laurent;pierre cardin|hubert de givenchy;valentino garavani;oscar de la renta;michael kors"],["Name an economist.","An economist with a common name.","adam smith|john maynard keynes|milton friedman|paul krugman;joseph stiglitz|amartya sen|thomas piketty|david ricardo|alfred marshall|irving fisher|friedrich hayek|john nash|joan robinson;ronald coase|gary becker;elinor ostrom;esther duflo;abhijit banerjee"]],"b":[["Name a country in Africa.","One of the 54. Any name will do.","egypt;ghana|kenya|morocco|nigeria|south africa;algeria|cameroon|chad|congo|cote d ivoire|democratic republic of the congo|dr congo|ethiopia|ivory coast|libya|madagascar|mali|niger|senegal|somalia|sudan|tanzania|tunisia|uganda|zimbabwe;angola|benin|botswana|burkina faso|djibouti|eritrea|eswatini|gabon|guinea|lesotho|malawi|mozambique|namibia|rwanda|south sudan|swaziland|zambia;burundi|cabo verde|cape verde|central african republic|congo brazzaville|gambia|guinea bissau|liberia|mauritania|mauritius|republic of the congo|seychelles|sierra leone|the gambia|togo;comoros|equatorial guinea|sao tome and principe"],["Name a European capital city.","A capital of a country in Europe, any of them.","london|paris|rome;amsterdam|athens|berlin|brussels|dublin|lisbon|madrid|prague|vienna;belgrade|bucharest|budapest|copenhagen|helsinki|oslo|sofia|stockholm|warsaw|zagreb;bratislava|kiev|kyiv|ljubljana|pristina|reykjavik|riga|sarajevo|skopje|tallinn|tirana|vilnius;andorra la vella|baku|bern|chisinau|luxembourg|minsk|monaco|podgorica|san marino|tbilisi|valletta|yerevan;city of san marino|longyearbyen|vaduz"],["Name a country in Europe.","Any country on the European continent.","france|germany|greece|italy|netherlands|poland|portugal|spain|uk|united kingdom;austria|belgium|croatia|denmark|iceland|ireland|norway|russia|sweden|switzerland;bulgaria|czech republic|czechia|finland|hungary|romania|serbia|slovakia|slovenia|turkey;albania|bosnia|cyprus|estonia|latvia|lithuania|luxembourg|malta|montenegro|north macedonia;andorra|armenia|azerbaijan|belarus|georgia|kosovo|moldova|ukraine;liechtenstein|monaco|san marino|vatican"],["Name a country in Asia.","Any country on the Asian continent.","china|india|indonesia|japan|south korea|thailand|vietnam;bhutan|laos|malaysia|mongolia|myanmar|nepal|pakistan|philippines|russia|singapore;afghanistan|bangladesh|cambodia|iran|iraq|israel|jordan|north korea|sri lanka|taiwan;kuwait|lebanon|oman|qatar|saudi arabia|syria|turkey|uae|united arab emirates|yemen;azerbaijan|cyprus|kazakhstan|kyrgyzstan|tajikistan|turkmenistan|uzbekistan;armenia|brunei|georgia|maldives"],["Name a country in South America.","Any country on the South American continent.","argentina|brazil;chile|peru;colombia|venezuela;bolivia|ecuador;paraguay|uruguay;guyana|suriname"],["Name a country in North America.","Including the narrow land bridge and the Caribbean.","america|united states|united states of america|us|usa;canada|costa rica|cuba|jamaica|mexico;belize|guatemala|honduras|nicaragua|panama;bahamas|dominican republic|el salvador|haiti|trinidad and tobago;antigua and barbuda|barbados|grenada|st lucia;dominica|saint kitts and nevis|saint vincent and the grenadines"],["Name a country in Oceania.","Including the Pacific islands.","australia|new zealand;fiji|papua new guinea;samoa|tonga|vanuatu;kiribati|micronesia|solomon islands;nauru|palau;marshall islands|tuvalu"],["Name a US state.","One of the 50 states.","california|florida|georgia|illinois|michigan|new york|ohio|texas;arizona|colorado|massachusetts|nevada|north carolina|oregon|pennsylvania|tennessee|virginia|washington;alabama|alaska|arkansas|connecticut|hawaii|idaho|indiana|iowa|missouri|montana;kansas|kentucky|louisiana|maine|maryland|minnesota|mississippi|nebraska|new hampshire|new jersey;new mexico|north dakota|oklahoma|south carolina|south dakota|utah|vermont|west virginia;delaware|rhode island|wisconsin|wyoming"],["Name an Asian capital city.","A capital city in Asia.","bangkok|beijing|delhi|new delhi|seoul|tokyo;colombo|dhaka|hanoi|islamabad|jakarta|kathmandu|kuala lumpur|manila|singapore;amman|baghdad|beirut|damascus|jerusalem|kabul|manama|taipei|tehran;ankara|astana|baku|doha|kuwait city|muscat|riyadh|sanaa|tashkent;male|phnom penh|pyongyang|tbilisi|ulaanbaatar|yangon|yerevan;bandar seri begawan|naypyidaw|thimphu|vientiane"],["Name an African capital city.","A capital city in Africa.","abuja|accra|addis ababa|cairo|nairobi|pretoria|rabat|tunis|windhoek;asmara|bamako|bissau|dakar|gaborone|khartoum|maseru|n djamena|niamey|ouagadougou;bangui|brazzaville|djibouti|kampala|kigali|kinshasa|libreville|luanda|mogadishu|yaounde;algiers|antananarivo|dodoma|harare|lilongwe|lusaka|maputo|port louis|tripoli;abidjan|banjul|cape town|conakry|freetown|monrovia|nouakchott|praia|victoria;dar es salaam|moroni|sao tome|yamoussoukro"],["Name a South American capital city.","A capital city in South America.","brasilia|buenos aires;lima;bogota|caracas|santiago;asuncion|montevideo|quito;la paz|sucre;georgetown|paramaribo"],["Name a city in Italy.","Any city, not only the capital.","bologna|florence|milan|naples|rome|turin|venice;bari|catania|genoa|genova|palermo|pisa|trieste|verona;assisi|cagliari|matera|perugia|pompeii|siena|sorrento|taranto;amalfi|ferrara|lucca|modena|parma|positano|ravenna|rimini;ancona|aosta|bolzano|livorno|trento|udine;brindisi|lecce|tropea|urbino"],["Name a city in France.","Any city, not only the capital.","bordeaux|lyon|marseille|nice|paris|toulouse;avignon|biarritz|colmar|lille|montpellier|nantes|rennes|strasbourg;angers|brest|cannes|dijon|grenoble|orleans|reims|tours;amiens|annecy|besancon|caen|le havre|metz|nancy|rouen;arles|bayonne|chamonix|la rochelle|limoges|perpignan;carcassonne|clermont ferrand|lourdes|rochefort"],["Name a city in Spain.","Any city, not only the capital.","barcelona|bilbao|madrid|seville|valencia;cordoba|granada|malaga|salamanca|san sebastian|segovia|toledo|zaragoza;alicante|burgos|cadiz|ibiza|murcia|palma|ronda|valladolid;badajoz|cuenca|figueres|girona|leon|oviedo|santander|tarragona;almeria|avila|benidorm|jerez|marbella|santiago de compostela;huelva|jaen|soria|teruel"],["Name a city in Germany.","Any city, not only the capital.","berlin|cologne|dresden|frankfurt|hamburg|munich|stuttgart;bremen|dusseldorf|hanover|heidelberg|leipzig|nuremberg|potsdam|weimar;bonn|dortmund|essen|kiel|lubeck|mainz|rostock|wiesbaden;chemnitz|erfurt|freiburg|halle|jena|magdeburg|schwerin|ulm;augsburg|bamberg|regensburg|saarbrucken|trier|wurzburg;aachen|bautzen|bayreuth|munster"],["Name a city in Japan.","Any city, not only the capital.","fukuoka|hiroshima|kobe|kyoto|nagoya|osaka|sapporo|tokyo;kanazawa|kawasaki|matsuyama|nagasaki|nara|niigata|sendai|shizuoka|takayama|yokohama;hamamatsu|himeji|kagoshima|kumamoto|kurashiki|miyazaki|oita|okayama;akita|aomori|fukushima|maebashi|mito|morioka|naha|toyama|utsunomiya;fukui|kofu|matsue|otsu|tsu|wakayama|yamaguchi;kochi|saga|tokushima|tottori"],["Name a river.","Any river with a name.","amazon|danube|ganges|mississippi|nile|rhine|thames|yangtze;colorado|congo|euphrates|huang he|indus|mekong|niger|volga|yellow river|zambezi;columbia|elbe|loire|missouri|ohio|rhone|seine|snake|tennessee|tigris;douro|ebro|lena|ob|oder|po|tagus|tiber|vistula|yenisei;amur|hudson|mackenzie|orinoco|parana|rio grande|st lawrence|yukon;darling|murray|potomac|waikato"],["Name a mountain.","Any named mountain.","denali|everest|fuji|kilimanjaro|matterhorn|mont blanc;aconcagua|cotopaxi|eiger|elbrus|k2|mckinley|rainier|vinson;ben nevis|etna|kosciuszko|olympus|scafell pike|snowdon|table mountain|vesuvius;annapurna|ararat|cook|makalu|rushmore|shasta|tasman|whitney;broad peak|cho oyu|dhaulagiri|gasherbrum|manaslu|nanga parbat;chimborazo|huascaran|popocatepetl|shishapangma"],["Name an island.","Any island, large or small.","bali|bora bora|crete|cyprus|easter island|hawaii|iceland|malta|sicily;corsica|ibiza|isle of man|majorca|mallorca|sardinia|svalbard|tasmania|tenerife|zanzibar;corfu|cuba|gran canaria|hispaniola|jamaica|lanzarote|mykonos|puerto rico|rhodes|santorini;borneo|greenland|isle of wight|java|long island|madagascar|prince edward island|sky|sumatra|vancouver island;hokkaido|honshu|kyushu|new guinea|oahu|shikoku|sri lanka|sulawesi;falklands|galapagos|kauai|maui"],["Name a sea or ocean.","Any sea or ocean.","arctic|atlantic|indian|mediterranean|pacific;baltic|black sea|caribbean|caspian|dead sea|north sea|red sea;barents sea|bering sea|east china sea|sargasso|south china sea|white sea|yellow sea;adriatic|aegean|coral sea|ionian|tasman sea|tyrrhenian|weddell sea;celtic sea|irish sea|labrador sea|norwegian sea|ross sea;bay of biscay|english channel|okhotsk|sea of japan"],["Name a desert.","Any desert.","arabian|gobi|kalahari|sahara;atacama|mojave|namib|sonoran;gibson|patagonian|taklamakan|thar;death valley|karakum|kyzylkum|simpson;dash e lut|lut|rub al khali;danakil|empty quarter"],["Name a city in the United States.","Any city in the US.","atlanta|austin|boston|chicago|denver|la|los angeles|miami|new york|new york city|nyc|seattle;dallas|detroit|houston|las vegas|new orleans|philadelphia|phoenix|portland|san diego|san francisco|santa fe|savannah;baltimore|charlotte|cleveland|memphis|minneapolis|nashville|pittsburgh|raleigh|richmond|st louis|washington|washington dc;anchorage|buffalo|honolulu|jacksonville|kansas city|milwaukee|oklahoma city|orlando|sacramento|salt lake city|tampa|tulsa;albuquerque|boise|des moines|el paso|oakland|omaha|san antonio|san jose|tucson;anaheim|bakersfield|fresno|long beach"],["Name a city in the United Kingdom.","Any city in the UK.","belfast|birmingham|bristol|cardiff|edinburgh|glasgow|leeds|liverpool|london|manchester|york;bath|brighton|cambridge|durham|newcastle|newcastle upon tyne|nottingham|oxford|portsmouth|sheffield|southampton|sunderland;aberdeen|coventry|derry|dundee|exeter|inverness|londonderry|newport|plymouth|reading|stirling|swansea;blackpool|canterbury|colchester|derby|hull|ipswich|leicester|norwich|preston|salisbury|stoke|winchester;bangor|bradford|chester|doncaster|huddersfield|lancaster|st andrews|stratford upon avon|wakefield;barnsley|gateshead|middlesbrough|rotherham"],["Name a lake.","Any named lake.","baikal|michigan|superior|victoria;como|crater lake|geneva|great slave|loch ness|tahoe|tanganyika|titicaca;derwentwater|erie|great bear|great salt lake|huron|ontario|ullswater|windermere;bled|constance|garda|loch awe|loch lomond|lucerne|maggiore|placid;balaton|ladoga|maracaibo|onega|vanern|vattern;atitlan|mead|nicaragua|powell"],["Name a city or town in Australia.","Any city or town, not only the capital.","adelaide|brisbane|melbourne|perth|sydney;cairns|canberra|darwin|geelong|gold coast|hobart|newcastle|townsville|wollongong;alice springs|ballarat|bendigo|toowoomba;launceston|mackay|rockhampton;bunbury|coffs harbour;port macquarie"],["Name a city or town in Canada.","Any city or town, not only the capital.","calgary|montreal|ottawa|toronto|vancouver;edmonton|halifax|hamilton|kitchener|quebec city|regina|saskatoon|st john s|winnipeg;kelowna|mississauga|quebec|thunder bay|windsor;charlottetown|fredericton|sudbury;whitehorse|yellowknife;red deer"],["Name a city or town in Brazil.","Any city or town, not only the capital.","brasilia|fortaleza|rio de janeiro|salvador|sao paulo;belem|belo horizonte|campinas|curitiba|goiania|manaus|porto alegre|recife|sao luis;florianopolis|joao pessoa|maceio|natal;campo grande|cuiaba|santos;joinville|niteroi;londrina"],["Name a city or town in India.","Any city or town, not only the capital.","bangalore|chennai|delhi|kolkata|mumbai;ahmedabad|hyderabad|indore|jaipur|kanpur|lucknow|nagpur|pune|surat;agra|bhopal|new delhi|patna|varanasi;amritsar|chandigarh|kochi;mysore|udaipur;jodhpur"],["Name a city or town in China.","Any city or town, not only the capital.","beijing|chengdu|guangzhou|shanghai|shenzhen;chongqing|dalian|hangzhou|nanjing|qingdao|suzhou|tianjin|wuhan|xian;harbin|hong kong|kunming|shenyang|xiamen;changsha|jinan|zhengzhou;fuzhou|nanning;guilin"],["Name a city or town in Mexico.","Any city or town, not only the capital.","cancun|guadalajara|mexico city|monterrey|tijuana;acapulco|leon|mazatlan|merida|oaxaca|puebla|queretaro|toluca|veracruz;chihuahua|culiacan|hermosillo|morelia;playa del carmen|puerto vallarta|san miguel de allende;cuernavaca|guanajuato;villahermosa"],["Name a city or town in Russia.","Any city or town, not only the capital.","kazan|moscow|novosibirsk|saint petersburg|yekaterinburg;chelyabinsk|krasnoyarsk|nizhny novgorod|omsk|perm|rostov on don|samara|ufa|voronezh;krasnodar|saratov|st petersburg|tyumen|volgograd;irkutsk|tomsk|vladivostok;kaliningrad|sochi;murmansk"],["Name a city or town in Egypt.","Any city or town, not only the capital.","alexandria|aswan|cairo|giza|luxor;faiyum|hurghada|ismailia|mansoura|port said|sharm el sheikh|suez|tanta|zagazig;asyut|damanhur|minya|sohag;beni suef|el arish|kafr el sheikh;edfu|marsa matruh;kom ombo"],["Name a city or town in South Africa.","Any city or town, not only the capital.","cape town|durban|johannesburg|port elizabeth|pretoria;bloemfontein|east london|kimberley|nelspruit|pietermaritzburg|polokwane|rustenburg|soweto|stellenbosch;george|knysna|mossel bay|oudtshoorn;mthatha|richards bay|upington;grahamstown|ladysmith;hermanus"],["Name a city or town in the Republic of Ireland.","Any city or town in the Republic, not only the capital.","cork|dublin|galway|limerick|waterford;bray|carlow|drogheda|dundalk|ennis|kilkenny|navan|swords|tralee;athlone|mullingar|newbridge|portlaoise;letterkenny|sligo|wexford;arklow|clonmel;cobh"],["Name a city or town in Portugal.","Any city or town, not only the capital.","braga|coimbra|faro|lisbon|porto;aveiro|cascais|evora|funchal|guimaraes|leiria|setubal|sintra|viseu;almada|barcelos|lagos|portimao;nazare|obidos|tavira;peniche|viana do castelo;fafe"],["Name a city or town in Greece.","Any city or town, not only the capital.","athens|heraklion|larissa|patras|thessaloniki;alexandroupoli|chania|ioannina|kavala|lamia|rhodes|serres|trikala|volos;corfu|kalamata|kos|mykonos;nafplio|piraeus;elefsina|veria;drama"],["Name a city or town in Turkey.","Any city or town, not only the capital.","ankara|antalya|bursa|istanbul|izmir;adana|denizli|diyarbakir|eskisehir|gaziantep|kayseri|konya|mersin|samsun;erzurum|malatya|sanliurfa|trabzon;alanya|bodrum|fethiye;canakkale|edirne;kemer"],["Name a city or town in the Netherlands.","Any city or town, not only the capital.","amsterdam|eindhoven|hague|rotterdam|utrecht;almere|apeldoorn|arnhem|breda|enschede|groningen|haarlem|nijmegen|tilburg;amersfoort|den bosch|zaanstad|zwolle;delft|leiden|maastricht;alkmaar|deventer;dordrecht"],["Name a city or town in Switzerland.","Any city or town, not only the capital.","basel|bern|geneva|lausanne|zurich;biel|chur|fribourg|lucerne|lugano|neuchatel|st gallen|thun|winterthur;interlaken|montreux|schaffhausen|sion;davos|locarno|zermatt;vevey|yverdon;bellinzona"],["Name a city or town in Sweden.","Any city or town, not only the capital.","gothenburg|malmo|stockholm|uppsala|vasteras;boras|gavle|helsingborg|jonkoping|linkoping|lund|norrkoping|orebro|umea;karlstad|sodertalje|taby|vaxjo;halmstad|lulea|ostersund;sundsvall|trollhattan;kalmar"],["Name a city or town in Poland.","Any city or town, not only the capital.","krakow|lodz|poznan|warsaw|wroclaw;bialystok|bydgoszcz|czestochowa|gdansk|gdynia|katowice|lublin|radom|szczecin;gliwice|kielce|rzeszow|torun;bielsko biala|olsztyn|zabrze;bytom|zielona gora;opole"],["Name a capital city in North America.","A capital of a country or territory in North America.","havana|kingston|mexico city|ottawa|washington dc;belmopan|guatemala city|managua|nassau|panama city|port au prince|san jose|san salvador|santo domingo|tegucigalpa;basseterre|castries|kingstown|st george s;bridgetown|philipsburg|port of spain;oranjestad|willemstad;nuuk"],["Name a capital city in Oceania.","A capital of a country or territory in Oceania.","canberra|honiara|port moresby|suva|wellington;apia|funafuti|majuro|nuku alofa|pago pago|palikir|port vila|tarawa|yaren;alofi|avarua|noumea|papeete;hagatna|mata utu|ngerulmud;kingston;adamstown"],["Name a famous landmark.","A famous place or building.","big ben|eiffel tower|great wall of china|statue of liberty|taj mahal;brandenburg gate|christ the redeemer|colosseum|empire state building|golden gate bridge|notre dame|pyramids of giza|sagrada familia|sydney opera house|tower bridge;angkor wat|machu picchu|petra|stonehenge;acropolis|space needle|times square;burj khalifa|leaning tower of pisa;mount rushmore"],["Name a national park.","A protected park with a name.","grand canyon|kruger|serengeti|yellowstone|yosemite;acadia|banff|bryce canyon|death valley|everglades|glacier|great smoky mountains|joshua tree|rocky mountain|zion;jasper|kilimanjaro|plitvice lakes|torres del paine;daintree|fiordland|kakadu;galapagos|uluru kata tjuta;tikal"],["Name a waterfall.","A named waterfall.","angel falls|iguazu falls|niagara falls|victoria falls|yosemite falls;boyoma falls|dettifoss|dudhsagar falls|gullfoss|jog falls|kaieteur falls|khone falls|rhine falls|sutherland falls|tugela falls;ban gioc falls|huangguoshu falls|multnomah falls|plitvice falls;bridalveil falls|havasu falls|shoshone falls;staubbach falls|wailua falls;trummelbach falls"],["Name a beach or beach resort.","A named beach or beach resort.","bondi beach|copacabana|ipanema|miami beach|waikiki beach;blackpool|bournemouth|brighton|jumeirah|kuta|malibu|palm beach|patong|santa monica|venice beach;bondi|boracay|maya bay|nha trang|seven mile beach|waikiki;canggu|seminyak|tulum;sanya|varadero;bora bora"],["Name a canal.","A named canal.","corinth canal|erie canal|kiel canal|panama canal|suez canal;damse vaart|gota canal|grand canal|herengracht|jiangnan canal|manchester ship canal|rideau canal|volga don canal|welland canal|white sea canal;birmingham canal|caledonian canal|kennet and avon canal|leeds and liverpool canal;danube black sea canal|houston ship channel|sault ste marie canal;mittellandkanal|rhine main danube canal;albert canal"],["Name a mountain range.","Pick a long chain of mountains.","himalayas|andes|rockies|rocky mountains|alps;pyrenees|urals|ural mountains|carpathians|caucasus|atlas mountains|hindu kush|karakoram|tian shan|altai mountains|appalachians;appalachian mountains|sierra nevada;cascade range;drakensberg;zagros mountains"],["Name a strait.","Pick a narrow water passage between two lands.","strait of gibraltar|gibraltar strait|bosphorus|bosporus|dardanelles|strait of hormuz|hormuz strait;malacca strait|strait of malacca|strait of magellan|magellan strait|bering strait|cook strait|torres strait|bass strait|strait of otranto|strait of messina|palk strait;sunda strait|lombok strait;bab el mandeb;davis strait;denmark strait"],["Name a peninsula.","Pick a piece of land with sea on three sides.","arabian peninsula|iberian peninsula|balkan peninsula|scandinavian peninsula;italian peninsula|korean peninsula|yucatan peninsula|florida peninsula|baja california peninsula|sinai peninsula|kola peninsula|kamchatka peninsula|labrador peninsula;alaska peninsula|malay peninsula;jutland;peloponnese;cape york peninsula"],["Name a gulf.","Pick a large inlet of the sea.","gulf of mexico|gulf of maine|gulf of aden|gulf of oman;gulf of guinea|gulf of alaska|gulf of california|gulf of thailand|gulf of bothnia|gulf of finland|gulf of st lawrence|gulf of carpentaria|gulf of tonkin;gulf of sidra|gulf of corinth;gulf of suez;gulf of aqaba;gulf of riga"],["Name a volcano.","Pick a mountain that can erupt.","mount etna|mount vesuvius|mauna loa|kilauea;krakatoa|mount pinatubo|mount st helens|mount pelee|mount unzen|eyjafjallajokull|mount erebus|mount tambora|mount merapi;mount nyiragongo|mount teide;stromboli;mount rainier;mount fuji"],["Name a cave.","Pick a natural hollow in rock.","mammoth cave|carlsbad caverns|jewel cave|wind cave;lechuguilla cave|sistema sac actun|son doong cave|eisriesenwelt|postojna cave|skocjan caves|lascaux cave|altamira cave|chauvet cave;waitomo caves|jenolan caves;reed flute cave;fingal s cave;luray caverns"],["Name a bay.","Pick a sheltered stretch of coast.","bay of bengal|hudson bay|chesapeake bay|san francisco bay;tokyo bay|guanabara bay|ha long bay|halong bay|bay of plenty|bay of fundy|monterey bay|galway bay|dublin bay|false bay;table bay|botany bay;moreton bay;shark bay;cape cod bay"],["Name an archipelago.","Pick a group of islands.","malay archipelago|philippine archipelago|japanese archipelago|hawaiian islands;galapagos islands|canary islands|azores|balearic islands|cyclades|andaman islands|nicobar islands|lakshadweep|chagos archipelago;society islands|marquesas islands;tuamotu archipelago;bismarck archipelago;lofoten islands"],["Name a plateau.","Pick a raised flat area of land.","tibetan plateau|colorado plateau|deccan plateau|iranian plateau;anatolian plateau|appalachian plateau|cumberland plateau|ozark plateau|altiplano|patagonian plateau|ethiopian plateau|east african plateau|brazilian highlands;guiana highlands|loess plateau;ordos plateau;yunnan guizhou plateau;jos plateau"],["Name a valley.","Pick a low strip between hills.","yosemite valley|napa valley|fergana valley|monument valley;valley of the kings|kathmandu valley|hunza valley|swat valley|great rift valley|beqaa valley|douro valley|loire valley|rhine valley;moselle valley|barossa valley;hunter valley;willamette valley;shenandoah valley"],["Name a glacier.","Pick a slow-moving river of ice.","perito moreno glacier|aletsch glacier|mer de glace|fox glacier;franz josef glacier|tasman glacier|hooker glacier|exit glacier|bering glacier|hubbard glacier|margerie glacier|lambert glacier|beardmore glacier;vatnajokull|jostedalsbreen;svartisen;pasterze;rhone glacier"],["Name a river delta.","Pick land built up at a river mouth.","nile delta|ganges delta|mekong delta|mississippi delta;danube delta|niger delta|indus delta|rhine delta|rhone delta|ebro delta|po delta|orinoco delta|amazon delta;parana delta|volga delta;lena delta;mackenzie delta;yukon delta"],["Name an oasis.","Pick a green spot in a dry region.","siwa oasis|kharga oasis|dakhla oasis|farafra oasis;bahariya oasis|fayum oasis|faiyum oasis|al ahsa oasis|kufra oasis|ghadames oasis|tozeur oasis|timimoun oasis|huacachina|ein gedi;merv oasis|palmyra oasis;turpan oasis;kashgar oasis;gaberoun oasis"],["Name a coral reef.","Pick a ridge of coral near the surface.","great barrier reef|belize barrier reef|new caledonia barrier reef|mesoamerican barrier reef;florida reef|apo reef|tubbataha reef|raja ampat reefs|sipadan reef|palancar reef|lighthouse reef|turneffe atoll|aldabra atoll;ningaloo reef|rowley shoals;scott reef;ashmore reef;houtman abrolhos"],["Name a mountain pass.","Pick a route through a mountain range.","khyber pass|brenner pass|gotthard pass|simplon pass;st bernard pass|mont cenis pass|khardung la|rohtang pass|nathu la|donner pass|tioga pass|independence pass|loveland pass;rabbit ears pass|crowsnest pass;salang pass;karakoram pass;susten pass"],["Name a canyon.","Pick a deep valley with steep sides.","cotahuasi canyon|antelope canyon|skippers canyon|zion canyon;waimea canyon|colca canyon|fish river canyon|tara river canyon|verdon gorge|charyn canyon|copper canyon|sumidero canyon|blyde river canyon;kings canyon|glen canyon;black canyon;palo duro canyon;sierra gorge"],["Name a state in India.","An Indian state, not a union territory.","goa|assam|bihar|kerala;gujarat|haryana|karnataka|madhya pradesh|maharashtra|odisha|punjab|rajasthan|tamil nadu;uttar pradesh|andhra pradesh;arunachal pradesh;chhattisgarh;himachal pradesh"],["Name a state in Mexico.","A Mexican state, not a city.","campeche|jalisco|colima|yucatan;chiapas|morelos|coahuila|durango|hidalgo|michoacan|nuevo leon|nayarit|sonora;sinaloa|aguascalientes;baja california;tlaxcala;zacatecas"],["Name a state in Brazil.","A Brazilian state, not a city.","bahia|ceara|goias|para;acre|alagoas|amapa|espirito santo|mato grosso|minas gerais|paraiba|piaui|rio grande do sul;rondonia|roraima;santa catarina;sergipe;tocantins"],["Name a province in Argentina.","An Argentine province, not a city.","salta|jujuy|tucuman|misiones;entre rios|corrientes|formosa|chaco|catamarca|santiago del estero|san juan|san luis|neuquen;rio negro|chubut;santa cruz;tierra del fuego;la pampa"],["Name a county in England.","An English ceremonial or historic county.","kent|devon|cornwall|yorkshire;essex|hampshire|wiltshire|norfolk|suffolk|surrey|sussex|somerset|dorset;cumbria|hertfordshire;oxfordshire;cambridgeshire;northumberland"],["Name a region in Italy.","An Italian region, not a city.","tuscany|trentino alto adige|aosta valley|lombardy;lazio|campania|veneto|piedmont|emilia romagna|puglia|liguria|calabria|umbria;marche|abruzzo;basilicata;molise;friuli venezia giulia"],["Name a department in France.","A French department, not a city.","loire atlantique|nord|loiret|savoie;bas rhin|haut rhin|haute savoie|isere|dordogne|finistere|morbihan|vendee|charente maritime;pyrenees atlantiques|vaucluse;bouches du rhone;alpes maritimes;loir et cher"],["Name a canton in Switzerland.","A Swiss canton, not a city.","vaud|valais|ticino|graubunden;aargau|thurgau|solothurn|schwyz|basel landschaft|glarus|jura|basel stadt|obwalden;nidwalden|uri;zug;appenzell innerrhoden;appenzell ausserrhoden"],["Name a province in Spain.","A Spanish province, not a city.","a coruna|alava|albacete|baleares;caceres|cantabria|castellon|ciudad real|zamora|huesca|la rioja|las palmas|lleida;lugo|navarra;ourense;palencia;pontevedra"],["Name a county in Ireland.","A county on the island of Ireland.","antrim|armagh|cavan|clare;donegal|fermanagh|kildare|laois|leitrim|longford|louth|mayo|meath;monaghan|offaly;roscommon;tipperary;westmeath"],["Name a region in Peru.","A Peruvian region, not a city.","amazonas|ancash|apurimac|arequipa;ayacucho|cajamarca|cusco|huancavelica|huanuco|ica|junin|la libertad;lambayeque|loreto;madre de dios;moquegua;san martin"],["Name a department in Colombia.","A Colombian department, not a city.","antioquia|arauca|atlantico|boyaca;caldas|caqueta|casanare|cauca|cesar|choco|cundinamarca|huila|la guajira;magdalena|meta;narino;putumayo;quindio"],["Name a state in Venezuela.","A Venezuelan state, not a city.","anzoategui|apure|aragua|barinas;carabobo|cojedes|delta amacuro|trujillo|guarico|lara|bolivar|monagas|nueva esparta;portuguesa|tachira;la guaira;yaracuy;zulia"],["Name a province in Ecuador.","An Ecuadorian province, not a city.","azuay|canar|carchi|el oro;esmeraldas|guayas|imbabura|loja|los rios|manabi|morona santiago|napo|orellana;pastaza|pichincha;santa elena;zamora chinchipe;sucumbios"],["Name a county in Romania.","A Romanian county, not a city.","alba|arad|arges|bacau;bihor|bistrita nasaud|botosani|braila|brasov|buzau|cluj|constanta|covasna;dolj|galati;gorj;harghita;hunedoara"],["Name a province in Thailand.","A Thai province, not a city.","chiang mai|chiang rai|chonburi|khon kaen;lampang|lamphun|lopburi|nakhon pathom|nakhon ratchasima|nakhon si thammarat|nan|nonthaburi|pathum thani;phang nga|phetchaburi;phitsanulok;phuket;rayong"]],"c":[["Name a film that won Best Picture.","Any winner of the Academy Award for Best Picture.","godfather|titanic;braveheart|departed|forrest gump|gladiator|rocky;american beauty|everything everywhere all at once|lord of the rings the return of the king|moonlight|oppenheimer|parasite|silence of the lambs|slumdog millionaire;12 years a slave|ben hur|birdman|casablanca|gone with the wind|green book|lawrence of arabia|nomadland|shape of water|spotlight;a beautiful mind|amadeus|annie hall|artist|chariots of fire|chicago|crash|deer hunter|english patient|gandhi|hurt locker|no country for old men|out of africa|shakespeare in love;a man for all seasons|all the king s men|cavalcade|cimarron|coda|gigi|going my way|great ziegfeld|in the heat of the night|lost weekend|midnight cowboy|oliver|patton|tom jones"],["Name a film that won Best Animated Feature.","Any winner of the animation prize.","finding nemo|frozen|shrek|toy story 3|up;coco|incredibles|inside out|spirited away|wall e;rango|ratatouille|toy story 4|wallace and gromit|walle;big hero 6|brave|happy feet|zootopia|zootropolis;boy and the heron|encanto|soul|spider man into the spider verse;flow|guillermo del toro s pinocchio|pinocchio"],["Name a film that won Best International Feature.","Any film that won this Oscar.","cinema paradiso|life is beautiful|parasite;amour|crouching tiger|crouching tiger hidden dragon|sea inside;another round|mar adentro|roma|son of saul;all quiet on the western front|drive my car|great beauty|kolya;departures|i m still here|zone of interest;a separation|salesman"],["Name a film that won Best Visual Effects.","Any film that won this Oscar.","jurassic park|lord of the rings the return of the king|matrix|star wars|titanic;avatar|dune|gravity|inception|interstellar|lord of the rings;blade runner 2049|dune part two|ex machina|jungle book|king kong|pirates of the caribbean;1917|curious case of benjamin button|first man|hugo|life of pi|spider man 2;alien|e t|godzilla minus one|tenet|terminator 2;gladiator|independence day|who framed roger rabbit"],["Name a film with an Oscar-winning song.","Any film with a song that won the Oscar.","frozen|lion king|titanic;aladdin|beauty and the beast|bodyguard|little mermaid|selma;8 mile|a star is born|coco|la la land|spectre;dirty dancing|flashdance|pocahontas|skyfall|top gun;breakfast at tiffany s|philadelphia|way we were|wizard of oz;love story|pinocchio"],["Name a film that won Best Original Screenplay.","Any film that won this Oscar.","almost famous|eternal sunshine|good will hunting|lost in translation|pulp fiction;eternal sunshine of the spotless mind|get out|her|juno|little miss sunshine|parasite;birdman|king s speech|manchester by the sea|midnight in paris|promising young woman|spotlight;crash|django unchained|hurt locker|milk|piano|talk to her;annie hall|apartment|citizen kane|network;american beauty|chinatown|thelma and louise"],["Name a film that won Best Director.","Any film that won this Oscar.","forrest gump|schindler s list|titanic;artist|birdman|departed|gravity|king s speech|no country for old men|slumdog millionaire;braveheart|la la land|parasite|revenant|shape of water;everything everywhere all at once|nomadland|oppenheimer;lord of the rings the return of the king|saving private ryan;american beauty|hurt locker"],["Name a film that won Best Actor.","Any film that won this Oscar.","forrest gump|godfather|philadelphia;joker|oppenheimer|pianist|rain man|revenant|silence of the lambs|whale;capote|darkest hour|on the waterfront|raging bull;king s speech|milk|theory of everything;lincoln|there will be blood;last king of scotland|my left foot"],["Name a film that won Best Actress.","Any film that won this Oscar.","blind side|erin brockovich|la la land;black swan|everything everywhere all at once|monster s ball|nomadland|room|silence of the lambs|three billboards outside ebbing missouri;blue jasmine|iron lady|reader|still alice;boys don t cry|fargo|hours;eyes of tammy faye|poor things;monster|moonstruck"],["Name a film that won Best Adapted Screenplay.","Any film that won this Oscar.","forrest gump|godfather|schindler s list;12 years a slave|departed|lord of the rings the return of the king|no country for old men|silence of the lambs|slumdog millionaire|social network;call me by your name|imitation game|jojo rabbit|moonlight;american fiction|coda|women talking;argo|big short;brokeback mountain|precious"],["Name a film that won Best Original Score.","Any film that won this Oscar.","jaws|lion king|star wars;black panther|e t|finding nemo|la la land|lord of the rings the fellowship of the ring|titanic|up;dances with wolves|english patient|et|grand budapest hotel|out of africa;gravity|joker|soul;dune|life is beautiful;shape of water|social network"],["Name a film that won Best Cinematography.","Any film that won this Oscar.","avatar|lawrence of arabia|titanic;birdman|crouching tiger hidden dragon|gravity|la la land|revenant|saving private ryan|schindler s list;blade runner 2049|life of pi|roma|slumdog millionaire;1917|dune|mank;last emperor|legends of the fall;days of heaven|hugo"],["Name an actor who won the Academy Award for Best Actor.","Pick a winner of the lead acting prize.","tom hanks|jack nicholson|marlon brando|dustin hoffman;daniel day lewis|robert de niro|al pacino|anthony hopkins|denzel washington|leonardo dicaprio|russell crowe|sean penn|forest whitaker;philip seymour hoffman|joaquin phoenix;will smith;cillian murphy;adrien brody"],["Name an actress who won the Academy Award for Best Actress.","Pick a winner of the lead acting prize for women.","meryl streep|katharine hepburn|bette davis|vivien leigh;audrey hepburn|ingrid bergman|julia roberts|nicole kidman|halle berry|charlize theron|hilary swank|frances mcdormand|cate blanchett;kate winslet|natalie portman;emma stone;olivia colman;michelle yeoh"],["Name an actor who won the Academy Award for Best Supporting Actor.","Pick a winner of the supporting acting prize.","gene hackman|kevin spacey|robin williams|joe pesci;morgan freeman|michael caine|tim robbins|george clooney|javier bardem|heath ledger|christian bale|christoph waltz|jonathan kimble simmons|j k simmons;mark rylance|mahershala ali;sam rockwell;brad pitt;daniel kaluuya"],["Name an actress who won the Academy Award for Best Supporting Actress.","Pick a winner of the supporting acting prize for women.","dianne wiest|whoopi goldberg|angelina jolie|judi dench;marcia gay harden|jennifer connelly|catherine zeta jones|renee zellweger|rachel weisz|tilda swinton|penelope cruz|regina king|melissa leo;octavia spencer|lupita nyongo;patricia arquette;viola davis;allison janney"],["Name a director who won the Academy Award for Best Director.","Pick a winner of the top directing prize.","steven spielberg|martin scorsese|francis ford coppola|clint eastwood;oliver stone|james cameron|ang lee|steven soderbergh|roman polanski|peter jackson|danny boyle|kathryn bigelow|tom hooper;michel hazanavicius|alfonso cuaron;alejandro gonzalez inarritu;damien chazelle;chloe zhao"],["Name a screenwriter who won the Academy Award for Best Original Screenplay.","Pick a writer honoured for a new screenplay.","woody allen|quentin tarantino|diablo cody|dustin lance black;mark boal|david seidler|charlie kaufman|pedro almodovar|sofia coppola|spike jonze|armando bo|kenneth lonergan|jordan peele;martin mcdonagh|nick vallelonga;bong joon ho;emerald fennell;justine triet"],["Name a screenwriter who won the Academy Award for Best Adapted Screenplay.","Pick a writer honoured for a screenplay based on another work.","william goldman|mario puzo|ruth prawer jhabvala|michael blake;ted tally|brian helgeland|curtis hanson|stephen gaghan|ronald harwood|alexander payne|larry mcmurtry|joel coen|simon beaufoy;aaron sorkin|chris terrio;john ridley;graham moore;charles randolph"],["Name a cinematographer who won the Academy Award for Best Cinematography.","Pick a winner of the camera prize.","roger deakins|emmanuel lubezki|janusz kaminski|robert richardson;vittorio storaro|sven nykvist|conrad hall|haskell wexler|vilmos zsigmond|nestor almendros|freddie francis|john seale|chris menges;peter biziou|john toll;wally pfister;claudio miranda;hoyte van hoytema"],["Name a film editor who won the Academy Award for Best Film Editing.","Pick a winner of the editing prize.","thelma schoonmaker|walter murch|michael kahn|marcia lucas;paul hirsch|richard chew|pietro scalia|arthur schmidt|mike hill|daniel p hanley|stephen mirrione|angus wall|kirk baxter;william goldenberg|margaret sixel;john gilbert;lee smith;jennifer lame"],["Name a production designer who won the Academy Award for Best Production Design.","Pick a winner of the design prize.","cedric gibbons|ken adam|john box|stuart craig;dante ferretti|boris leven|norman reynolds|catherine martin|rick carter|robert stromberg|dan hennah|grant major|john myhre;adam stockhausen|david wasco;paul denham austerberry;hannah beachler;patrice vermette"],["Name a costume designer who won the Academy Award for Best Costume Design.","Pick a winner of the costume prize.","edith head|cecil beaton|dorothy jeakins|irene sharaff;orry kelly|colleen atwood|sandy powell|milena canonero|james acheson|albert wolsky|ruth e carter|jacqueline durran|jenny beavan;mark bridges|ann roth;michael o connor;alexandra byrne;paul tazewell"],["Name a make-up artist who won the Academy Award for Best Makeup and Hairstyling.","Pick a winner of the make-up prize.","rick baker|stan winston|dick smith|ve neill;steve laporte|joel harlow|greg cannom|michele burke|sarah monzani|peter king|richard taylor|howard berger|tami lane;david marti|montse ribe;mark coulier;john roy helland|j roy helland;kazu hiro"],["Name a sound mixer who won the Academy Award for Best Sound.","Pick a winner of the sound prize.","gary rydstrom|gregg landaker|gary summers|andy nelson;mark taylor|chris jenkins|scott millan|bob beemer|michael minkler|dominick tavella|david lee|paul massey|tim cavagin;john casali|mark weingarten;gary rizzo;lora hirschberg;michael semanick"],["Name a director who won the Academy Award for Best Documentary Feature.","Pick a filmmaker honoured for a feature documentary.","michael moore|davis guggenheim|louie psihoyos|charles ferguson;malik bendjelloul|laura poitras|ezra edelman|bryan fogel|elizabeth chai vasarhelyi|jimmy chin|steven bognar|julia reichert|pippa ehrlich;james reed|ahmir thompson|questlove;daniel roher;mstyslav chernov;errol morris"],["Name a filmmaker who won the Academy Award for Best Animated Short.","Pick a winner of the short animation prize.","john lasseter|nick park|michael dudok de wit|adam elliot;chris landreth|john canemaker|torill kove|kunio kato|patrick osborne|domee shi|matthew a cherry|michael govier|will mccormack;alberto mielgo|charlie mackesy;frederic back;richard williams;aleksandr petrov"],["Name a filmmaker who won the Academy Award for Best Live Action Short.","Pick a winner of the short live action prize.","terry george|jochen alexander freydank|joachim back|luke matheny;oorlagh george|shawn christensen|anders walter|mat kirkby|benjamin cleary|kristof deak|rachel shenton|chris overton|guy nattiv;jaime ray newman|marshall curry;travon free;martin desmond roe;aneil karia"],["Name a composer who won the Academy Award for Best Original Score.","Pick a winner of the score prize.","john williams|hans zimmer|ennio morricone|john barry;maurice jarre|nino rota|carmine coppola|vangelis|michel legrand|marvin hamlisch|alan menken|howard shore|ludwig goransson;trent reznor|atticus ross;alexandre desplat;michael giacchino;justin hurwitz"],["Name a songwriter who won the Academy Award for Best Original Song.","Pick a winner of the original song prize.","henry mancini|johnny mercer|tim rice|paul williams;giorgio moroder|keith forsey|dean pitchford|michael gore|randy newman|glen hansard|marketa irglova|allah rakha rahman|a r rahman|gulzar;paul epworth|kristen anderson lopez;robert lopez;benj pasek;justin paul"],["Name a person who received an Honorary Oscar.","Pick a recipient of the Academy's honorary award.","charlie chaplin|walt disney|orson welles|laurence olivier;cecil blount demille|cecil b demille|gene kelly|groucho marx|lillian gish|myrna loy|sophia loren|akira kurosawa|deborah kerr|robert redford;angela lansbury|hayao miyazaki;spike lee;jackie chan;agnes varda"],["Name a director who won the Palme d'Or.","Pick a filmmaker who took the top prize at Cannes.","federico fellini|michelangelo antonioni|david lynch|mike leigh;abbas kiarostami|lars von trier|ken loach|cristian mungiu|laurent cantet|apichatpong weerasethakul|terrence malick|michael haneke|abdellatif kechiche;nuri bilge ceylan|jacques audiard;ruben ostlund;hirokazu kore eda;julia ducournau"],["Name a winner of the Booker Prize.","A winner of the fiction prize.","salman rushdie|margaret atwood|ian mcewan|ben okri;penelope lively|peter carey|a s byatt|michael ondaatje|roddy doyle|james kelman|graham swift|arundhati roy|yann martel;john banville|kiran desai;anne enright;aravind adiga;hilary mantel"],["Name a winner of the Pulitzer Prize for Drama.","A winning playwright.","tennessee williams|arthur miller|edward albee|august wilson;wendy wasserstein|beth henley|sam shepard|david mamet|neil simon|lanford wilson|tracy letts|lynn nottage|annie baker;doug wright|martyna majok;michael r jackson;james ijames;quiara alegria hudes"],["Name a winner of the Pritzker Architecture Prize.","A winning architect.","philip johnson|oscar niemeyer|i m pei|frank gehry;zaha hadid|rem koolhaas|renzo piano|richard rogers|norman foster|tadao ando|kazuyo sejima|ryue nishizawa|shigeru ban;alejandro aravena|wang shu;toyo ito;glenn murcutt;luis barragan"],["Name a winner of the Turner Prize.","A winning British visual artist.","howard hodgkin|gilbert and george|anish kapoor|rachel whiteread;damien hirst|gillian wearing|chris ofili|steve mcqueen|wolfgang tillmans|keith tyson|grayson perry|jeremy deller|simon starling;mark wallinger|martin creed;tomma abts;richard wright;susan philipsz"],["Name a winner of the Eurovision Song Contest.","A winning act or singer.","secret garden|celine dion|dana international|conchita wurst;loreen|mans zelmerlow|salvador sobral|netta|duncan laurence|maneskin|kalush orchestra|jamala|emmelie de forest;alexander rybak|dima bilan;helena paparizou;ruslana;marija serifovic"],["Name a winner of the Ballon d'Or.","A winner of the men's football prize.","lionel messi|cristiano ronaldo|johan cruyff|franz beckenbauer;michel platini|zinedine zidane|ronaldo nazario|ronaldinho|kaka|fabio cannavaro|pavel nedved|luis figo|michael owen;andriy shevchenko|luka modric;karim benzema;george best;bobby charlton"],["Name a winner of the Nobel Peace Prize.","A person who won the peace prize.","nelson mandela|malala yousafzai|desmond tutu|mother teresa;martin luther king|dalai lama|aung san suu kyi|shirin ebadi|wangari maathai|muhammad yunus|al gore|kailash satyarthi|tawakkol karman;leymah gbowee|oscar arias;rigoberta menchu;jose ramos horta;carlos belo"],["Name a winner of the Pulitzer Prize for Poetry.","A winning poet.","edna st vincent millay|robert lowell|elizabeth bishop|robert penn warren;sylvia plath|mary oliver|rita dove|jorie graham|charles wright|philip levine|w s merwin|frank bidart|jericho brown;louise gluck|tracy k smith;sharon olds;carolyn kizer;gary snyder"]]};;
window.QUIRK = { pools: { a: makeBank(BANK.a), b: makeBank(BANK.b), c: makeBank(BANK.c) } };;
/* QUIRK game logic. Readable source; app.js is the minified build. */
(function () {
  "use strict";

  var TIERS = {
    grit:   { name: "Grit",   points: 10,  css: "tier-grit" },
    shale:  { name: "Shale",  points: 15,  css: "tier-shale" },
    quartz: { name: "Quartz", points: 30,  css: "tier-quartz" },
    silver: { name: "Silver", points: 60,  css: "tier-silver" },
    gold:   { name: "Gold",   points: 85,  css: "tier-gold" },
    quirk:  { name: "Quirk",  points: 100, css: "tier-quirk" }
  };

  var METRES_PER_POINT = 10;
  var ANSWER_MS = 25000;
  var FUSE_BLOCKS = 22;
  var STORE_KEY = "quirk.dive.v1";
  var FREE_KEY = "quirk.unlimited.v1";
  var PARTIAL_KEY = "quirk.partial.v1";
  var BANK_URL = "./bank.js?v=90";
  var ZONE_IDS = ["entrance", "moss", "dark", "crystal", "rift"];
  var PALETTE_TOKENS = ["panel", "ink", "dim", "accent", "accent-2", "btn", "btn-hover", "btn-ink", "input", "placeholder", "warn", "line", "rule", "glow", "disabled", "disabled-ink", "hot", "spent"];
  var palettes = null;
  var writtenTokens = {};
  var MODE = "daily";

  var DATA = window.QUIRK || null;
  var QUESTIONS = [];
  var DIVE_NO = 1;
  var bankReady = false;
  var bankLoading = false;
  var bankFailed = false;
  var bankPolls = 0;
  var pendingStart = !!window.__QUIRK_EARLY_START;
  var DIVE_EPOCH = Math.floor(Date.UTC(2026, 0, 1) / 86400000);

  function dayKey(date) {
    var d = date || new Date();
    var m = d.getMonth() + 1;
    var day = d.getDate();
    return d.getFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;
  }

  function dayNumber(date) {
    if (typeof date === "string") {
      var parts = date.split("-");
      return Math.floor(Date.UTC(+parts[0], +parts[1] - 1, +parts[2]) / 86400000);
    }
    var d = date || new Date();
    return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
  }

  function mod(value, size) { return ((value % size) + size) % size; }

  var loadedDay = dayKey();

  /* 120-day table: 4 plain, 2 place, 1 award a day, no shared answer and no
     repeated place subject. Each question appears three times. A plain
     question returns after 39 to 41 days; a place or award question returns
     after 40 days. The table is checked by test-bank.js; regenerate it if the
     bank changes. */
var ROTATION = [[80,153,87,92,10,29,28],[82,18,135,64,36,61,12],[145,69,30,136,75,3,7],[100,56,22,48,59,67,19],[45,31,152,63,11,74,16],[49,38,116,73,60,13,24],[29,148,59,40,20,28,36],[130,37,44,85,26,76,14],[107,122,21,147,57,30,6],[146,96,47,6,16,39,31],[113,4,83,68,6,45,32],[102,53,94,42,70,35,30],[120,155,108,115,72,25,25],[33,72,9,142,64,50,37],[60,62,101,57,32,56,4],[34,66,71,111,62,78,26],[11,89,23,140,52,33,10],[61,125,123,51,21,5,8],[143,41,151,54,14,19,22],[103,118,126,84,68,23,2],[65,119,158,156,38,49,27],[77,129,5,36,46,12,11],[76,8,67,141,43,53,39],[90,1,127,16,27,44,35],[105,95,27,110,31,55,20],[35,26,25,154,4,41,29],[91,112,52,14,48,15,9],[55,99,133,15,18,8,18],[139,70,20,98,66,71,5],[124,46,86,79,58,37,13],[109,7,0,157,54,2,38],[149,88,104,10,51,1,17],[134,19,114,13,9,65,34],[138,75,121,117,40,17,23],[128,81,58,2,47,24,21],[43,106,50,74,34,79,0],[93,131,17,24,7,69,1],[144,12,3,78,42,63,3],[137,132,97,28,77,73,33],[150,39,32,159,22,0,15],[80,82,87,92,10,29,28],[153,18,135,64,36,61,12],[100,69,30,136,75,3,7],[145,56,22,48,59,67,19],[49,31,152,63,11,74,16],[45,38,116,73,60,13,24],[29,130,59,40,20,28,36],[148,37,44,85,26,76,14],[146,122,21,147,57,30,6],[107,96,47,6,16,39,31],[102,4,83,68,6,45,32],[113,53,94,42,70,35,30],[33,155,108,115,72,25,25],[120,72,9,142,64,50,37],[66,62,101,57,32,56,4],[34,60,71,111,62,78,26],[11,61,23,140,52,33,10],[89,125,123,51,21,5,8],[103,41,151,54,14,19,22],[143,118,126,84,68,23,2],[65,77,158,156,38,49,27],[119,129,5,36,46,12,11],[90,8,67,141,43,53,39],[76,1,127,16,27,44,35],[154,95,27,110,31,55,20],[35,26,25,105,4,41,29],[55,112,52,14,48,15,9],[91,99,133,15,18,8,18],[124,70,20,98,66,71,5],[139,46,86,79,58,37,13],[149,7,0,157,54,2,38],[109,88,104,10,51,1,17],[138,19,114,13,9,65,34],[134,75,121,117,40,17,23],[43,81,58,2,47,24,21],[128,106,50,74,34,79,0],[144,131,17,24,7,69,1],[93,12,3,78,42,63,3],[150,132,97,28,77,73,33],[137,39,32,159,22,0,15],[80,135,87,92,10,29,28],[82,18,153,64,36,61,12],[145,100,30,136,75,3,7],[69,56,22,48,59,67,19],[38,31,152,63,11,74,16],[49,45,116,73,60,13,24],[29,85,59,40,20,28,36],[130,37,44,148,26,76,14],[96,122,21,147,57,30,6],[146,107,47,6,16,39,31],[94,4,83,68,6,45,32],[102,53,113,42,70,35,30],[72,155,108,115,72,25,25],[33,120,9,142,64,50,37],[60,62,66,57,32,56,4],[34,101,71,111,62,78,26],[11,125,23,140,52,33,10],[61,89,123,51,21,5,8],[118,41,151,54,14,19,22],[103,143,126,84,68,23,2],[65,129,158,156,38,49,27],[77,119,5,36,46,12,11],[127,8,67,141,43,53,39],[90,1,76,16,27,44,35],[105,154,27,110,31,55,20],[35,26,25,95,4,41,29],[99,112,52,14,48,15,9],[55,91,133,15,18,8,18],[86,70,20,98,66,71,5],[124,46,139,79,58,37,13],[88,7,0,157,54,2,38],[149,109,104,10,51,1,17],[121,19,114,13,9,65,34],[138,75,134,117,40,17,23],[106,81,58,2,47,24,21],[43,128,50,74,34,79,0],[93,144,17,24,7,69,1],[131,12,3,78,42,63,3],[39,132,97,28,77,73,33],[150,137,32,159,22,0,15]]

  function buildQuestions(day) {
    var n = dayNumber(day);
    var pools = DATA.pools;
    var row = ROTATION[mod(n - DIVE_EPOCH, ROTATION.length)];
    var picked = [
      pools.a[row[0]], pools.a[row[1]], pools.a[row[2]], pools.a[row[3]],
      pools.b[row[4]], pools.b[row[5]], pools.c[row[6]]
    ];
    var i;
    var seed = mod(n + 1, 2147483646) + 1;
    var groups = [[0, 4], [4, 6], [6, 7]];
    for (var g = 0; g < groups.length; g += 1) {
      for (i = groups[g][1] - 1; i > groups[g][0]; i -= 1) {
        seed = (seed * 16807) % 2147483647;
        var j = groups[g][0] + seed % (i - groups[g][0] + 1);
        var t = picked[i];
        picked[i] = picked[j];
        picked[j] = t;
      }
    }
    return picked;
  }

  /* Unlimited draws from every question in the bank, in a shuffled bag.
     No question repeats until the bag is empty, then a fresh shuffle starts.
     The first draw of a new bag never repeats the last question shown. */
  function shuffleBag(list) {
    for (var i = list.length - 1; i > 0; i -= 1) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = list[i];
      list[i] = list[j];
      list[j] = t;
    }
    return list;
  }

  function freeBag(previous) {
    var pools = DATA.pools;
    var bag = shuffleBag([].concat(pools.a, pools.b, pools.c));
    if (previous && bag.length > 1 && bag[0].q === previous.q) {
      var j = 1 + Math.floor(Math.random() * (bag.length - 1));
      var t = bag[0];
      bag[0] = bag[j];
      bag[j] = t;
    }
    return bag;
  }

  function setDay() {
    var day = dayKey();
    if (day !== loadedDay || !QUESTIONS.length) {
      loadedDay = day;
      QUESTIONS = buildQuestions(day);
      DIVE_NO = Math.max(1, dayNumber(day) - DIVE_EPOCH + 1);
    }
  }

  function $(id) { return document.getElementById(id); }

  var screens = {
    start: $("screen-start"),
    dive: $("screen-dive"),
    end: $("screen-end")
  };

  var run = { index: 0, points: 0, results: [], phase: "idle", tick: 0, timeout: 0, day: "", dive: 1, saved: false, replay: false, reloaded: false, kept: null, free: false };
  var fuseEl = $("fuse");
  var fuseBlocks = [];
  var lastZone = "";
  var lastOn = -1;
  var lastHot = null;
  var countTimer = 0;
  var nextReadyAt = 0;
  var updateReady = false;
  var updateReloading = false;
  var updateChecking = false;

  /* ---------- helpers ---------- */

  function show(name) {
    Object.keys(screens).forEach(function (key) {
      screens[key].classList.toggle("hidden", key !== name);
    });
    window.scrollTo(0, 0);
  }

  function norm(text) {
    return String(text)
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .replace(/\s+/g, " ");
  }

  function numberVocab() {
    if (numberVocab.ones) { return numberVocab.words; }
    numberVocab.words = {
      zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
      eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
      fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
      twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70,
      eighty: 80, ninety: 90
    };
    numberVocab.scale = { hundred: 100, thousand: 1000, million: 1000000 };
    numberVocab.ones = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
    numberVocab.tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
    return numberVocab.words;
  }

  function parseNumbers(tokens) {
    var words = numberVocab();
    var scale = numberVocab.scale;
    var vals = [];
    for (var i = 0; i < tokens.length; i += 1) {
      var t = tokens[i];
      if (Object.prototype.hasOwnProperty.call(words, t)) { vals.push(words[t]); }
      else if (Object.prototype.hasOwnProperty.call(scale, t)) { vals.push(scale[t]); }
      else if (/^\d+$/.test(t)) { vals.push(parseInt(t, 10)); }
      else { return null; }
    }
    if (!vals.length) { return null; }
    if (vals.length > 1) {
      var digits = true;
      for (i = 0; i < vals.length; i += 1) { if (vals[i] > 9) { digits = false; break; } }
      if (digits) {
        var text = "";
        for (i = 0; i < vals.length; i += 1) { text += String(vals[i]); }
        return parseInt(text, 10);
      }
    }
    var hasScale = false;
    for (i = 0; i < vals.length; i += 1) { if (vals[i] >= 100) { hasScale = true; break; } }
    if (!hasScale) {
      if (vals.length === 2 && vals[0] >= 10 && vals[0] <= 99 && vals[1] >= 10 && vals[1] <= 99) {
        return vals[0] * 100 + vals[1];
      }
      if (vals.length === 3 && vals[0] >= 10 && vals[0] <= 99 && vals[1] >= 10 && vals[1] <= 99 && vals[2] < 10) {
        return vals[0] * 100 + vals[1] + vals[2];
      }
      if (vals.length === 2 && vals[0] >= 10 && vals[0] <= 99 && vals[1] < 10 && vals[0] % 10 === 0) {
        return vals[0] + vals[1];
      }
      var sum = 0;
      for (i = 0; i < vals.length; i += 1) { sum += vals[i]; }
      return sum;
    }
    var total = 0;
    var current = 0;
    for (i = 0; i < vals.length; i += 1) {
      if (vals[i] === 100) { current = (current || 1) * 100; }
      else if (vals[i] === 1000) { total += (current || 1) * 1000; current = 0; }
      else if (vals[i] === 1000000) { total += (current || 1) * 1000000; current = 0; }
      else { current += vals[i]; }
    }
    return total + current;
  }

  function canonNumbers(text) {
    var words = numberVocab();
    var scale = numberVocab.scale;
    var tokens = String(text).split(" ");
    var out = [];
    var i = 0;
    function isNum(t) {
      return /^\d+$/.test(t) || Object.prototype.hasOwnProperty.call(words, t) || Object.prototype.hasOwnProperty.call(scale, t);
    }
    while (i < tokens.length) {
      if (!isNum(tokens[i])) { out.push(tokens[i]); i += 1; continue; }
      var run = [];
      while (i < tokens.length) {
        if (isNum(tokens[i])) { run.push(tokens[i]); i += 1; continue; }
        if (tokens[i] === "and" && run.length && i + 1 < tokens.length && isNum(tokens[i + 1])) { i += 1; continue; }
        break;
      }
      var value = parseNumbers(run);
      if (value === null) { for (var j = 0; j < run.length; j += 1) { out.push(run[j]); } }
      else { out.push(String(value)); }
    }
    return out.join(" ");
  }

  function wordsForNumber(n) {
    numberVocab();
    var v = numberVocab;
    function under100(x) {
      if (x < 20) { return v.ones[x]; }
      return v.tens[Math.floor(x / 10)] + (x % 10 ? " " + v.ones[x % 10] : "");
    }
    function under1000(x) {
      if (x < 100) { return under100(x); }
      return under100(Math.floor(x / 100)) + " hundred" + (x % 100 ? " " + under100(x % 100) : "");
    }
    if (n < 20) { return v.ones[n]; }
    if (n < 100) { return under100(n); }
    if (n < 1000) { return under1000(n); }
    if (n < 10000) {
      if (n >= 1900 && n <= 2099) {
        var hi = Math.floor(n / 100);
        var lo = n % 100;
        if (!lo) { return under100(hi) + " hundred"; }
        if (lo < 10) { return under100(hi) + " oh " + v.ones[lo]; }
        return under100(hi) + " " + under100(lo);
      }
      return v.ones[Math.floor(n / 1000)] + " thousand" + (n % 1000 ? " " + under1000(n % 1000) : "");
    }
    return String(n);
  }

  function compact(text) { return String(text).replace(/[^a-z0-9]/g, ""); }
  function isLetter(ch) { return ch >= "a" && ch <= "z"; }

  function keyForms(key) {
    if (keyForms.cache && keyForms.cache[key]) { return keyForms.cache[key]; }
    keyForms.cache = keyForms.cache || {};
    var forms = [key];
    var canon = canonNumbers(key);
    if (canon !== key) { forms.push(canon); }
    var tokens = key.split(" ");
    var changed = false;
    var words = tokens.map(function (t) {
      if (/^\d+$/.test(t) && t.length <= 4) { changed = true; return wordsForNumber(parseInt(t, 10)); }
      return t;
    });
    if (changed) { forms.push(words.join(" ")); }
    var out = [];
    for (var i = 0; i < forms.length; i += 1) { if (forms[i] && out.indexOf(forms[i]) < 0) { out.push(forms[i]); } }
    keyForms.cache[key] = out;
    return out;
  }

  function pluralForms(key) {
    var out = [key + "s"];
    if (/y$/.test(key)) { out.push(key.slice(0, -1) + "ies"); }
    if (/(ch|sh|ss|x|z|o)$/.test(key)) { out.push(key + "es"); }
    if (/f$/.test(key)) { out.push(key.slice(0, -1) + "ves"); }
    if (/fe$/.test(key)) { out.push(key.slice(0, -2) + "ves"); }
    return out;
  }

  function knownAnswers() {
    if (knownAnswers.cache) { return knownAnswers.cache; }
    knownAnswers.cache = {};
    if (typeof DATA === "undefined" || !DATA || !DATA.pools) { return knownAnswers.cache; }
    function addKnown(form) {
      if (!form) { return; }
      knownAnswers.cache[form] = true;
      if (form.slice(0, 4) === "the ") { knownAnswers.cache[form.slice(4)] = true; }
      else { knownAnswers.cache["the " + form] = true; }
    }
    var groups = [DATA.pools.a, DATA.pools.b, DATA.pools.c];
    for (var g = 0; g < groups.length; g += 1) {
      for (var q = 0; q < groups[g].length; q += 1) {
        var question = groups[g][q];
        var keys = Object.keys(question.answers);
        var heads = headsFor(question);
        for (var k = 0; k < keys.length; k += 1) {
          var key = keys[k];
          var forms = keyForms(key);
          for (var f = 0; f < forms.length; f += 1) { addKnown(forms[f]); }
          if (key.length >= 3) {
            var plurals = pluralForms(key);
            for (var p = 0; p < plurals.length; p += 1) { addKnown(plurals[p]); }
          }
          for (var h = 0; h < heads.length; h += 1) { addKnown(heads[h] + key); }
        }
      }
    }
    return knownAnswers.cache;
  }

  function isKnownAnswer(text) {
    var key = norm(text);
    if (!key) { return false; }
    var known = knownAnswers();
    if (known[key]) { return true; }
    return !!known[canonNumbers(key)];
  }

  function oneEdit(a, b) {
    if (a === b) { return false; }
    var la = a.length;
    var lb = b.length;
    if (la === lb) {
      var diff = [];
      for (var i = 0; i < la; i += 1) { if (a[i] !== b[i]) { diff.push(i); } }
      if (diff.length === 1) { return isLetter(a[diff[0]]) && isLetter(b[diff[0]]); }
      if (diff.length === 2 && diff[1] === diff[0] + 1) {
        var x = diff[0];
        var y = diff[1];
        return isLetter(a[x]) && isLetter(a[y]) && isLetter(b[x]) && isLetter(b[y]) && a[x] === b[y] && a[y] === b[x];
      }
      return false;
    }
    if (Math.abs(la - lb) !== 1) { return false; }
    var short = la < lb ? a : b;
    var long = la < lb ? b : a;
    var j = 0;
    while (j < short.length && short[j] === long[j]) { j += 1; }
    return isLetter(long[j]) && short.slice(j) === long.slice(j + 1);
  }

  function typoEntries(question) {
    if (question._typo) { return question._typo; }
    var out = [];
    var keys = Object.keys(question.answers);
    for (var i = 0; i < keys.length; i += 1) {
      if (compact(keys[i]).length < 5) { continue; }
      out.push({ id: question.answers[keys[i]], forms: keyForms(keys[i]).map(compact) });
    }
    question._typo = out;
    return out;
  }

  function typoFor(question, key) {
    var bare = key.slice(0, 4) === "the " ? key.slice(4) : key;
    var heads = headsFor(question);
    for (var h = 0; h < heads.length; h += 1) {
      if (bare.slice(0, heads[h].length) === heads[h]) { bare = bare.slice(heads[h].length); break; }
    }
    if (isKnownAnswer(key) || isKnownAnswer(bare)) { return null; }
    var cforms = keyForms(bare).map(compact);
    var entries = typoEntries(question);
    var ids = [];
    for (var i = 0; i < entries.length; i += 1) {
      var forms = entries[i].forms;
      var hit = false;
      for (var c = 0; c < cforms.length && !hit; c += 1) {
        for (var f = 0; f < forms.length; f += 1) {
          if (oneEdit(forms[f], cforms[c])) { hit = true; break; }
        }
      }
      if (hit && ids.indexOf(entries[i].id) < 0) { ids.push(entries[i].id); }
    }
    return ids.length === 1 ? ids[0] : null;
  }

  /* Accept "the godfather", "godfather" and common plurals for the same key. */
  function lookup(question, key) {
    var id = question.answers[key];
    if (!id && key.slice(0, 4) === "the ") { id = question.answers[key.slice(4)]; }
    if (!id) { id = question.answers["the " + key]; }
    return id;
  }

  /* A two-letter key is only itself: "go" scores, "gos" and "goes" do not.
     Stems of three letters or more can take a plural or a head word. */
  function stem(question, word) {
    return word.length >= 3 ? lookup(question, word) : null;
  }

  /* "Mount Everest" only belongs on the mountain question. A head word from
     another place question must not make a wrong answer score. */
  function headsFor(question) {
    var text = question.q;
    if (text.indexOf("Name a lake") === 0) { return ["lake ", "loch "]; }
    if (text.indexOf("Name a river") === 0) { return ["river "]; }
    if (text.indexOf("Name a mountain") === 0) { return ["mount ", "mt "]; }
    return [];
  }

  function tierFor(question, raw, noTypo) {
    var key = norm(raw);
    if (!key) { return null; }
    var id = lookup(question, key);
    if (!id && key.slice(-3) === "ies") { id = stem(question, key.slice(0, -3) + "y"); }
    if (!id && /(ches|shes|sses|xes|zes|oes)$/.test(key)) { id = stem(question, key.slice(0, -2)); }
    if (!id && key.slice(-3) === "ves") {
      id = stem(question, key.slice(0, -3) + "f");
      if (!id) { id = stem(question, key.slice(0, -3) + "fe"); }
    }
    if (!id && key.slice(-1) === "s") { id = stem(question, key.slice(0, -1)); }
    if (!id) {
      var numKey = canonNumbers(key);
      var numBare = numKey.slice(0, 4) === "the " ? numKey.slice(4) : numKey;
      var numKeys = Object.keys(question.answers);
      for (var n = 0; n < numKeys.length; n += 1) {
        var numOther = canonNumbers(numKeys[n]);
        var numOtherBare = numOther.slice(0, 4) === "the " ? numOther.slice(4) : numOther;
        if (numOther === numKey || numOtherBare === numBare) { id = question.answers[numKeys[n]]; break; }
      }
    }
    if (!id) {
      var bare = key.slice(0, 4) === "the " ? key.slice(4) : key;
      var heads = headsFor(question);
      for (var i = 0; i < heads.length; i += 1) {
        if (bare.slice(0, heads[i].length) === heads[i]) {
          id = lookup(question, bare.slice(heads[i].length));
          if (id) { break; }
        }
      }
    }
    if (!id) {
      /* Apostrophes and spacing should not decide an answer: McDonald's,
         Xi'an and Schindlers List reach the same compact form. */
      var compactKey = compact(key);
      var compactId = null, compactHits = 0;
      var allKeys = Object.keys(question.answers);
      for (var ck = 0; ck < allKeys.length; ck += 1) {
        if (compact(allKeys[ck]) === compactKey) {
          compactId = question.answers[allKeys[ck]];
          compactHits += 1;
        }
      }
      if (compactHits === 1) { id = compactId; }
    }
    if (!id && !noTypo) { id = typoFor(question, key); }
    if (!id) { return null; }
    return { id: id, tier: TIERS[id] };
  }

  function depthOf(points) { return points * METRES_PER_POINT; }

  function rankOf(result) {
    return result && result.tier && TIERS[result.tier] ? TIERS[result.tier] : null;
  }

  function metres(value) { return value.toLocaleString("en-US") + " m"; }

  function zoneFor(depth) {
    if (window.Art && window.Art.zoneAt) { return window.Art.zoneAt(depth); }
    var names = [
      [4500, "rift", "rift", "the rift"],
      [2500, "crystal", "crystal", "the crystal gallery"],
      [1000, "dark", "dark", "the dark zone"],
      [300, "moss", "moss", "the moss passage"],
      [0, "entrance", "entrance", "the entrance"]
    ];
    for (var i = 0; i < names.length; i += 1) {
      if (depth >= names[i][0]) {
        return { id: names[i][1], short: names[i][2], name: names[i][3], note: "The cave art did not start." };
      }
    }
    return { id: "entrance", short: "entrance", name: "the entrance", note: "The cave art did not start." };
  }

  /* The cave blends one zone into the next, so the panel blends too.
     The five zone palettes live in index.html. Read them once here. */
  function parseColour(text) {
    text = String(text || "").trim();
    if (!text) { return null; }
    if (text.charAt(0) === "#") {
      var hex = text.slice(1);
      if (hex.length === 3) {
        return [parseInt(hex.charAt(0) + hex.charAt(0), 16), parseInt(hex.charAt(1) + hex.charAt(1), 16), parseInt(hex.charAt(2) + hex.charAt(2), 16), 1];
      }
      if (hex.length === 6 || hex.length === 8) {
        return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16), hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1];
      }
      return null;
    }
    var match = text.match(/rgba?\(([^)]+)\)/);
    if (!match) { return null; }
    var parts = match[1].split(",");
    if (parts.length < 3) { return null; }
    return [parseFloat(parts[0]), parseFloat(parts[1]), parseFloat(parts[2]), parts.length > 3 ? parseFloat(parts[3]) : 1];
  }

  function readPalettes() {
    var out = {};
    var body = document.body;
    var before = body.getAttribute("data-zone") || "entrance";
    for (var i = 0; i < ZONE_IDS.length; i += 1) {
      body.setAttribute("data-zone", ZONE_IDS[i]);
      var computed = getComputedStyle(body);
      var tokens = {};
      for (var t = 0; t < PALETTE_TOKENS.length; t += 1) {
        var value = parseColour(computed.getPropertyValue("--" + PALETTE_TOKENS[t]));
        if (value) { tokens[PALETTE_TOKENS[t]] = value; }
      }
      out[ZONE_IDS[i]] = tokens;
    }
    body.setAttribute("data-zone", before);
    return out;
  }

  function applyPalette(tokens, zone) {
    if (!tokens) { return; }
    var style = document.body.style;
    for (var key in tokens) {
      if (!Object.prototype.hasOwnProperty.call(tokens, key)) { continue; }
      if (writtenTokens[key] === tokens[key]) { continue; }
      style.setProperty("--" + key, tokens[key]);
      writtenTokens[key] = tokens[key];
    }
    if (tokens.panel) {
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta && meta.getAttribute("content") !== tokens.panel) {
        meta.setAttribute("content", tokens.panel);
      }
    }
    if (zone) { applyZone(zone); }
  }

  function applyZone(zone) {
    if (!zone) { return; }
    var id = zone.id || "entrance";
    if (document.body.getAttribute("data-zone") !== id) {
      document.body.setAttribute("data-zone", id);
      if (!palettes) {
        var meta = document.querySelector('meta[name="theme-color"]');
        if (meta) {
          var panel = "";
          try { panel = getComputedStyle(document.body).getPropertyValue("--panel").trim(); } catch (error) { panel = ""; }
          if (panel) { meta.setAttribute("content", panel); }
        }
      }
    }
    if (zone.name === lastZone) { return; }
    lastZone = zone.name;
    var label = $("zone-now");
    if (!label) { return; }
    var narrow = false;
    try { narrow = window.matchMedia("(max-width: 480px)").matches; } catch (error) { narrow = false; }
    label.textContent = narrow ? zone.short : zone.name;
    label.classList.remove("pulse");
    void label.offsetWidth;
    label.classList.add("pulse");
  }

  function noteZone(depth) {
    applyZone(zoneFor(depth));
    if (window.Art && window.Art.syncPalette) { window.Art.syncPalette(); }
  }

  /* ---------- fuse ---------- */

  function buildFuse() {
    fuseEl.innerHTML = "";
    fuseBlocks = [];
    for (var i = 0; i < FUSE_BLOCKS; i++) {
      var block = document.createElement("i");
      fuseEl.appendChild(block);
      fuseBlocks.push(block);
    }
    lastOn = -1;
    lastHot = null;
  }

  /* The fuse has 22 blocks over 25 s, so it only changes about once a second.
     Touch the DOM on a block change, not on every frame. */
  function setFuse(fraction) {
    var left = Math.max(0, Math.min(1, fraction));
    var on = Math.ceil(left * FUSE_BLOCKS);
    if (on !== lastOn) {
      for (var i = 0; i < fuseBlocks.length; i++) {
        fuseBlocks[i].classList.toggle("spent", i >= on);
      }
      lastOn = on;
    }
    var hot = left < 0.25;
    if (hot !== lastHot) {
      fuseEl.classList.toggle("hot", hot);
      lastHot = hot;
    }
  }

  /* Wall-clock deadline, so the clock stays honest when the tab loses focus.
     A slow interval paints the fuse. No frame loop runs while the player types. */
  function countdown(ms, done) {
    var start = performance.now();
    window.clearInterval(run.tick);
    window.clearTimeout(run.timeout);

    function tick() {
      var t = Math.min((performance.now() - start) / ms, 1);
      setFuse(1 - t);
      if (t >= 1) { window.clearInterval(run.tick); }
    }
    run.tick = window.setInterval(tick, 200);

    run.timeout = window.setTimeout(function () {
      window.clearInterval(run.tick);
      setFuse(0);
      done();
    }, ms);
  }

  /* ---------- feel ---------- */

  var soundOn = true;
  try { soundOn = localStorage.getItem("quirk.sound.v1") !== "off"; } catch (error) { soundOn = true; }
  var audioCtx = null;

  var TIER_TINT = {
    grit: "#9b8f79", shale: "#b09a7c", quartz: "#cfe0ea",
    silver: "#c9d3dc", gold: "#f2b544", quirk: "#ff7fd0"
  };

  function tierColor(tier) { return TIER_TINT[tier.css] || "#f2b544"; }

  function unlockAudio() {
    if (audioCtx) { return audioCtx; }
    var Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) { return null; }
    try { audioCtx = new Ctor(); } catch (error) { audioCtx = null; }
    return audioCtx;
  }

  function tone(freq, dur, type, gain, when) {
    if (!soundOn) { return; }
    var ac = audioCtx;
    if (!ac) { return; }
    if (ac.state === "suspended") { ac.resume(); }
    var t = ac.currentTime + (when || 0);
    var osc = ac.createOscillator();
    var amp = ac.createGain();
    osc.type = type || "square";
    osc.frequency.setValueAtTime(freq, t);
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(gain || 0.05, t + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(amp);
    amp.connect(ac.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  /* Short synthesised tones, no files. The pitch drifts a little each time. */
  function chime(kind, tier) {
    var drift = 1 + (Math.random() - 0.5) * 0.04;
    if (kind === "answer") {
      var base = (330 + (tier || 0) * 3.2) * drift;
      tone(base, 0.09, "square", 0.045);
      tone(base * 1.5, 0.12, "triangle", 0.04, 0.06);
    } else if (kind === "pass") {
      tone(196 * drift, 0.12, "triangle", 0.04);
      tone(147 * drift, 0.16, "triangle", 0.035, 0.08);
    } else if (kind === "best") {
      tone(392 * drift, 0.1, "square", 0.04);
      tone(523 * drift, 0.1, "square", 0.04, 0.09);
      tone(659 * drift, 0.16, "triangle", 0.045, 0.18);
    } else if (kind === "copy") {
      tone(880 * drift, 0.05, "square", 0.03);
      tone(1320 * drift, 0.07, "square", 0.025, 0.05);
    } else if (kind === "next") {
      tone(150 * drift, 0.05, "triangle", 0.03);
    } else if (kind === "tick") {
      tone((520 + (tier || 0) * 2.4) * drift, 0.035, "square", 0.02);
    }
  }

  function buzz(pattern) {
    if (!navigator.vibrate) { return; }
    try { navigator.vibrate(pattern); } catch (error) { /* no haptics */ }
  }

  function ripple(button, event) {
    if (!button) { return; }
    var rect = button.getBoundingClientRect();
    var x = event && event.clientX ? event.clientX - rect.left : rect.width / 2;
    var y = event && event.clientY ? event.clientY - rect.top : rect.height / 2;
    var span = document.createElement("span");
    span.className = "fx-ripple";
    span.style.left = x + "px";
    span.style.top = y + "px";
    button.appendChild(span);
    window.setTimeout(function () { if (span.parentNode) { span.parentNode.removeChild(span); } }, 520);
  }

  function burst(el, tint) {
    if (!el) { return; }
    var card = document.querySelector("#screen-dive .card");
    if (!card) { return; }
    var r = el.getBoundingClientRect();
    var c = card.getBoundingClientRect();
    var n = 14;
    for (var i = 0; i < n; i += 1) {
      var bit = document.createElement("i");
      bit.className = "fx-bit";
      bit.style.left = Math.round(r.left - c.left + r.width * 0.5) + "px";
      bit.style.top = Math.round(r.top - c.top + r.height * 0.5) + "px";
      var a = (i / n) * 6.2832 + Math.random() * 0.4;
      var d = 18 + Math.random() * 46;
      bit.style.setProperty("--dx", Math.round(Math.cos(a) * d) + "px");
      bit.style.setProperty("--dy", Math.round(Math.sin(a) * d - 10) + "px");
      bit.style.background = tint;
      bit.style.animationDelay = Math.round(Math.random() * 40) + "ms";
      card.appendChild(bit);
      (function (node) {
        window.setTimeout(function () { if (node.parentNode) { node.parentNode.removeChild(node); } }, 720);
      }(bit));
    }
  }

  function sparks(fromEl, toEl, tint) {
    if (!fromEl || !toEl) { return; }
    var card = document.querySelector("#screen-dive .card");
    if (!card) { return; }
    var a = fromEl.getBoundingClientRect();
    var b = toEl.getBoundingClientRect();
    var c = card.getBoundingClientRect();
    for (var i = 0; i < 3; i += 1) {
      var s = document.createElement("i");
      s.className = "fx-spark";
      s.style.left = Math.round(a.left - c.left + a.width * 0.5) + "px";
      s.style.top = Math.round(a.top - c.top) + "px";
      s.style.setProperty("--dx", Math.round(b.left - c.left + b.width * 0.5 - (a.left - c.left + a.width * 0.5)) + "px");
      s.style.setProperty("--dy", Math.round(b.top - c.top - (a.top - c.top)) + "px");
      s.style.background = tint;
      s.style.animationDelay = (i * 40) + "ms";
      card.appendChild(s);
      (function (node) {
        window.setTimeout(function () { if (node.parentNode) { node.parentNode.removeChild(node); } }, 720);
      }(s));
    }
  }

  function rollPoints(el, points, tier) {
    if (!el) { return; }
    if (points === 0) { el.textContent = String(points); return; }
    var steps = [0.08, 0.18, 0.3, 0.42, 0.55, 0.64, 0.78, 0.88, 0.95, 1];
    var i = 0;
    el.textContent = "0";
    window.clearInterval(el._roll);
    el._roll = window.setInterval(function () {
      i += 1;
      el.textContent = String(Math.round(points * steps[Math.min(steps.length - 1, i - 1)]));
      chime("tick", tier);
      if (i >= steps.length) { window.clearInterval(el._roll); el.textContent = String(points); }
    }, 50);
  }

  function rollNumber(el, from, to, ms, tier) {
    if (!el) { return; }
    if (from === to) { el.textContent = metres(to); return; }
    var steps = [0.06, 0.16, 0.28, 0.38, 0.53, 0.63, 0.76, 0.87, 0.94, 1];
    var i = 0;
    el.textContent = metres(from);
    window.clearInterval(el._roll);
    el._roll = window.setInterval(function () {
      i += 1;
      el.textContent = metres(Math.round(from + (to - from) * steps[Math.min(steps.length - 1, i - 1)]));
      if (i >= steps.length) { window.clearInterval(el._roll); el.textContent = metres(to); }
    }, Math.max(30, ms / steps.length));
  }

  function setSound(on) {
    soundOn = !!on;
    var button = $("btn-sound");
    if (button) {
      button.textContent = soundOn ? "SND ON" : "SND OFF";
      button.setAttribute("aria-pressed", soundOn ? "true" : "false");
    }
    try { localStorage.setItem("quirk.sound.v1", soundOn ? "on" : "off"); } catch (error) { /* no store */ }
    if (soundOn) { chime("copy"); }
  }

  function sweep(card) {
    if (!card) { return; }
    card.classList.remove("fx-sweep");
    void card.offsetWidth;
    card.classList.add("fx-sweep");
    window.setTimeout(function () { card.classList.remove("fx-sweep"); }, 420);
  }

  function flash(card, tint) {
    if (!card) { return; }
    card.style.setProperty("--flash", tint);
    card.classList.remove("fx-flash");
    void card.offsetWidth;
    card.classList.add("fx-flash");
    window.setTimeout(function () { card.classList.remove("fx-flash"); }, 160);
  }

  /* ---------- hidden cave view ---------- */

  /* On the start screen only: up, up, down, down, left, right, left, right.
     Arrow keys or phone swipes enter it. Nothing shows until the last step,
     and arrow keys never scroll the page. The cave then fills the screen and
     the player walks its full depth with one small readout. */
  var CAVE_SEQ = ["up", "up", "down", "down", "left", "right", "left", "right"];
  var CAVE_FAIL = [0, 1, 0, 0, 0, 0, 0, 0]; /* longest border of each prefix */
  var CAVE_MAX = 7000;
  var CAVE_STEP = 150;
  var CAVE_SWIPE = 24;
  var secretAt = 0;
  var caveMode = false;
  var bankWhileCave = false;
  var caveDepth = 0;
  var caveTap = { at: 0, x: 0, y: 0 };
  var caveTouch = { active: false, lastY: 0, startX: 0, startY: 0, startAt: 0 };
  var secretSwipe = { active: false, x: 0, y: 0, done: false, lock: false };
  var caveDepthEl = $("cave-depth");

  function onStartScreen() {
    return !caveMode && !screens.start.classList.contains("hidden");
  }

  function caveMax() {
    var world = window.Art && window.Art.world ? window.Art.world() : null;
    return world && world.maxDepth ? world.maxDepth : CAVE_MAX;
  }

  /* CSS pixels per metre on this screen, so wheel and drag move the
     picture with the hand. */
  function caveScale() {
    var canvas = $("cave");
    var world = window.Art && window.Art.world ? window.Art.world() : null;
    if (!canvas || !world || !world.w || !world.pxPerM) { return 0.75; }
    var ratio = (canvas.clientWidth || 0) / world.w;
    return ratio > 0 ? ratio * world.pxPerM : world.pxPerM;
  }

  function showCaveDepth() {
    if (!caveDepthEl) { return; }
    caveDepthEl.textContent = metres(Math.round(caveDepth / 10) * 10);
  }

  function setCaveDepth(value) {
    var max = caveMax();
    caveDepth = Math.max(0, Math.min(max, value));
    showCaveDepth();
    if (window.Art && window.Art.caveAt) { window.Art.caveAt(caveDepth); }
  }

  function moveCave(delta) {
    if (!caveMode || !delta) { return; }
    setCaveDepth(caveDepth + delta);
  }

  /* Stray arrows never block the full sequence: a wrong arrow falls back to
     the longest start of the sequence that still fits what was typed. */
  function feedSecret(dir) {
    if (caveMode) { return; }
    while (secretAt > 0 && CAVE_SEQ[secretAt] !== dir) {
      secretAt = CAVE_FAIL[secretAt - 1];
    }
    if (CAVE_SEQ[secretAt] === dir) { secretAt += 1; }
    if (secretAt === CAVE_SEQ.length) {
      secretAt = 0;
      openCave();
    }
  }

  function openCave() {
    if (caveMode || !onStartScreen()) { return; }
    /* Stop every clock and any dive. Nothing is saved or rewritten. */
    window.clearInterval(run.tick);
    window.clearTimeout(run.timeout);
    window.clearInterval(countTimer);
    window.clearTimeout(refuseTimer);
    run.phase = "idle";
    pendingStart = false;
    secretAt = 0;
    caveMode = true;
    caveDepth = 0;
    caveTap.at = 0;
    caveTouch.active = false;
    document.documentElement.classList.add("cave-mode");
    document.body.classList.add("cave-mode");
    bindCaveEvents();
    if (window.Art && window.Art.enterCave) { window.Art.enterCave(0); }
    setCaveDepth(0);
    window.scrollTo(0, 0);
  }

  function closeCave() {
    if (!caveMode) { return; }
    caveMode = false;
    secretAt = 0;
    caveTouch.active = false;
    unbindCaveEvents();
    document.documentElement.classList.remove("cave-mode");
    document.body.classList.remove("cave-mode");
    if (window.Art && window.Art.leaveCave) { window.Art.leaveCave(); }
    if (window.Art) { window.Art.reset(); }
    caveDepth = 0;
    if (caveDepthEl) { caveDepthEl.textContent = "0 m"; }
    window.scrollTo(0, 0);
    var bankCameLate = bankWhileCave;
    bankWhileCave = false;
    if (bankCameLate && bankReady) {
      /* The bank landed while the cave hid the menus. Finish the normal
         home routing now: saved daily card, partial dive, or start. */
      resumeAfterBank();
      return;
    }
    hideBankNote();
    show("start");
    setMode(MODE);
    checkForUpdate();
  }

  function onSecretKey(event) {
    var key = event.key;
    if (!key) { return; }
    if (event.altKey || event.ctrlKey || event.metaKey) { return; }
    if (caveMode) {
      if (key === "Escape") {
        event.preventDefault();
        closeCave();
        return;
      }
      if (key === "ArrowUp" || key === "ArrowDown" || key === "ArrowLeft" || key === "ArrowRight") {
        event.preventDefault();
        if (key === "ArrowUp") { moveCave(-CAVE_STEP); }
        else if (key === "ArrowDown") { moveCave(CAVE_STEP); }
      }
      return;
    }
    if (!onStartScreen()) { return; }
    var dir = key === "ArrowUp" ? "up"
      : key === "ArrowDown" ? "down"
      : key === "ArrowLeft" ? "left"
      : key === "ArrowRight" ? "right" : "";
    if (!dir) { return; }
    event.preventDefault();
    if (event.repeat) { return; }
    feedSecret(dir);
  }

  /* Phone swipes on the start screen. One swipe per touch, read once the
     finger passes the threshold. */
  function onSecretTouchStart(event) {
    if (!onStartScreen() || event.touches.length !== 1) {
      secretSwipe.active = false;
      return;
    }
    var touch = event.touches[0];
    secretSwipe.active = true;
    secretSwipe.done = false;
    secretSwipe.x = touch.clientX;
    secretSwipe.y = touch.clientY;
    /* When the whole start card is on screen, a swipe has no scroll job:
       hold the page still while the sequence is entered. On a short screen
       or with a warning note showing, the page keeps its normal scroll so
       every message and Start stay reachable. */
    var startRect = screens.start ? screens.start.getBoundingClientRect() : null;
    var warnEl = $("warn-note");
    var warnOn = !!(warnEl && !warnEl.hidden);
    secretSwipe.lock = !!(startRect && startRect.top >= 0 && startRect.bottom <= window.innerHeight && !warnOn);
  }

  function readSecretSwipe(touch) {
    if (!secretSwipe.active || secretSwipe.done) { return; }
    var dx = touch.clientX - secretSwipe.x;
    var dy = touch.clientY - secretSwipe.y;
    var ax = dx < 0 ? -dx : dx;
    var ay = dy < 0 ? -dy : dy;
    if (ax < CAVE_SWIPE && ay < CAVE_SWIPE) { return; }
    secretSwipe.done = true;
    if (ax > ay) { feedSecret(dx > 0 ? "right" : "left"); }
    else { feedSecret(dy > 0 ? "down" : "up"); }
  }

  function onSecretTouchMove(event) {
    if (!onStartScreen() || event.touches.length !== 1) {
      secretSwipe.active = false;
      return;
    }
    if (secretSwipe.lock && event.cancelable) { event.preventDefault(); }
    readSecretSwipe(event.touches[0]);
  }

  function onSecretTouchEnd(event) {
    if (secretSwipe.active && onStartScreen() && !secretSwipe.done &&
        event.changedTouches && event.changedTouches.length === 1) {
      readSecretSwipe(event.changedTouches[0]);
    }
    secretSwipe.active = false;
  }

  /* Cave view controls: wheel and drag move the view, double tap or double
     click leaves, and Escape does the same from the keyboard. */
  function onCaveWheel(event) {
    if (!caveMode || event.ctrlKey) { return; }
    event.preventDefault();
    var unit = event.deltaMode === 1 ? 16 : (event.deltaMode === 2 ? window.innerHeight : 1);
    var px = event.deltaY * unit;
    if (px) { moveCave(px / caveScale()); }
  }

  function onCaveTouchStart(event) {
    if (event.touches.length !== 1) {
      caveTouch.active = false;
      return;
    }
    var touch = event.touches[0];
    caveTouch.active = true;
    caveTouch.lastY = touch.clientY;
    caveTouch.startX = touch.clientX;
    caveTouch.startY = touch.clientY;
    caveTouch.startAt = Date.now();
  }

  function onCaveTouchMove(event) {
    if (!caveTouch.active || event.touches.length !== 1) { return; }
    if (event.cancelable) { event.preventDefault(); }
    var touch = event.touches[0];
    var dy = caveTouch.lastY - touch.clientY;
    caveTouch.lastY = touch.clientY;
    if (dy) { moveCave(dy / caveScale()); }
  }

  function onCaveTouchEnd(event) {
    if (!caveTouch.active) { return; }
    caveTouch.active = false;
    /* No button lives in this view; stop the tap from clicking what comes back. */
    if (event.cancelable) { event.preventDefault(); }
    var touch = event.changedTouches && event.changedTouches[0];
    if (!touch) { return; }
    var dx = touch.clientX - caveTouch.startX;
    var dy = touch.clientY - caveTouch.startY;
    var moved = Math.abs(dx) + Math.abs(dy);
    if (moved > 12 || Date.now() - caveTouch.startAt > 350) { return; }
    var now = Date.now();
    if (now - caveTap.at < 400 && Math.abs(touch.clientX - caveTap.x) < 48 && Math.abs(touch.clientY - caveTap.y) < 48) {
      caveTap.at = 0;
      closeCave();
    } else {
      caveTap.at = now;
      caveTap.x = touch.clientX;
      caveTap.y = touch.clientY;
    }
  }

  function onCaveTouchCancel() {
    caveTouch.active = false;
  }

  function onCaveDoubleClick() {
    closeCave();
  }

  function bindCaveEvents() {
    window.addEventListener("wheel", onCaveWheel, { passive: false });
    window.addEventListener("touchstart", onCaveTouchStart, { passive: true });
    window.addEventListener("touchmove", onCaveTouchMove, { passive: false });
    window.addEventListener("touchend", onCaveTouchEnd, { passive: false });
    window.addEventListener("touchcancel", onCaveTouchCancel, { passive: true });
    window.addEventListener("dblclick", onCaveDoubleClick);
  }

  function unbindCaveEvents() {
    window.removeEventListener("wheel", onCaveWheel);
    window.removeEventListener("touchstart", onCaveTouchStart);
    window.removeEventListener("touchmove", onCaveTouchMove);
    window.removeEventListener("touchend", onCaveTouchEnd);
    window.removeEventListener("touchcancel", onCaveTouchCancel);
    window.removeEventListener("dblclick", onCaveDoubleClick);
  }

  /* ---------- round ---------- */

  function start() {
    beginRun(false);
  }

  function replay() {
    if (run.phase !== "done") { return; }
    beginRun(true);
  }

  /* Mode is always visible: a switch on the start card, a tag in the top bar
     and a label on the end card. Unlimited never writes the daily slot. */
  function setMode(mode) {
    MODE = mode === "free" ? "free" : "daily";
    var free = MODE === "free";
    document.body.classList.toggle("is-free", free);
    var dailyBtn = $("mode-daily");
    var freeBtn = $("mode-free");
    if (dailyBtn) {
      dailyBtn.classList.toggle("is-on", !free);
      dailyBtn.setAttribute("aria-pressed", free ? "false" : "true");
    }
    if (freeBtn) {
      freeBtn.classList.toggle("is-on", free);
      freeBtn.setAttribute("aria-pressed", free ? "true" : "false");
    }
    var startBtn = $("btn-start");
    if (startBtn) { startBtn.textContent = free ? "Unlimited descent" : "Begin descent"; }
    var note = $("start-note");
    if (note) {
      if (free) {
        var best = loadFree();
        note.textContent = best
          ? "No day lock, no end. Random questions until you stop. Best unlimited: " + metres(best.best.depth) + ". Daily dive kept apart."
          : "No day lock, no end. Random questions until you stop. Daily dive kept apart.";
      } else {
        note.textContent = "One dive a day. Same questions for everyone.";
      }
    }
  }

  function switchMode() {
    if (run.phase !== "done") { return; }
    if (run.free) {
      setMode("daily");
      enterHome();
      return;
    }
    setMode("free");
    beginRun(false);
  }

  function enterHome() {
    window.clearInterval(countTimer);
    var saved = loadRun();
    if (saved && MODE !== "free") {
      pendingStart = false;
      run.phase = "done";
      run.saved = true;
      run.replay = false;
      run.reloaded = true;
      run.kept = null;
      run.free = false;
      clearPartial();
      run.points = saved.points;
      run.results = saved.results || [];
      renderEnd(saved.depth);
      $("end-eyebrow").textContent = "Today's dive is done";
      $("dive-label").textContent = "Dive #" + (saved.dive || DIVE_NO);
      show("end");
      hideBankNote();
      if (window.Art) { window.Art.setDepth(saved.depth); }
      noteZone(saved.depth);
      var registered = registerWorker();
      if (registered && registered.then) {
        registered.then(checkForUpdate, function () {});
      }
      return true;
    }
    hideBankNote();
    show("start");
    setMode(MODE);
    if (window.Art) { window.Art.reset(); }
    checkForUpdate();
    return false;
  }

  function beginRun(isReplay) {
    if (!bankReady) {
      pendingStart = true;
      if (bankFailed) {
        bankFailed = false;
        window.__QUIRK_EARLY_BANK_FAILED = false;
        window.__QUIRK_BANK_STARTED = false;
        bankPolls = 0;
      }
      if (!bankLoading) { loadBank(); }
      showBankNote("Loading the cave…");
      return;
    }
    window.clearInterval(run.tick);
    window.clearTimeout(run.timeout);
    window.clearInterval(countTimer);
    window.clearTimeout(refuseTimer);
    setDay();
    var free = MODE === "free";
    /* Daily always uses today's fixed set; unlimited starts a fresh bag that
       holds every question in the bank. */
    QUESTIONS = free ? freeBag(null) : buildQuestions(dayKey());
    run = { index: 0, points: 0, results: [], phase: "idle", tick: 0, timeout: 0, day: dayKey(), dive: DIVE_NO, saved: false, replay: !!isReplay && !free, reloaded: false, kept: null, free: free };
    $("dive-label").textContent = free ? "Unlimited" : "Dive #" + DIVE_NO;
    lastZone = "";
    if (window.Art) { window.Art.reset(); }
    show("dive");
    ask();
  }

  /* Keep the player's own depth just below the card, whatever its height. */
  function updateLead() {
    if (!window.Art || !cave) { return; }
    var card = document.querySelector("#screen-dive .card");
    if (!card || screens.dive.classList.contains("hidden")) { return; }
    var cw = cave.clientWidth || 1;
    var world = window.Art.world ? window.Art.world() : null;
    var aw = (world && world.w) || 1;
    window.Art.setLead(Math.round(card.getBoundingClientRect().bottom * (aw / cw)) + 10);
  }

  /* One clock: it only runs while the field is open. No separate preview time. */
  function ask() {
    var question = QUESTIONS[run.index];
    run.phase = "typing";
    savePartial();

    var narrow = false;
    try { narrow = window.matchMedia("(max-width: 480px)").matches; } catch (error) { narrow = false; }
    $("qcount").textContent = run.free
      ? (narrow ? "Unlimited · Q " : "Unlimited · Question ") + (run.index + 1)
      : (narrow ? "Q " : "Question ") + (run.index + 1) + "/" + QUESTIONS.length;
    $("question").textContent = question.q;
    $("hint").textContent = question.hint || "";
    $("depth-now").textContent = metres(depthOf(run.points));
    noteZone(depthOf(run.points));
    $("answer").value = "";
    $("answer").disabled = false;
    $("btn-submit").disabled = false;
    $("btn-pass").disabled = false;
    $("btn-next").textContent = run.free ? "Next question" : (run.index === QUESTIONS.length - 1 ? "Surface" : "Descend");
    $("btn-stop").classList.toggle("hidden", !run.free);
    $("answer-form").classList.remove("hidden");
    $("reveal").classList.add("hidden");
    setFuse(1);
    $("answer").focus();
    requestAnimationFrame(updateLead);
    countdown(ANSWER_MS, function () {
      if (run.phase === "typing") { finishQuestion("timeout", $("answer").value.trim()); }
    });
  }

  var refuseTimer = 0;

  function refuse(text) {
    $("hint").textContent = "\u201c" + text + "\u201d is not in the answer list. Try another answer. The clock keeps running.";
    $("hint").classList.add("warn");
    window.clearTimeout(refuseTimer);
    refuseTimer = window.setTimeout(function () { $("hint").classList.remove("warn"); }, 900);
  }

  /* "pass" is a command, not an answer. It never scores as a wrong answer. */
  function submit() {
    if (run.phase !== "typing") { return; }
    var question = QUESTIONS[run.index];
    var raw = $("answer").value.trim();
    if (!raw) { return; }
    if (norm(raw) === "pass") { pass(); return; }

    var hit = tierFor(question, raw);
    if (!hit) {
      refuse(raw);
      $("answer").select();
      return;
    }
    finishQuestion("answer", raw, hit);
  }

  function finishQuestion(reason, raw, hit) {
    if (run.phase !== "typing") { return; }
    run.phase = "reveal";
    window.clearInterval(run.tick);
    window.clearTimeout(run.timeout);
    setFuse(0);
    $("hint").classList.remove("warn");

    var question = QUESTIONS[run.index];
    var answer = raw || "";
    var points = hit ? hit.tier.points : 0;
    var fromDepth = depthOf(run.points);

    /* the score is in the run before any of the show plays */
    run.points += points;
    run.results.push({
      question: question.q,
      answer: answer,
      tier: hit ? hit.id : null,
      points: points
    });
    var toDepth = depthOf(run.points);

    $("answer").disabled = true;
    $("btn-submit").disabled = true;
    $("btn-pass").disabled = true;
    $("answer-form").classList.add("hidden");
    $("hint").textContent = question.hint || "";

    var card = document.querySelector("#screen-dive .card");
    sweep(card);
    chime(hit ? "answer" : "pass", points);
    buzz(hit && points === 100 ? [12, 30, 12] : 12);
    if (window.Art) { window.Art.puff(); }

    function reveal() {
      /* The run may have been stopped inside the short beat. */
      if (run.phase !== "reveal") { return; }
      $("reveal").classList.remove("hidden");
      var stamp = $("reveal-tier");
      var line = $("reveal-line");
      stamp.className = "stamp punch";

      if (hit) {
        var tint = tierColor(hit.tier);
        stamp.classList.add(hit.tier.css);
        stamp.textContent = hit.tier.name + " · ";
        var pts = document.createElement("span");
        pts.id = "reveal-points";
        pts.textContent = "0";
        stamp.appendChild(pts);
        stamp.appendChild(document.createTextNode(" pts · +" + metres(toDepth - fromDepth)));
        line.textContent = "\u201c" + answer + "\u201d counts.";
        flash(card, tint);
        rollPoints(pts, points, points);
        burst(stamp, tint);
        sparks(stamp, $("depth-now"), tint);
        rollNumber($("depth-now"), fromDepth, toDepth, 700, points);
        if (window.Art) {
          window.Art.descendTo(toDepth, 900, function () {
            noteZone(toDepth);
            line.textContent = "\u201c" + answer + "\u201d counts. " + zoneFor(toDepth).note;
          });
          window.Art.hit(points === 100);
          if (points === 100) { window.Art.shake(3); }
        } else {
          noteZone(toDepth);
          line.textContent = "\u201c" + answer + "\u201d counts. " + zoneFor(toDepth).note;
        }
      } else {
        stamp.classList.add("tier-miss");
        stamp.textContent = reason === "timeout" ? "Out of time · 0 pts" : "No answer · 0 pts";
        line.textContent = reason === "timeout"
          ? "The clock ran out. You stay where you are."
          : "No answer given. You stay where you are.";
        flash(card, "#5b4e3d");
        $("depth-now").textContent = metres(toDepth);
        noteZone(toDepth);
      }

      nextReadyAt = Date.now() + 450;
      $("btn-next").focus();
    }

    /* a short beat, so the payoff lands; the field is already locked */
    window.setTimeout(reveal, 80);
  }

  /* ---------- pass ---------- */

  /* A pass keeps the clock stopped, adds no points and does not move the
     camera. The reveal names one real answer so the round still teaches. */
  function pass() {
    if (run.phase !== "typing") { return; }
    run.phase = "reveal";
    window.clearInterval(run.tick);
    window.clearTimeout(run.timeout);
    window.clearTimeout(refuseTimer);
    setFuse(0);
    $("hint").classList.remove("warn");

    var question = QUESTIONS[run.index];
    run.results.push({ question: question.q, answer: "Passed", tier: null, points: 0 });

    $("answer").disabled = true;
    $("btn-submit").disabled = true;
    $("btn-pass").disabled = true;
    $("answer-form").classList.add("hidden");
    $("hint").textContent = question.hint || "";

    var card = document.querySelector("#screen-dive .card");
    sweep(card);
    chime("pass");
    buzz(12);

    function reveal() {
      /* The run may have been stopped inside the short beat. */
      if (run.phase !== "reveal") { return; }
      $("reveal").classList.remove("hidden");
      var stamp = $("reveal-tier");
      stamp.className = "stamp tier-pass punch";
      stamp.textContent = "Passed · 0 pts";
      $("reveal-line").textContent = "Passed. No points. One answer that counts: \u201c" + exampleAnswer(question) + "\u201d.";
      flash(card, "#6b5a44");
      $("depth-now").textContent = metres(depthOf(run.points));
      noteZone(depthOf(run.points));
      nextReadyAt = Date.now() + 450;
      $("btn-next").focus();
    }

    window.setTimeout(reveal, 80);
  }

  function exampleAnswer(question) {
    var order = ["quirk", "gold", "silver", "quartz", "shale", "grit"];
    var keys = Object.keys(question.answers);
    for (var t = 0; t < order.length; t += 1) {
      for (var i = 0; i < keys.length; i += 1) {
        if (question.answers[keys[i]] === order[t]) { return keys[i]; }
      }
    }
    return keys.length ? keys[0] : "any answer";
  }

  function next(ev) {
    if (run.phase !== "reveal") { return; }
    /* a held or repeated Enter must not skip past the reveal; a tap always works */
    if (ev && ev.detail === 0 && Date.now() < nextReadyAt) { return; }
    if (run.free) {
      run.index += 1;
      if (run.index >= QUESTIONS.length) {
        QUESTIONS = QUESTIONS.concat(freeBag(QUESTIONS[QUESTIONS.length - 1]));
      }
      ask();
      return;
    }
    if (run.index === QUESTIONS.length - 1) {
      finish();
      return;
    }
    run.index += 1;
    ask();
  }

  /* ---------- end ---------- */

  function finish() {
    run.phase = "done";
    clearPartial();
    var depth = depthOf(run.points);
    noteZone(depth);
    var entry = { date: run.day || dayKey(), at: Date.now(), dive: run.dive || DIVE_NO, points: run.points, depth: depth, results: run.results };
    var best;
    if (run.free && run.points === 0) {
      /* A run with no points is not a best. Keep any old best and say so. */
      var prior = loadFree();
      best = { saved: true, kept: prior ? prior.best : null };
    } else {
      best = run.free ? saveFreeBest(entry) : saveBest(entry);
    }
    run.saved = best.saved;
    run.kept = best.kept;
    if (run.saved && !run.kept) { chime("best"); }
    renderEnd(depth);
    show("end");
    if (window.Art) {
      window.Art.setDepth(depth);
    }
    countUp(depth);
    var registered = registerWorker();
    if (registered && registered.then) {
      registered.then(checkForUpdate, checkForUpdate);
    } else {
      checkForUpdate();
    }
    if (updateReady) { showUpdateNote(); }
  }

  /* An unlimited dive ends only when the player stops it. */
  function stopRun() {
    if (!run.free || (run.phase !== "typing" && run.phase !== "reveal")) { return; }
    window.clearInterval(run.tick);
    window.clearTimeout(run.timeout);
    window.clearTimeout(refuseTimer);
    setFuse(0);
    finish();
  }

  function countUp(target) {
    var el = $("end-depth");
    window.clearInterval(countTimer);
    rollNumber(el, 0, target, 720, 0);
  }

  function renderEnd(depth) {
    window.clearInterval(countTimer);
    var zone = zoneFor(depth);
    $("end-eyebrow").textContent = run.free ? "Unlimited run" : (run.replay ? "Replay complete" : "Dive complete");
    $("end-depth").textContent = metres(depth);
    $("end-zone").textContent = "You stopped in " + zone.name + ". " + zone.note;

    var list = $("results");
    list.innerHTML = "";
    var results = Array.isArray(run.results) ? run.results : [];
    results.forEach(function (result) {
      if (!result) { return; }
      var rank = rankOf(result);
      var li = document.createElement("li");
      var chip = document.createElement("span");
      var answer = document.createElement("span");
      var tier = document.createElement("span");

      chip.className = "chip " + (rank ? rank.css : "tier-miss");
      answer.className = "r-answer";
      answer.textContent = result.answer || "no answer";
      var sub = document.createElement("small");
      sub.textContent = result.question || "";
      answer.appendChild(sub);

      tier.className = "r-tier" + (rank ? "" : " miss");
      tier.textContent = rank ? rank.name + " +" + result.points : "0 pts";

      li.appendChild(chip);
      li.appendChild(answer);
      li.appendChild(tier);
      list.appendChild(li);
    });

    var note;
    if (run.free) {
      note = "Unlimited run. Your daily dive is kept apart and stays safe.";
      if (run.points === 0) {
        note = "Unlimited run. No points, so no best was saved.";
      } else if (run.kept) {
        note = "Unlimited run. Your best unlimited dive is still " + metres(run.kept.depth) + ".";
      } else if (run.saved) {
        note = "Unlimited run. New best unlimited dive: saved.";
      }
      var daily = loadRun();
      if (daily) { note += " Today's daily dive: " + metres(daily.depth) + "."; }
    } else {
      note = "Today's dive is done. A replay is practice. Your result is saved.";
      if (run.kept) {
        note = "This replay was practice. Your saved result is still " + metres(run.kept.depth) + ".";
      } else if (run.replay) {
        note = "New best for today. It is saved.";
      } else if (run.reloaded) {
        note = "You already dived today. A replay is practice. Your best result is saved.";
      }
    }
    if (!run.saved) {
      note = "Your result is not saved. Storage is blocked or full.";
    }
    $("end-note").textContent = note;
    $("btn-replay").textContent = run.free ? "Dive again" : "Replay";
    $("btn-other").textContent = run.free ? "Daily dive" : "Unlimited mode";
  }

  function shareText() {
    var results = Array.isArray(run.results) ? run.results : [];
    var names = results.map(function (result) {
      var rank = rankOf(result);
      return rank ? rank.name : "Miss";
    }).join(" · ");
    var head = run.free ? "QUIRK unlimited" : "QUIRK #" + (run.dive || DIVE_NO);
    return head + " — " + metres(depthOf(run.points)) + "\n" + names + "\nhttps://quir.k.vu";
  }

  function copyShare(event) {
    var text = shareText();
    var button = $("btn-share");
    chime("copy");

    function done(ok) {
      var label = button.querySelector(".btn-label");
      if (label) { label.textContent = ok ? "Copied \u2713" : "Select and copy"; }
      else { button.textContent = ok ? "Copied \u2713" : "Select and copy"; }
      button.classList.toggle("copied", ok);
      if (ok) {
        var spark = document.createElement("i");
        spark.className = "fx-spark";
        var host = document.getElementById("screen-end");
        var br = button.getBoundingClientRect();
        var hr = host.getBoundingClientRect();
        spark.style.left = Math.round(br.left - hr.left + br.width * 0.5) + "px";
        spark.style.top = Math.round(br.top - hr.top + 10) + "px";
        spark.style.setProperty("--dx", "0px");
        spark.style.setProperty("--dy", "-52px");
        spark.style.background = "#f2b544";
        host.appendChild(spark);
        window.setTimeout(function () { if (spark.parentNode) { spark.parentNode.removeChild(spark); } }, 700);
      }
      window.setTimeout(function () {
        var back = button.querySelector(".btn-label");
        if (back) { back.textContent = "Copy result"; } else { button.textContent = "Copy result"; }
        button.classList.remove("copied");
      }, 1600);
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(false); });
      } catch (error) {
        done(false);
      }
      return;
    }

    var field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    var ok = false;
    try {
      field.select();
      ok = document.execCommand("copy");
    } catch (error) {
      ok = false;
    }
    if (field.parentNode) { document.body.removeChild(field); }
    done(ok);
  }

  /* ---------- storage ---------- */

  function validResult(result) {
    if (!result || typeof result !== "object") { return false; }
    if (typeof result.question !== "string" || typeof result.answer !== "string") { return false; }
    if (typeof result.points !== "number" || !isFinite(result.points)) { return false; }
    if (result.tier === null || result.tier === undefined) { return result.points === 0; }
    if (typeof result.tier !== "string" || !TIERS[result.tier]) { return false; }
    return result.points === TIERS[result.tier].points;
  }

  function validRun(value) {
    if (!value || typeof value !== "object") { return false; }
    if (typeof value.date !== "string" || typeof value.at !== "number" || !isFinite(value.at)) { return false; }
    if (typeof value.dive !== "number" || !isFinite(value.dive) || value.dive < 1) { return false; }
    if (typeof value.points !== "number" || !isFinite(value.points) || value.points < 0 || value.points > 700) { return false; }
    if (typeof value.depth !== "number" || !isFinite(value.depth) || value.depth !== value.points * METRES_PER_POINT) { return false; }
    if (!Array.isArray(value.results) || value.results.length !== 7) { return false; }
    var total = 0;
    for (var i = 0; i < value.results.length; i += 1) {
      if (!validResult(value.results[i])) { return false; }
      total += value.results[i].points;
    }
    return total === value.points;
  }

  /* An unlimited run can be any length and reach any depth. It has its own
     best slot; the daily slot is never written. */
  function validFreeRun(value) {
    if (!value || typeof value !== "object") { return false; }
    if (typeof value.date !== "string" || typeof value.at !== "number" || !isFinite(value.at)) { return false; }
    if (typeof value.points !== "number" || !isFinite(value.points) || value.points < 0) { return false; }
    if (typeof value.depth !== "number" || !isFinite(value.depth) || value.depth !== value.points * METRES_PER_POINT) { return false; }
    if (!Array.isArray(value.results)) { return false; }
    var total = 0;
    for (var i = 0; i < value.results.length; i += 1) {
      if (!validResult(value.results[i])) { return false; }
      total += value.results[i].points;
    }
    return total === value.points;
  }

  function saveRun(value) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(value));
      return true;
    } catch (error) {
      return false;
    }
  }

  /* The stored result, but only when it belongs to the run's own day. */
  function storedRun(date) {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) { return null; }
      var value = JSON.parse(raw);
      if (!validRun(value)) { return null; }
      return value.date === date ? value : null;
    } catch (error) {
      return null;
    }
  }

  /* A replay never replaces a better result from the same day. */
  function saveBest(value) {
    var prior = storedRun(value.date);
    if (prior && prior.points >= value.points) { return { saved: true, kept: prior }; }
    if (saveRun(value)) { return { saved: true, kept: null }; }
    return { saved: !!prior, kept: prior };
  }

  /* Unlimited runs keep their own best. The daily result is never touched. */
  function loadFree() {
    try {
      var raw = localStorage.getItem(FREE_KEY);
      if (!raw) { return null; }
      var value = JSON.parse(raw);
      if (!value || !validFreeRun(value.best)) { return null; }
      return value;
    } catch (error) {
      return null;
    }
  }

  function saveFreeBest(value) {
    var prior = loadFree();
    if (prior && prior.best.depth >= value.depth) { return { saved: true, kept: prior.best }; }
    try {
      localStorage.setItem(FREE_KEY, JSON.stringify({ best: value, at: Date.now() }));
      return { saved: true, kept: null };
    } catch (error) {
      return { saved: !!prior, kept: prior ? prior.best : null };
    }
  }

  function loadRun() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) { return null; }
      var value = JSON.parse(raw);
      if (!validRun(value)) {
        localStorage.removeItem(STORE_KEY);
        return null;
      }
      if (value.date === dayKey()) { return value; }
      if (value.at > Date.now() + 60000) { return value; }
      return null;
    } catch (error) {
      return null;
    }
  }

  /* A manual reload in a dive resumes at the question it interrupted.
     Only finished answers are kept; the current question starts again. */
  function savePartial() {
    /* Unlimited draws a new random order on every load, so there is nothing
       stable to resume. The daily partial still works as before. */
    if (run.free) { return; }
    if (run.replay) { clearPartial(); return; }
    try {
      sessionStorage.setItem(PARTIAL_KEY, JSON.stringify({
        date: run.day || dayKey(), dive: run.dive || DIVE_NO,
        index: run.index, points: run.points, results: run.results,
        free: !!run.free
      }));
    } catch (error) { /* play without resume */ }
  }

  function clearPartial() {
    try { sessionStorage.removeItem(PARTIAL_KEY); } catch (error) { /* ignore */ }
  }

  function loadPartial() {
    try {
      var raw = sessionStorage.getItem(PARTIAL_KEY);
      if (!raw) { return null; }
      var value = JSON.parse(raw);
      if (!value || typeof value !== "object") { return null; }
      if (typeof value.date !== "string" || value.date !== dayKey()) { return null; }
      if (typeof value.dive !== "number" || !isFinite(value.dive) || value.dive < 1) { return null; }
      if (typeof value.index !== "number" || value.index < 0 || value.index >= QUESTIONS.length) { return null; }
      if (!Array.isArray(value.results) || value.results.length !== value.index) { return null; }
      if (typeof value.points !== "number" || !isFinite(value.points) || value.points < 0 || value.points > 700) { return null; }
      var total = 0;
      for (var i = 0; i < value.results.length; i += 1) {
        if (!validResult(value.results[i])) { return null; }
        if (value.results[i].question !== QUESTIONS[i].q) { return null; }
        total += value.results[i].points;
      }
      if (total !== value.points) { return null; }
      return value;
    } catch (error) {
      return null;
    }
  }

  /* ---------- update ---------- */

  function reloadForUpdate() {
    if (updateReloading) { return; }
    updateReloading = true;
    window.location.reload();
  }

  function showUpdateNote() {
    var note = $("update-note");
    if (!note) { return; }
    note.textContent = "A new version is ready. It will load the next time you open QUIRK.";
    note.hidden = false;
  }

  function markUpdateReady() {
    updateReady = true;
    if (run.phase === "typing" || run.phase === "reveal") {
      showUpdateNote();
    }
  }

  function applyUpdate() {
    if (caveMode) { return; }
    if (!updateReady || updateReloading) { return; }
    if (run.phase === "idle" || (run.phase === "done" && run.saved)) {
      reloadForUpdate();
    } else {
      showUpdateNote();
    }
  }

  function watchWorker(worker) {
    if (!worker) { return; }
    function checkState() {
      if (worker.state === "installed" && navigator.serviceWorker.controller) {
        markUpdateReady();
      }
    }
    worker.addEventListener("statechange", checkState);
    checkState();
  }

  function watchRegistration(reg) {
    if (!reg || watchRegistration.reg === reg) { return; }
    watchRegistration.reg = reg;
    reg.addEventListener("updatefound", function () { watchWorker(reg.installing); });
    watchWorker(reg.installing);
    if (reg.waiting) { markUpdateReady(); }
  }

  function checkForUpdate() {
    if (!("serviceWorker" in navigator) || !navigator.serviceWorker.getRegistration) { return; }
    if (run.phase !== "idle" && run.phase !== "done") { return; }
    if (updateChecking) { return; }
    updateChecking = true;
    function done() { updateChecking = false; }
    try {
      navigator.serviceWorker.getRegistration().then(function (reg) {
        if (!reg) { return; }
        watchRegistration(reg);
        return reg.update();
      }).catch(function () {}).then(done, done);
    } catch (error) {
      done();
    }
  }


  function showBankNote(text) {
    var note = $("bank-note");
    if (!note) { return; }
    note.textContent = text;
    note.hidden = false;
  }

  function hideBankNote() {
    var note = $("bank-note");
    if (note) { note.hidden = true; }
  }

  function bankFail() {
    bankLoading = false;
    bankFailed = true;
    showBankNote("The cave did not load. Tap Start to try again.");
  }

  function setBank(data) {
    if (!data || !data.pools || !data.rotation || !data.rotation.length) { bankFail(); return; }
    DATA = data;
    ROTATION = data.rotation;
    bankReady = true;
    bankLoading = false;
    bankFailed = false;
    onBankReady();
  }

  function resumePartial(partial) {
    pendingStart = false;
    run.index = partial.index;
    run.points = partial.points;
    run.results = partial.results;
    run.day = partial.date;
    run.dive = partial.dive;
    run.phase = "idle";
    run.saved = false;
    run.free = !!partial.free;
    run.replay = false;
    $("dive-label").textContent = "Dive #" + (partial.dive || DIVE_NO);
    show("dive");
    hideBankNote();
    if (window.Art) { window.Art.setDepth(depthOf(run.points)); }
    ask();
  }

  /* The normal home routing once the bank is here: saved daily, partial
     dive, queued start, or the start screen. Used at bank load and when a
     late bank finishes during the hidden cave view. */
  function resumeAfterBank() {
    setDay();
    $("dive-label").textContent = "Dive #" + DIVE_NO;

    var partial = loadPartial();
    if (partial && partial.free) {
      setMode("free");
      resumePartial(partial);
      return;
    }

    if (MODE !== "free" && loadRun()) {
      enterHome();
      return;
    }

    if (partial) {
      resumePartial(partial);
      return;
    }

    hideBankNote();
    if (pendingStart) { pendingStart = false; start(); return; }
    show("start");
    setMode(MODE);
    if (window.Art) { window.Art.reset(); }
    checkForUpdate();
  }

  function onBankReady() {
    if (caveMode) {
      bankWhileCave = true;
      hideBankNote();
      return;
    }
    resumeAfterBank();
  }

  function loadBank() {
    if (bankReady) { return; }
    if (window.QUIRK && window.QUIRK.pools && window.QUIRK.rotation) {
      setBank(window.QUIRK);
      return;
    }
    if (window.__QUIRK_EARLY_BANK_FAILED) { bankFail(); return; }
    if (window.__QUIRK_BANK_STARTED) {
      bankLoading = true;
      if (bankPolls++ > 240) { bankFail(); return; }
      window.setTimeout(loadBank, 50);
      return;
    }
    if (bankLoading) { return; }
    bankLoading = true;
    window.__QUIRK_BANK_STARTED = true;
    var script = document.createElement("script");
    script.src = BANK_URL;
    script.async = true;
    script.onload = function () {
      if (window.QUIRK && window.QUIRK.pools && window.QUIRK.rotation) { setBank(window.QUIRK); }
      else { bankFail(); }
    };
    script.onerror = bankFail;
    document.head.appendChild(script);
  }

  /* ---------- boot ---------- */

  function warn(text) {
    var note = $("warn-note");
    if (!note || !note.hidden) { return; }
    note.textContent = text;
    note.hidden = false;
  }

  function boot() {
    var note = $("warn-note");
    var button = $("btn-start");
    if (note && note.dataset.fail === "1") {
      note.hidden = true;
      note.textContent = "";
      note.dataset.fail = "";
    }

    button.hidden = false;
    button.textContent = "Begin descent";
    button.disabled = false;
    if (pendingStart) { showBankNote("Loading the cave…"); } else { hideBankNote(); }
    show("start");

    var early = loadRun();
    var earlyDepth = early ? early.depth : 0;
    var cave = $("cave");
    palettes = readPalettes();
    if (!window.Art) {
      cave.hidden = true;
      warn("The cave art did not start. You can still play.");
    } else {
      try {
        window.Art.init(cave);
        requestAnimationFrame(updateLead);
        window.addEventListener("resize", function () { requestAnimationFrame(updateLead); });
        window.Art.setPalettes(palettes);
        window.Art.onPalette(applyPalette);
        window.Art.onZone(applyZone);
        if (earlyDepth > 0) { window.Art.setDepth(earlyDepth); }
        window.Art.syncPalette();
      } catch (error) {
        window.__ART_ERROR = String((error && error.stack) || error);
        window.Art = null;
        cave.hidden = true;
        warn("The cave art did not start. You can still play.");
      }
    }
    applyZone(zoneFor(earlyDepth));
    buildFuse();
    if ("serviceWorker" in navigator) {
      try {
        navigator.serviceWorker.addEventListener("controllerchange", applyUpdate);
      } catch (error) { /* keep the game */ }
    }

    $("btn-start").addEventListener("click", function (event) { chime("next"); start(); });
    $("btn-next").addEventListener("click", function (event) { chime("next"); next(event); });
    $("btn-replay").addEventListener("click", function (event) { chime("next"); replay(); });
    $("btn-share").addEventListener("click", copyShare);
    $("btn-pass").addEventListener("click", function (event) { chime("pass"); pass(); });
    $("btn-other").addEventListener("click", switchMode);
    $("btn-stop").addEventListener("click", function (event) { chime("next"); stopRun(); });

    /* The secret start-screen sequence and its hidden cave view. */
    window.addEventListener("keydown", onSecretKey);
    window.addEventListener("touchstart", onSecretTouchStart, { passive: true });
    document.body.addEventListener("touchmove", onSecretTouchMove, { passive: false });
    window.addEventListener("touchend", onSecretTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onSecretTouchEnd, { passive: true });

    var shareBtn = $("btn-share");
    if (shareBtn) {
      var shareLabel = document.createElement("span");
      shareLabel.className = "btn-label";
      shareLabel.textContent = shareBtn.textContent;
      shareBtn.textContent = "";
      shareBtn.appendChild(shareLabel);
    }

    var soundBtn = $("btn-sound");
    if (soundBtn) {
      soundBtn.addEventListener("click", function () { setSound(!soundOn); });
    }
    setSound(soundOn);

    /* the first tap opens the audio, and every button springs back */
    document.addEventListener("pointerdown", function (event) {
      unlockAudio();
      var button = event.target && event.target.closest ? event.target.closest(".btn") : null;
      if (button) { ripple(button, event); }
    }, { passive: true });
    document.addEventListener("pointerup", function (event) {
      var button = event.target && event.target.closest ? event.target.closest(".btn") : null;
      if (!button) { return; }
      button.classList.remove("fx-spring");
      void button.offsetWidth;
      button.classList.add("fx-spring");
    }, { passive: true });

    var dailyBtn = $("mode-daily");
    var freeBtn = $("mode-free");
    if (dailyBtn) { dailyBtn.addEventListener("click", function () { setMode("daily"); }); }
    if (freeBtn) { freeBtn.addEventListener("click", function () { setMode("free"); }); }
    setMode(MODE);

    /* Three Enter presses on an empty field pass. A typed answer resets the
       count, so a triple Enter can never submit one by accident. */
    var enterTaps = 0;
    var enterLast = 0;
    var answerEl = $("answer");
    answerEl.addEventListener("keydown", function (event) {
      if (event.key !== "Enter" || event.isComposing || event.repeat) { return; }
      if (run.phase !== "typing") { enterTaps = 0; return; }
      if (answerEl.value.trim() !== "") { enterTaps = 0; return; }
      var now = performance.now();
      if (now - enterLast > 900) { enterTaps = 0; }
      enterLast = now;
      enterTaps += 1;
      if (enterTaps >= 3) {
        enterTaps = 0;
        event.preventDefault();
        pass();
      }
    });

    $("answer-form").addEventListener("submit", function (event) {
      event.preventDefault();
      submit();
    });

    /* iOS 15 has no CSS to stop pull-to-refresh. Block the downward drag only
       when the page is already at the top. */
    if ("ontouchstart" in window) {
      var touchY = 0;
      var diveCard = $("screen-dive");
      diveCard.addEventListener("touchstart", function (event) {
        if (event.touches.length === 1) { touchY = event.touches[0].clientY; }
      }, { passive: true });
      diveCard.addEventListener("touchmove", function (event) {
        if (event.touches.length > 1) { return; }
        if (window.scrollY <= 0 && event.touches[0].clientY > touchY) {
          event.preventDefault();
        }
      }, { passive: false });
    }

    function releaseDay() {
      if (caveMode) { return; }
      if (!bankReady) { return; }
      if (run.free) { return; }
      if (dayKey() === loadedDay) { return; }
      if (run.phase === "done") { window.location.reload(); return; }
      if (run.phase !== "idle") { return; }
      setDay();
      $("dive-label").textContent = "Dive #" + DIVE_NO;
    }
    window.setInterval(releaseDay, 60000);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "visible") { return; }
      releaseDay();
      checkForUpdate();
      applyUpdate();
    });
    window.addEventListener("pageshow", function (event) {
      if (!event.persisted) { return; }
      checkForUpdate();
      applyUpdate();
    });

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        try {
          if (!document.fonts.check('16px "Press Start 2P"')) {
            warn("A font did not load. The text uses a fallback.");
          }
        } catch (error) { /* keep the game */ }
      }, function () {});
    }

    window.QUIRK_READY = true;
    requestAnimationFrame(function () {
      setTimeout(loadBank, 0);
    });
  }

  /* Repeat visits load from the cache. Register after a dive, never during one.
     An existing worker is checked at boot and when the tab comes back. */
  function registerWorker() {
    if (registerWorker.done || !("serviceWorker" in navigator)) { return; }
    registerWorker.done = true;
    try {
      var promise = navigator.serviceWorker.register("./sw.js");
      promise.then(watchRegistration, function () {});
      return promise;
    } catch (error) {
      registerWorker.done = false;
      return null;
    }
  }

  boot();
})();