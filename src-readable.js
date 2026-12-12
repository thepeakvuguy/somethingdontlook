try {
window.Art = (function () {
  "use strict";

  var MAX_DEPTH = 7000; /* 7 questions x 100 points x 10 m */
  var W = 320;
  var H = 200;

  var view = null;
  var viewCtx = null;

  var s = {
    depth: 0,
    shown: 0,
    mood: "idle",
    moodEnd: 0,
    flash: 0,
    shake: 0,
    blend: 0,
    zone: -1,
    prev: -1,
    nextBlink: 2200,
    blinkEnd: 0,
    t: 0
  };

  var cam = { from: 0, to: 0, start: 0, dur: 0, on: false, onLand: null };

  var reduce = false;
  try {
    reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch (error) {
    reduce = false;
  }

  var quality = 0;
  var qCount = 0;
  var qLate = 0;
  var qTotal = 0;
  var qWarm = 30;

  function sampleFrame(dt) {
    if (reduce || quality >= 2) { return; }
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

  /* ---------------- colour ---------------- */

  function shade(hex, amount) {
    var n = parseInt(hex.slice(1), 16);
    var r = n >> 16 & 255;
    var g = n >> 8 & 255;
    var b = n & 255;
    function mix(v) {
      var out = amount < 0 ? v * (1 + amount / 100) : v + (255 - v) * (amount / 100);
      return Math.max(0, Math.min(255, Math.round(out)));
    }
    return "rgb(" + mix(r) + "," + mix(g) + "," + mix(b) + ")";
  }

  /* One table for the whole game: thresholds, names, notes and colours.
     7 questions x 100 points x 10 m = 7000 m, so the zones spread over 7 km. */
  var ZONES = [
    { at: 0, short: "entrance", name: "the entrance", note: "Daylight is still behind you.", bg: "#1c1610", far: "#332a1c", mid: "#2a2115", near: "#0f0b06", glow: "#ffd489" },
    { at: 300, short: "moss", name: "the moss passage", note: "Damp stone and green light.", bg: "#14190f", far: "#2a3820", mid: "#22301a", near: "#0a0f07", glow: "#b8e07a" },
    { at: 1000, short: "dark", name: "the dark zone", note: "No daylight reaches here.", bg: "#0e0d15", far: "#1d1e33", mid: "#161728", near: "#07070d", glow: "#8fb8e8" },
    { at: 2500, short: "crystal", name: "the crystal gallery", note: "The walls glitter as you pass.", bg: "#120e24", far: "#241b44", mid: "#1a1434", near: "#080514", glow: "#c39bff" },
    { at: 4500, short: "rift", name: "the rift", note: "The rock opens up under you.", bg: "#160c08", far: "#2a1610", mid: "#1e0f0a", near: "#080302", glow: "#ff8a5c" }
  ];

  function indexFor(depth) {
    var index = 0;
    for (var i = 0; i < ZONES.length; i++) {
      if (depth >= ZONES[i].at) { index = i; }
    }
    return index;
  }

  function zoneFor(depth) { return ZONES[indexFor(depth)]; }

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

  var NEWT_PAL = { o: "#17130d", b: "#93b877", d: "#6b8a51", e: "#12100c", w: "#f6efd9", p: "#c98f86", m: "#3a2f22" };

  var NEWT = {
    idle: anim([
      [".p.......p.", "..ooooooo..", ".obbbbbbbo.", ".obebbbebo.", ".obbbbbbbo.", "..o.bbb.o..", "...o...o...", "..........."],
      ["p.........p", "..ooooooo..", ".obbbbbbbo.", ".obebbbebo.", ".obbbbbbbo.", "..o.bbb.o..", "..o.....o..", "..........."],
      ["...........", "..ooooooo..", ".obbbbbbbo.", ".obebbbebo.", ".obbbbbbbo.", "..o.bbb.o..", "...o...o...", "...m...m..."],
      [".p.......p.", "..ooooooo..", ".obbbbbbbo.", ".obebbbebo.", ".obbbbbbbo.", "..o.bbb.om.", "...o...o.m.", "..........."]
    ], NEWT_PAL, 4),

    blink: anim([
      [".p.......p.", "..ooooooo..", ".obbbbbbbo.", ".obdbbbdbo.", ".obbbbbbbo.", "..o.bbb.o..", "...o...o...", "..........."],
      ["p.........p", "..ooooooo..", ".obbbbbbbo.", ".obbbbbbbo.", ".obbbbbbbo.", "..o.bbb.o..", "..o.....o..", "..........."]
    ], NEWT_PAL, 8),

    fall: anim([
      [".p.......p.", "..ooooooo..", ".obbbbbbbo.", ".obwbbbwbo.", ".obbbbbbbo.", ".o.ooooo.o.", "...o...o...", "..........."],
      ["...........", "..ooooooo..", ".obbbbbbbo.", ".obwbbbwbo.", ".obbbbbbbo.", ".o.o.b.o.o.", "...o...o...", "...m...m..."],
      [".p.......p.", "..ooooooo..", ".obbbbbbbo.", ".obwbbbwbo.", ".obbbbbbbo.", ".o.ooooo.o.", "...o...o...", "..........."]
    ], NEWT_PAL, 10),

    sad: anim([
      [".p.......p.", "..ooooooo..", ".obbbbbbbo.", ".obdbbbdbo.", ".obbbbbdbo.", "..o.bbb.o..", "...o...o...", "..........."],
      [".p.......p.", "..ooooooo..", ".obbbbbbbo.", ".obdbbbdbo.", ".obbbbbdbo.", "..o.bbb.o..", "..o.....o..", "..........."]
    ], NEWT_PAL, 3),

    cheer: anim([
      [".p.......p.", "..ooooooo..", ".obbbbbbbo.", ".obebbbebo.", ".o.ooooo.o.", "...o...o...", "...m...m...", "..........."],
      ["p.........p", "..ooooooo..", ".obbbbbbbo.", ".obebbbebo.", ".o.ooooo.o.", "..o.....o..", "...m...m...", "..........."],
      [".p.......p.", "..ooooooo..", ".obbbbbbbo.", ".obebbbebo.", ".o.ooooo.o.", "..o.....o..", "...m...m...", "..........."],
      ["p.........p", "..ooooooo..", ".obbbbbbbo.", ".obebbbebo.", ".o.ooooo.o.", "...o...o...", "..m.....m..", "..........."]
    ], NEWT_PAL, 8)
  };

  var LAMP_PAL = { o: "#17130d", m: "#7a6446", g: "#f2b544", y: "#ffe9a8", k: "#2a2118" };

  var LAMP = anim([
    ["....o....", "....o....", "...omo...", "..o...o..", ".o.ggg.o.", ".o.gyg.o.", ".o.gyg.o.", ".o.ggg.o.", "..o...o..", "..ommmo..", "...oko...", "....o...."],
    ["....o....", "....o....", "...omo...", "..o...o..", ".o.ggg.o.", ".o.ggy.o.", ".o.gyg.o.", ".o.ggg.o.", "..o...o..", "..ommmo..", "...oko...", "....o...."],
    ["....o....", "....o....", "...omo...", "..o...o..", ".o.ggg.o.", ".o.gyg.o.", ".o.gyy.o.", ".o.ggg.o.", "..o...o..", "..ommmo..", "...oko...", "....o...."],
    ["....o....", "....o....", "...omo...", "..o...o..", ".o.ggg.o.", ".o.gyg.o.", ".o.ggg.o.", ".o.gyg.o.", "..o...o..", "..ommmo..", "...oko...", "....o...."]
  ], LAMP_PAL, 9);

  var GLOW_PAL = { y: "#cfe8a0", w: "#f2ffd0", d: "#6d8a4f" };
  var GLOW = anim([
    ["...", ".y.", "..."],
    [".y.", "ywy", ".y."],
    ["...", ".d.", "..."]
  ], GLOW_PAL, 3);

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

  var CRYST_PAL = { o: "#17130d", c: "#8f6dd8", l: "#cbb6f5", w: "#f0e6ff" };
  var CRYSTAL = anim([
    ["....o....", "...oco...", "..ocwco..", ".occlcco.", "oclllccco", ".occlcco.", "..occco..", "...ooo...", "........."],
    ["....o....", "...oco...", "..ocwco..", ".occwcco.", "occllwcco", ".occlcco.", "..occco..", "...ooo...", "........."],
    ["....o....", "...oco...", "..occo...", ".occwcco.", "occllccco", ".occwcco.", "..occco..", "...ooo...", "........."],
    ["....o....", "...oco...", "..ocwco..", ".occlcco.", "occlwccco", ".occlcco.", "..occco..", "...ooo...", "........."]
  ], CRYST_PAL, 5);

  /* ---------------- layers ---------------- */

  function seeded(seed) {
    var x = seed >>> 0;
    return function () {
      x = (x * 1664525 + 1013904223) >>> 0;
      return x / 4294967296;
    };
  }

  function canvas(w, h) {
    var c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }

  /* distant rock face behind the shaft */
  function rockLayer(zone) {
    var c = canvas(W, H * 2);
    var g = c.getContext("2d");
    var rand = seeded(90);
    var x;
    var i;
    var y;

    g.fillStyle = shade(zone.bg, -8);
    g.fillRect(0, 0, W, c.height);

    for (y = 0; y < c.height; y += 3) {
      g.fillStyle = shade(zone.bg, (y % 9 === 0) ? -6 : -28);
      g.fillRect(0, y, W, 1);
    }

    for (i = 0; i < 16; i++) {
      var bx = Math.floor(rand() * W);
      var by = Math.floor(rand() * c.height);
      var bw = Math.round(W * 0.05) + Math.floor(rand() * Math.round(W * 0.14));
      var bh = 10 + Math.floor(rand() * 26);
      for (x = 0; x < bw; x++) {
        var hh = Math.max(2, Math.round(bh * (0.5 + rand() * 0.5)));
        g.fillStyle = shade(zone.far, -18);
        g.fillRect(bx + x, by, 1, hh);
        g.fillStyle = shade(zone.far, 2);
        g.fillRect(bx + x, by, 1, 1);
      }
    }

    for (i = 0; i < 200; i++) {
      x = Math.floor(rand() * W);
      y = Math.floor(rand() * c.height);
      g.fillStyle = shade(zone.far, rand() > 0.5 ? -34 : -16);
      g.fillRect(x, y, 1 + Math.floor(rand() * 2), 1);
    }

    return c;
  }

  /* shaft walls */
  function wallLayer(zone) {
    var c = canvas(W, H * 2);
    var g = c.getContext("2d");
    var rand = seeded(77);
    var y;
    var x;
    var i;

    for (y = 0; y < c.height; y += 1) {
      var lw = Math.round(W * 0.055 + Math.sin(y / 26) * W * 0.012 + rand() * W * 0.01);
      var rw = Math.round(W * 0.055 + Math.cos(y / 31) * W * 0.012 + rand() * W * 0.01);

      g.fillStyle = zone.near;
      g.fillRect(0, y, lw, 1);
      g.fillRect(W - rw, y, rw, 1);
      g.fillStyle = shade(zone.near, 26);
      g.fillRect(lw - 1, y, 1, 1);
      g.fillRect(W - rw, y, 1, 1);
      if (y % 11 === 0) {
        g.fillStyle = shade(zone.near, 12);
        g.fillRect(0, y, lw, 1);
        g.fillRect(W - rw, y, rw, 1);
      }
    }

    for (i = 0; i < 16; i++) {
      var oy = Math.floor(rand() * c.height);
      var right = rand() > 0.5;
      var len = 5 + Math.floor(rand() * Math.round(W * 0.06));
      var thick = 2 + Math.floor(rand() * 4);
      for (x = 0; x < len; x++) {
        var hh = Math.max(1, Math.round(thick * (1 - x / len)));
        var px = right ? W - 1 - x : x;
        g.fillStyle = x < 2 ? shade(zone.near, 20) : zone.near;
        g.fillRect(px, oy, 1, hh);
        g.fillStyle = shade(zone.near, 30);
        g.fillRect(px, oy, 1, 1);
      }
    }

    return c;
  }

  /* fixed ceiling with stalactites */
  function ceilingLayer(zone) {
    var h = Math.round(H * 0.2);
    var c = canvas(W, h);
    var g = c.getContext("2d");
    var rand = seeded(11);
    var x;

    for (x = 0; x < W; x++) {
      var base = Math.round(h * 0.5 + Math.sin(x / 19) * h * 0.12 + rand() * h * 0.1);
      g.fillStyle = zone.mid;
      g.fillRect(x, 0, 1, base);
      g.fillStyle = shade(zone.mid, 18);
      g.fillRect(x, base, 1, 1);
    }

    x = 3;
    while (x < W) {
      var tall = 3 + Math.floor(rand() * 10);
      var width = 1 + Math.floor(rand() * 3);
      for (var j = 0; j < tall; j++) {
        var ww = Math.max(1, Math.round(width * (1 - j / tall)));
        g.fillStyle = zone.mid;
        g.fillRect(x - (ww >> 1), Math.round(h * 0.4) + j, ww, 1);
      }
      x += 6 + Math.floor(rand() * 14);
    }

    return c;
  }

  var cache = [];

  function buildLayers() {
    cache = ZONES.map(function (zone) {
      return {
        rock: rockLayer(zone),
        wall: wallLayer(zone),
        ceiling: ceilingLayer(zone)
      };
    });
  }

  /* ---------------- scene bits ---------------- */

  var rand = seeded(7);
  var motes = [];
  var worms = [];
  var crystals = [];
  var drips = [];
  var dripTimer = 0;
  var vines = [];
  var webs = [];
  var wallCrystals = [];
  var lava = [];
  var glows = [];
  var vignette = null;

  function seedScene() {
    motes = [];
    worms = [];
    crystals = [];
    drips = [];
    var i;
    for (i = 0; i < 22; i++) {
      motes.push({ x: Math.floor(rand() * W), y: Math.floor(rand() * H), sp: 0.2 + rand() * 0.7, ph: Math.floor(rand() * 4) });
    }
    for (i = 0; i < 10; i++) {
      worms.push({ x: Math.round(W * 0.1) + Math.floor(rand() * Math.round(W * 0.8)), y: Math.floor(rand() * H), ph: Math.floor(rand() * 3) });
    }
    for (i = 0; i < 6; i++) {
      crystals.push({ x: Math.round(W * 0.08) + Math.floor(rand() * Math.round(W * 0.8)), y: Math.floor(rand() * H), ph: Math.floor(rand() * 4) });
    }

    /* Zone props are seeded once. The draw calls only move them. */
    var r = seeded(33);
    vines = [];
    for (i = 0; i < 10; i++) {
      vines.push({ x: Math.round(W * 0.1 + r() * W * 0.8), len: 14 + Math.floor(r() * 46), y0: r() * H });
    }

    r = seeded(51);
    webs = [];
    for (i = 0; i < 5; i++) {
      var side = i % 2 === 0 ? Math.round(W * 0.1) : Math.round(W * 0.82);
      webs.push({ x: side + Math.floor(r() * Math.round(W * 0.06)), y0: r() * H });
    }

    r = seeded(63);
    wallCrystals = [];
    for (i = 0; i < 6; i++) {
      wallCrystals.push({ x: i % 2 === 0 ? Math.round(W * 0.06) : Math.round(W * 0.86), y0: r() * H });
    }

    r = seeded(71);
    lava = [];
    for (i = 0; i < 5; i++) {
      lava.push({ x: Math.round(W * (0.08 + r() * 0.84)), y0: r() * H, len: 10 + Math.floor(r() * 22) });
    }
  }

  /* Radial lights and the vignette are built once per size, not per frame. */
  function buildGlows() {
    var radius = Math.round(W * 0.24);
    glows = ZONES.map(function (zone) {
      var c = canvas(radius * 2, radius * 2);
      var g = c.getContext("2d");
      var grad = g.createRadialGradient(radius, radius, 2, radius, radius, radius);
      grad.addColorStop(0, zone.glow);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, radius * 2, radius * 2);
      return c;
    });
  }

  function buildVignette() {
    vignette = viewCtx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, Math.max(W, H) * 0.7);
    vignette.addColorStop(0, "rgba(0,0,0,0)");
    vignette.addColorStop(1, "rgba(0,0,0,0.6)");
  }

  function drawTiled(layer, offset) {
    var h = layer.height;
    var y = -((offset % h) + h) % h;
    viewCtx.drawImage(layer, 0, Math.round(y));
    viewCtx.drawImage(layer, 0, Math.round(y + h));
  }

  function drawRope(x, length, now) {
    var sway = Math.floor(now / 420) % 2 === 0 ? 0 : 1;
    for (var y = 0; y < length; y++) {
      var dx = Math.round(Math.sin(y / 24 + sway * 0.6) * 1.4);
      if (y % 4 === 0) { viewCtx.fillStyle = "#4a3d2a"; }
      else if (y % 4 === 1) { viewCtx.fillStyle = "#7a6a4a"; }
      viewCtx.fillRect(x + dx, y, 1, 1);
    }
  }

  function drawLamp(now, index, depth) {
    var ceiling = Math.round(H * 0.2);
    var ropeLength = ceiling + Math.min(Math.round(H * 0.22), Math.round(depth / 100) * 2);
    var lx = Math.round(W * 0.12) + Math.round(Math.sin(now / 900));
    drawRope(lx + 8, ropeLength, now);

    var gx = lx + 8;
    var gy = ropeLength + 10;
    var radius = Math.round(W * 0.24);
    var glow = glows[index];
    if (glow) {
      viewCtx.globalAlpha = 0.22;
      viewCtx.drawImage(glow, gx - radius, gy - radius);
      viewCtx.globalAlpha = 1;
    }

    var lamp = frameOf(LAMP, now);
    viewCtx.drawImage(lamp, lx, ropeLength, lamp.width * 2, lamp.height * 2);
  }

  function drawLadder(offset) {
    var gap = Math.max(12, Math.round(W * 0.055));
    var x = W - Math.round(W * 0.17);
    var step = 9;
    var start = -((offset % step) + step) % step;
    viewCtx.fillStyle = "#3a2c1c";
    viewCtx.fillRect(x, 0, 2, H);
    viewCtx.fillRect(x + gap, 0, 2, H);
    for (var y = start; y < H; y += step) {
      viewCtx.fillStyle = Math.floor((y + offset) / step) % 2 === 0 ? "#4a3a26" : "#33261a";
      viewCtx.fillRect(x, Math.round(y), gap + 2, 2);
    }
  }

  /* ---------------- zone props ---------------- */

  function drawBeams(scroll) {
    var spacing = Math.max(70, Math.round(H * 0.42));
    var offset = -((scroll * 0.8) % spacing + spacing) % spacing;
    var left = Math.round(W * 0.19);
    var right = Math.round(W * 0.81);
    for (var y = offset; y < H + spacing; y += spacing) {
      var yy = Math.round(y);
      viewCtx.fillStyle = "#33230f";
      viewCtx.fillRect(left, yy, 4, Math.round(H * 0.22));
      viewCtx.fillRect(right - 4, yy, 4, Math.round(H * 0.22));
      viewCtx.fillStyle = "#5a3d22";
      viewCtx.fillRect(left - 3, yy, 10, 3);
      viewCtx.fillRect(right - 7, yy, 10, 3);
      viewCtx.fillStyle = "#7a542e";
      viewCtx.fillRect(left - 3, yy, 10, 1);
      viewCtx.fillRect(right - 7, yy, 10, 1);
    }
  }

  function drawVines(now, scroll) {
    for (var i = 0; i < vines.length; i++) {
      var v = vines[i];
      var y0 = Math.round(((v.y0 - scroll * 0.7) % H + H) % H);
      for (var y = 0; y < v.len; y++) {
        var wob = Math.round(Math.sin((y + now / 620) / 6) * 2);
        if (y % 7 === 0) { viewCtx.fillStyle = "#8fc463"; }
        else if (y % 7 === 1) { viewCtx.fillStyle = "#3f6b2c"; }
        viewCtx.fillRect(v.x + wob, (y0 + y) % H, 1, 1);
      }
    }
    viewCtx.fillStyle = "rgba(120,180,140,0.12)";
    viewCtx.fillRect(0, H - 14, W, 14);
    viewCtx.fillStyle = "rgba(190,240,210,0.18)";
    viewCtx.fillRect(0, H - 15, W, 1);
  }

  function drawWebs(scroll) {
    for (var i = 0; i < webs.length; i++) {
      var web = webs[i];
      var y = Math.round(((web.y0 - scroll * 0.6) % H + H) % H);
      viewCtx.fillStyle = "rgba(160,185,220,0.3)";
      for (var k = 0; k < 8; k++) {
        viewCtx.fillRect(web.x + k * 2, y + k, 1, 1);
        viewCtx.fillRect(web.x + k * 2, y - k, 1, 1);
        viewCtx.fillRect(web.x + k, y + k * 2, 1, 1);
      }
    }
  }

  function drawCrystalWall(now, scroll) {
    for (var i = 0; i < wallCrystals.length; i++) {
      var c = wallCrystals[i];
      var y = Math.round(((c.y0 - scroll * 0.5) % H + H) % H);
      var img = CRYSTAL.frames[(Math.floor(now / 200) + i) % 4];
      viewCtx.drawImage(img, c.x, y, img.width * 3, img.height * 3);
    }
  }

  function drawLava(now, scroll) {
    for (var i = 0; i < lava.length; i++) {
      var l = lava[i];
      var y = Math.round(((l.y0 - scroll * 0.5) % H + H) % H);
      for (var k = 0; k < l.len; k++) {
        var wob = Math.round(Math.sin((k + now / 900) / 5) * 2);
        viewCtx.fillStyle = k % 3 === 0 ? "#ff9a3c" : "#c4441c";
        viewCtx.fillRect(l.x + wob, (y + k) % H, 1, 1);
        viewCtx.fillStyle = "rgba(255,154,60,0.12)";
        viewCtx.fillRect(l.x + wob - 1, (y + k) % H, 3, 1);
      }
    }
  }

  function drawZoneProps(now, index, scroll) {
    if (index === 0) { drawBeams(scroll); }
    else if (index === 1) { drawVines(now, scroll); }
    else if (index === 2) { drawWebs(scroll); }
    else if (index === 3) { drawCrystalWall(now, scroll); }
    else { drawLava(now, scroll); }
  }

  function drawNewt(now) {
    var a = NEWT.idle;
    if (s.mood === "cheer") { a = NEWT.cheer; }
    else if (s.mood === "sad") { a = NEWT.sad; }
    else if (s.mood === "fall") { a = NEWT.fall; }
    else if (now < s.blinkEnd) { a = NEWT.blink; }

    var img = frameOf(a, now);
    var x = Math.round(W * 0.06);
    var y = H - 30 - img.height * 2;

    viewCtx.fillStyle = "rgba(0,0,0,0.45)";
    viewCtx.fillRect(x - 4, H - 31, img.width * 2 + 8, 3);
    viewCtx.drawImage(img, x, y, img.width * 2, img.height * 2);
  }

  /* ---------------- paint ---------------- */

  function paintCave(index, alpha, now, scroll) {
    var layers = cache[index];
    if (!layers) { return; }
    viewCtx.globalAlpha = alpha;

    drawTiled(layers.rock, scroll * 0.3);

    var i;
    var img;
    for (i = 0; i < worms.length; i++) {
      var wm = worms[i];
      img = reduce ? GLOW.frames[1] : GLOW.frames[(Math.floor(now / 260) + wm.ph) % 3];
      viewCtx.drawImage(img, wm.x, Math.round(((wm.y - scroll * 0.4) % H + H) % H));
    }

    if (index === 3) {
      for (i = 0; i < crystals.length; i++) {
        var cr = crystals[i];
        img = CRYSTAL.frames[(Math.floor(now / 220) + cr.ph) % 4];
        viewCtx.drawImage(img, cr.x, Math.round(((cr.y - scroll * 0.4) % H + H) % H), img.width * 2, img.height * 2);
      }
    }

    drawTiled(layers.wall, scroll * 0.8);
    drawZoneProps(now, index, scroll);
    viewCtx.drawImage(layers.ceiling, 0, 0);

    viewCtx.globalAlpha = 1;
  }

  function render(now, dt) {
    var index = indexFor(s.shown);
    if (index !== s.zone) {
      if (s.zone >= 0) { s.prev = s.zone; s.blend = quality < 2 ? 1 : 0; }
      s.zone = index;
    }

    var scroll = reduce ? 0 : s.shown / MAX_DEPTH * 900;

    /* Shake is drawn inside the canvas. Safari loses crisp pixels when a
       transformed canvas is composited, so the element never moves. */
    var shakeX = 0;
    var shakeY = 0;
    if (s.shake > 0 && !reduce && quality === 0) {
      shakeX = Math.round((Math.random() - 0.5) * 2);
      shakeY = Math.round((Math.random() - 0.5) * 2);
    }

    viewCtx.setTransform(1, 0, 0, 1, 0, 0);
    viewCtx.fillStyle = "#060504";
    viewCtx.fillRect(0, 0, W, H);
    if (shakeX || shakeY) { viewCtx.setTransform(1, 0, 0, 1, shakeX, shakeY); }

    paintCave(index, 1, now, scroll);
    if (s.blend > 0 && s.prev >= 0 && s.prev !== index) {
      paintCave(s.prev, s.blend, now, scroll);
    }

    drawLadder(scroll * 0.8);
    drawLamp(now, index, s.shown);

    if (!reduce && quality < 2) {
      dripTimer -= dt;
      if (dripTimer <= 0) {
        dripTimer = 900 + Math.random() * 1400;
        drips.push({ x: Math.round(W * 0.08) + Math.floor(Math.random() * Math.round(W * 0.84)), y: Math.round(H * 0.2), age: 0 });
        if (drips.length > 8) { drips.shift(); }
      }
      for (var i = drips.length - 1; i >= 0; i--) {
        var d = drips[i];
        d.age += dt;
        d.y += 1.1 * Math.min(2, dt / 16);
        var img = DRIP.frames[Math.min(2, Math.floor(d.age / 140))];
        viewCtx.drawImage(img, d.x, Math.round(d.y));
        if (d.y > H) { drips.splice(i, 1); }
      }
    }

    var j;
    var moteFrame = Math.floor(now / 300);
    var moteStep = quality === 0 ? 1 : (quality === 1 ? 2 : 3);
    viewCtx.globalAlpha = 0.65;
    for (j = 0; j < motes.length; j += moteStep) {
      var m = motes[j];
      if (!reduce) {
        m.y += m.sp * 0.4;
        if (m.y > H) { m.y = 0; m.x = Math.floor(Math.random() * W); }
      }
      viewCtx.drawImage(DUST.frames[(moteFrame + m.ph) % 4], m.x, Math.round(m.y));
    }
    viewCtx.globalAlpha = 1;

    drawNewt(now);

    if (vignette) {
      viewCtx.fillStyle = vignette;
      viewCtx.fillRect(0, 0, W, H);
    }

    if (s.flash > 0) {
      viewCtx.fillStyle = "rgba(255,236,180," + (s.flash * 0.4).toFixed(3) + ")";
      viewCtx.fillRect(0, 0, W, H);
    }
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
      var e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      s.shown = cam.from + (cam.to - cam.from) * e;
      if (p >= 1) {
        cam.on = false;
        s.shown = cam.to;
        var land = cam.onLand;
        cam.onLand = null;
        if (land) { land(); }
      }
    } else {
      s.shown += (s.depth - s.shown) * Math.min(1, dt / 180);
      if (Math.abs(s.depth - s.shown) < 0.4) { s.shown = s.depth; }
    }

    if (s.mood !== "idle" && now > s.moodEnd) { s.mood = "idle"; }
    if (s.flash > 0) { s.flash = Math.max(0, s.flash - dt / 260); }
    if (s.shake > 0) { s.shake = Math.max(0, s.shake - dt); }
    sampleFrame(dt);
    if (s.blend > 0) { s.blend = Math.max(0, s.blend - dt / (quality === 0 ? 620 : 310)); }

    if (now > s.nextBlink && now > s.blinkEnd && s.mood === "idle") {
      s.blinkEnd = now + 170;
      s.nextBlink = now + 2400 + Math.random() * 2600;
    }

    try { render(now, dt); } catch (error) { running = false; return; }

    /* With reduced motion the cave can settle. Redraw only on a state change. */
    if (reduce && !cam.on && s.mood === "idle" && s.blend === 0 && s.flash === 0 && s.shake === 0) {
      running = false;
      return;
    }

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

  /* Integer scale: every art pixel is exactly k screen pixels, so nothing blurs. */
  function resize() {
    var cw = document.documentElement.clientWidth || window.innerWidth;
    var ch = window.innerHeight;
    if (cw === lastCW && ch === lastCH) { return; }

    var k = Math.floor(cw / 300);
    k = Math.max(2, Math.min(6, k));
    var nextW = Math.floor(cw / k);
    var oldCH = lastCH;
    lastCW = cw;
    lastCH = ch;

    /* A small height change (mobile URL bar) keeps the layers and the scene.
       Only the canvas size and the vignette depend on the new height. */
    if (nextW === W && oldCH > 0 && Math.abs(ch - oldCH) <= 160) {
      H = Math.floor(ch / k);
      view.width = W;
      view.height = H;
      view.style.width = (W * k) + "px";
      view.style.height = (H * k) + "px";
      view.style.left = Math.floor((cw - W * k) / 2) + "px";
      viewCtx = view.getContext("2d");
      viewCtx.imageSmoothingEnabled = false;
      buildVignette();
      qWarm = 20;
      qCount = 0; qLate = 0; qTotal = 0;
      wake();
      return;
    }

    W = nextW;
    H = Math.floor(ch / k);
    view.width = W;
    view.height = H;
    view.style.width = (W * k) + "px";
    view.style.height = (H * k) + "px";
    view.style.left = Math.floor((cw - W * k) / 2) + "px";
    viewCtx = view.getContext("2d");
    viewCtx.imageSmoothingEnabled = false;

    buildLayers();
    buildGlows();
    buildVignette();
    seedScene();
    qWarm = 30;
    qCount = 0; qLate = 0; qTotal = 0;
    s.prev = -1;
    s.blend = 0;
    s.zone = -1;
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

  function setDepth(metres) {
    s.depth = Math.max(0, Math.min(MAX_DEPTH, metres));
    s.shown = s.depth;
    cam.on = false;
    cam.onLand = null;
    wake();
  }

  /* Camera travels down to the new depth, the way the dive should read.
     onLand runs when the fall ends, so labels can wait for the camera. */
  function descendTo(metres, ms, onLand) {
    var target = Math.max(0, Math.min(MAX_DEPTH, metres));
    if (reduce) {
      setDepth(target);
      if (onLand) { onLand(); }
      return;
    }
    cam.from = s.shown;
    cam.to = target;
    cam.start = performance.now();
    cam.dur = ms || 1500;
    cam.on = true;
    cam.onLand = onLand || null;
    s.depth = target;
    s.mood = "fall";
    s.moodEnd = performance.now() + cam.dur;
    wake();
  }

  function mood(name) {
    s.mood = name;
    s.moodEnd = performance.now() + (name === "cheer" ? 1400 : 900);
    wake();
  }

  function hit(strong) {
    s.flash = 1;
    if (strong) { s.shake = 220; }
    mood("cheer");
  }

  function reset() {
    s.depth = 0;
    s.shown = 0;
    s.flash = 0;
    s.shake = 0;
    s.blend = 0;
    s.zone = -1;
    s.prev = -1;
    cam.on = false;
    mood("idle");
  }

  return {
    init: init,
    setDepth: setDepth,
    descendTo: descendTo,
    mood: mood,
    hit: hit,
    reset: reset,
    quality: function () { return quality; },
    guard: function () { return { quality: quality, count: qCount, late: qLate, total: qTotal, warm: qWarm, avg: qCount ? qTotal / qCount : 0, reduce: reduce }; },
    depth: function () { return s.shown; },
    zoneAt: zoneFor
  };
})();
} catch (error) {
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
var BANK = {"a":[["Name a metal.","Any element from the periodic table will do.","iron;aluminium|aluminum|copper|gold;brass|bronze|calcium|lead|mercury|nickel|silver|sodium|steel|tin|zinc;chromium|cobalt|lithium|magnesium|manganese|platinum|potassium|titanium|uranium;antimony|arsenic|bismuth|cadmium|gallium|germanium|iridium|osmium|palladium|tungsten|vanadium|zirconium;dysprosium|gadolinium|hafnium|indium|molybdenum|neodymium|niobium|rhenium|rhodium|scandium|tantalum|tellurium|yttrium"],["Name a board game.","A game played on a board, not on a screen.","chess|monopoly;checkers|clue|cluedo|draughts|ludo|risk|scrabble|snakes and ladders|snakesandladders|sorry;backgammon|blokus|carrom|catan|dominion|go|mahjong|othello|parcheesi|reversi|settlers of catan|splendor|ticket to ride;7 wonders|agricola|azul|carcassonne|dixit|hanabi|pandemic|power grid|puerto rico|scythe|wingspan;brass birmingham|cascadia|everdell|gloomhaven|root|spirit island|terraforming mars|twilight struggle;ark nova|die macher|dominant species|food chain magnate|here i stand|nine men s morris|nine mens morris|roads and boats|senet|through the ages|tigris and euphrates|twilight imperium|war of the ring"],["Name a fruit.","Any fruit, from the common to the strange.","apple|banana|orange;grape|mango|peach|pear|strawberry|watermelon;blueberry|cherry|coconut|grapefruit|kiwi|lemon|lime|pineapple|plum|raspberry;apricot|avocado|berries|berry|blackberry|cranberry|fig|melon|nectarine|papaya|pomegranate;custard apple|dragon fruit|guava|lychee|passion fruit|persimmon|plantain|quince|starfruit|tamarind;african horned melon|breadfruit|cherimoya|durian|jackfruit|longan|mangosteen|rambutan|salak|sapodilla"],["Name a musical instrument.","Anything played to make music.","drums|guitar|piano;bass|cello|flute|saxophone|trumpet|violin;banjo|bassoon|clarinet|harmonica|harp|oboe|trombone|tuba|ukulele|viola;accordion|bagpipes|french horn|harpsichord|mandolin|marimba|organ|recorder|sitar|xylophone;balalaika|bouzouki|concertina|didgeridoo|duduk|erhu|kalimba|lute|shamisen|theremin;berimbau|clavichord|dulcimer|glass harmonica|hurdy gurdy|jaw harp|kora|mbira|ondes martenot|waterphone"],["Name a vegetable.","Any vegetable, raw or cooked.","broccoli|carrot|lettuce|onion|potato|tomato;bean|cabbage|corn|cucumber|mushroom|pea|pepper|spinach;beetroot|cauliflower|celery|courgette|pumpkin|radish|turnip|zucchini;artichoke|asparagus|aubergine|bell pepper|capsicum|eggplant|garlic|leek;brussels sprouts|ginger|kale|okra|sprouts|sweet potato;butternut squash|kohlrabi|parsnip|romanesco"],["Name a dog breed.","A breed, not a dog's name.","beagle|bulldog|german shepherd|husky|labrador|poodle|pug;border collie|boxer|chihuahua|dachshund|dalmatian|golden retriever|great dane|rottweiler|shih tzu;cocker spaniel|collie|corgi|doberman|french bulldog|mastiff|pit bull|pomeranian|terrier;akita|bichon frise|cavalier|greyhound|shar pei|springer spaniel|staffordshire bull terrier|staffy|weimaraner;bernese mountain dog|newfoundland|saint bernard|samoyed|shiba inu|st bernard|vizsla;komondor|maltese|papillon|saluki"],["Name a flower.","Any flower you know by name.","daisy|lily|orchid|rose|sunflower|tulip;carnation|chrysanthemum|dahlia|iris|lavender|peony|poppy|violet;bluebell|daffodil|foxglove|freesia|geranium|hyacinth|marigold|snowdrop;begonia|jasmine|lilac|lotus|magnolia|pansy|petunia|primrose;azalea|baby s breath|babys breath|camellia|clematis|sweet pea;corpse flower|forget me not|lily of the valley|protea"],["Name a tree.","Any kind of tree.","birch|cedar|maple|oak|palm|pine|redwood|willow;apple|ash|beech|cherry|elm|fig|fir|olive|poplar|spruce;chestnut|coconut|cypress|lemon|orange|peach|pear|plum|sycamore|walnut;acacia|banana|eucalyptus|juniper|larch|magnolia|mahogany|mangrove|rowan|teak;alder|apple tree|cherry tree|fig tree|hawthorn|holly|olive tree;banyan|baobab|ginkgo|sequoia"],["Name a bird.","Any bird, common or not.","eagle|owl|parrot|penguin|pigeon|robin|sparrow;chicken|crow|duck|flamingo|goose|hummingbird|peacock|swan|turkey;emu|falcon|hawk|magpie|ostrich|seagull|starling|vulture|woodpecker;budgie|canary|crane|dove|heron|kingfisher|pelican|raven|stork;cuckoo|finch|jay|kiwi|pheasant|swallow|wren;cockatoo|macaw|puffin|toucan"],["Name a sport.","A sport people play or watch.","basketball|cricket|football|golf|hockey|rugby|tennis|volleyball;badminton|baseball|boxing|cycling|running|skiing|swimming|table tennis;archery|gymnastics|judo|karate|skating|snowboarding|surfing|wrestling;climbing|darts|handball|polo|rowing|sailing|snooker|squash;billiards|bowling|lacrosse|netball|pool|skateboarding;curling|fencing|rounders|taekwondo"],["Name a car brand.","A maker of cars.","audi|bmw|ford|honda|mercedes|nissan|porsche|toyota|volkswagen;chevrolet|chrysler|dodge|ferrari|hyundai|jeep|kia|mazda|subaru|tesla|volvo;alfa romeo|bentley|citroen|fiat|jaguar|lamborghini|land rover|mini|peugeot|renault|rolls royce;aston martin|buick|cadillac|lexus|maserati|mclaren|mitsubishi|opel|seat|skoda|suzuki;bugatti|byd|dacia|daewoo|holden|lada|lotus|saab;koenigsegg|pagani|polestar|rivian"],["Name a colour.","Any colour with a name.","black|blue|brown|green|orange|pink|purple|red|yellow;cyan|gold|gray|grey|indigo|teal|turquoise|violet|white;beige|bronze|cream|lime|magenta|maroon|navy|olive|silver;amber|aqua|coral|crimson|lavender|lilac|peach|salmon|scarlet;charcoal|copper|ivory|mauve|mint|plum|tan;burgundy|chartreuse|rose|vermilion"],["Name a gemstone.","A stone used in jewellery.","diamond|emerald|ruby;amethyst|jade|opal|pearl|sapphire|topaz;aquamarine|citrine|garnet|moonstone|onyx|turquoise;amber|coral|lapis lazuli|malachite|obsidian|tourmaline;agate|alexandrite|quartz|tanzanite;labradorite|peridot|spinel"],["Name a dance.","A dance people do.","ballet|hip hop|salsa|tango|waltz;bolero|flamenco|foxtrot|mambo|rumba|samba|swing;cha cha|contemporary|jazz|jive|polka|quickstep|tap;breakdance|conga|line dance|macarena|moonwalk|square dance|twist;bachata|ballroom|disco|merengue|street dance;bharatanatyam|capoeira|kathak"],["Name a pizza topping.","Something that goes on a pizza.","cheese|ham|mushroom|pepperoni|pineapple;anchovy|artichoke|bacon|olives|onion|pepper|sausage;beef|bell pepper|capsicum|chicken|chili|peppers|salami;basil|chilli|corn|garlic|jalapeno|spinach|tomato;egg|feta|mozzarella|parmesan|tuna;arugula|prosciutto|rocket|truffle"],["Name an ice cream flavour.","A flavour you can buy.","chocolate|mint|strawberry|vanilla;banana|blueberry|caramel|coffee|mango|pistachio|raspberry;bubblegum|coconut|cookie dough|cookies and cream|cotton candy|lemon|peanut butter;almond|cherry|hazelnut|passion fruit|peach|salted caramel|tiramisu;chocolate chip|matcha|mint choc chip|neapolitan|rum raisin;black sesame|lavender|stracciatella"],["Name a school subject.","A subject taught at school.","art|english|geography|history|math|maths|physics|science;biology|chemistry|computing|drama|ict|music|pe|physical education;civics|french|german|latin|literature|religious studies|social studies|spanish;accounting|business studies|calculus|cooking|design technology|economics|philosophy|statistics;handwriting|health|reading|sociology|spelling|writing;home economics|metalwork|psychology|woodwork"],["Name a kitchen utensil.","A tool used in the kitchen.","fork|knife|ladle|pan|pot|spatula|spoon|whisk;bowl|colander|frying pan|grater|mortar|peeler|pestle|saucepan|tongs|wok;baking tray|chopping board|chopsticks|jug|mixing bowl|plate|rolling pin|scissors|sieve|tray;bottle opener|can opener|corkscrew|funnel|garlic press|measuring cup|potato masher|scales|strainer|thermometer;cleaver|cup|juicer|pastry brush|slotted spoon|wooden spoon|zester;kitchen scissors|mandoline|mezzaluna|mug"],["Name a tool.","A tool for making or fixing.","chisel|drill|hammer|level|pliers|saw|screwdriver|wrench;clamp|crowbar|file|plane|ratchet|sander|socket|spanner|vice;axe|hatchet|hoe|mallet|pickaxe|rake|shovel|spade|trowel;awl|bolt cutter|chainsaw|hacksaw|jigsaw|nail gun|punch|staple gun|tape measure;box cutter|pick|secateurs|sledgehammer|square|stanley knife|utility knife;auger|multimeter|router|soldering iron"],["Name an insect.","A small creature with six legs.","ant|bee|beetle|butterfly|fly|mosquito;cicada|dragonfly|grasshopper|ladybird|ladybug|mantis|moth;caterpillar|cockroach|cricket|earwig|hornet|termite|wasp;aphid|firefly|flea|glowworm|louse|mite|tick;bumblebee|hoverfly|locust|mayfly|silverfish|weevil;centipede|dung beetle|millipede|stag beetle"],["Name a sea creature.","An animal that lives in the sea.","crab|dolphin|fish|jellyfish|octopus|shark|whale;lobster|manta ray|narwhal|prawn|seahorse|shrimp|squid|starfish|stingray|turtle;clam|cod|eel|mussel|otter|oyster|scallop|sea urchin|seal|walrus;angelfish|barracuda|clownfish|cuttlefish|marlin|pufferfish|salmon|sea lion|swordfish|tuna;blue whale|great white|hammerhead|humpback|killer whale|manatee|orca;anemone|goldfish|moray|nautilus"],["Name a language.","A language people speak.","arabic|cantonese|english|french|german|hindi|italian|japanese|korean|mandarin|portuguese|russian|spanish|urdu;bengali|farsi|greek|hebrew|indonesian|malay|persian|punjabi|tamil|telugu|thai|turkish|vietnamese;czech|danish|dutch|finnish|hungarian|irish|latin|norwegian|polish|romanian|swedish|ukrainian|welsh;afrikaans|burmese|catalan|gaelic|gujarati|kannada|kazakh|khmer|malayalam|marathi|mongolian|sinhala|tagalog;amharic|basque|esperanto|hausa|igbo|somali|swahili|xhosa|yoruba|zulu;kurdish|pashto|sign language|yiddish"],["Name a soft drink.","A fizzy or sweet drink.","coca cola|coke|dr pepper|fanta|pepsi|sprite;7 up|7up|cream soda|ginger ale|lemonade|limeade|orangeade|root beer|tonic water;coke zero|cola|diet coke|mello yello|mountain dew|pepsi max|perrier|schweppes|sierra mist;appletiser|gatorade|lucozade|monster|powerade|red bull|ribena|rockstar|san pellegrino;club soda|fresca|seltzer|soda water|sparkling water|squirt|vimto;chinotto|dandelion and burdock|irn bru|tizer"],["Name a cheese.","A cheese you can name.","brie|cheddar|feta|gouda|mozzarella|parmesan;blue cheese|camembert|edam|emmental|gruyere|manchego|pecorino|stilton|swiss;cottage cheese|cream cheese|halloumi|havarti|mascarpone|paneer|provolone|ricotta|roquefort;caerphilly|cheshire|double gloucester|fontina|gorgonzola|lancashire|red leicester|taleggio|wensleydale;american cheese|asiago|burrata|monterey jack|pepper jack|romano;caciocavallo|colby|limburger|muenster"],["Name a hat.","Something you wear on your head.","beanie|beret|bowler|cap|fedora;baseball cap|cowboy hat|deerstalker|fez|panama|sombrero|top hat|trilby;boater|bonnet|bucket hat|flat cap|hood|pork pie|sun hat|turban;cloche|hard hat|helmet|kippah|mitre|pillbox|straw hat|yarmulke;balaclava|bandana|headband|snood|ushanka|visor;bicorne|snapback|tricorne|trucker hat"],["Name a piece of furniture.","Something in a room you use.","bed|bookshelf|chair|desk|dresser|sofa|table|wardrobe;armchair|bench|cabinet|chaise longue|chest of drawers|couch|drawer|sideboard|stool;bedside table|bunk bed|coffee table|dining table|footstool|futon|ottoman|recliner|rocking chair;bookcase|coat rack|cot|crib|cupboard|high chair|shoe rack|tv stand|vanity;loveseat|mattress|pouffe|rack|sectional|shelf|side table;davenport|escritoire|filing cabinet|stand"],["Name a home appliance.","A machine for the home.","blender|dishwasher|fridge|kettle|microwave|oven|toaster|washing machine;air fryer|coffee machine|dryer|food processor|freezer|hoover|iron|sewing machine|vacuum|vacuum cleaner;espresso machine|fan|grinder|hand mixer|juicer|mixer|pressure cooker|rice cooker|slow cooker|stand mixer;air conditioner|boiler|bread maker|deep fryer|dehumidifier|extractor fan|heater|humidifier|range hood|water heater;air purifier|clothes dryer|electric toothbrush|hair dryer|hair straightener|ice cream maker|tumble dryer;ceiling fan|sous vide|space heater|thermomix"],["Name a superhero.","A hero from comics or films.","batman|iron man|spider man|spiderman|superman|wonder woman;aquaman|black widow|captain america|flash|green arrow|green lantern|hulk|thor;ant man|black panther|captain marvel|doctor strange|hawkeye|scarlet witch|vision|wasp;cyclops|daredevil|jean grey|professor x|punisher|quicksilver|storm|wolverine;deadpool|hellboy|nightwing|robin|supergirl|venom;batgirl|martian manhunter|shazam|squirrel girl"],["Name a kind of music.","A genre of music.","blues|classical|country|folk|hip hop|jazz|pop|rap|reggae|rock;baroque|bluegrass|drill|emo|heavy metal|metal|punk|reggaeton|rock and roll|trap;calypso|dancehall|disco|funk|house|lo fi|opera|r b|rhythm and blues|soul;alternative|drum and bass|dubstep|edm|electronic|grime|grunge|indie|techno|trance;bossa nova|gospel|j pop|k pop|latin|salsa|ska|swing;afrobeat|ambient|shoegaze|vaporwave"],["Name a breakfast food.","Something people eat in the morning.","bacon|bagel|cereal|croissant|eggs|pancakes|porridge|toast|waffles|yogurt;coffee|fruit|granola|hash browns|muesli|oatmeal|orange juice|sausage|tea|yoghurt;boiled eggs|crumpet|english muffin|french toast|fried eggs|muffin|omelette|poached eggs|scone|scrambled eggs;apple|avocado toast|banana|beans on toast|danish|doughnut|huevos rancheros|kippers|shakshuka|smoothie;berries|cinnamon roll|donut|fry up|full english|granola bar|orange|pop tart;congee|hash brown|iced coffee|kedgeree"],["Name a toy.","Something a child plays with.","ball|car|doll|kite|lego|puzzle|teddy bear|train|yo yo|yoyo;action figure|barbie|frisbee|hot wheels|kaleidoscope|matchbox|playmobil|rubik s cube|spinning top|train set;building blocks|hula hoop|jacks|marble|play doh|rocking horse|skipping rope|slime|toy car|toy train;bubble wand|dollhouse|drone|jack in the box|plush|remote control car|robot|stuffed animal|water gun|wooden blocks;abacus|model kit|nerf gun|rag doll|soft toy|stuffed toy|toy soldiers|trading cards;beyblade|diabolo|pokemon cards|whirligig"],["Name a kind of weather.","A type of weather.","fog|rain|rainy|snow|storm|sun|sunny|wind;clear|cold|drizzle|hail|hot|sleet|snowy|thunder|tornado|windy;cloudy|dry|freezing|humid|monsoon|muggy|overcast|sunshine|warm|wet;blizzard|cyclone|frost|gale|heatwave|humidity|hurricane|lightning|mist|typhoon;dew|downpour|dust storm|rainbow|sandstorm|showers|smog|thunderstorm;breeze|graupel|haboob|squall"],["Name a card game.","A game played with a deck of cards.","blackjack|go fish|poker|snap|uno;bridge|cheat|crazy eights|hearts|old maid|rummy|sevens|solitaire|spades|war;baccarat|canasta|cribbage|euchre;gin rummy|pinochle|skat;patience|whist;spit"],["Name a video game.","A game played on a screen.","fortnite|mario|minecraft|pac man|tetris;among us|call of duty|fifa|grand theft auto|mortal kombat|overwatch|pokemon|sonic|street fighter|zelda;animal crossing|god of war|halo|last of us|league of legends|roblox;dark souls|red dead redemption 2|witcher 3;final fantasy|half life;katamari damacy"],["Name a TV show.","A programme with episodes.","breaking bad|friends|game of thrones|office|simpsons;crown|doctor who|grey s anatomy|lost|seinfeld|sherlock|sopranos|star trek|stranger things|wire;black mirror|mad men|twin peaks|west wing;deadwood|twilight zone|x files;fleabag|leftovers;prisoner"],["Name a singer.","A person who sings.","adele|beyonce|ed sheeran|elvis presley|taylor swift;bob dylan|elton john|frank sinatra|freddie mercury|lady gaga|madonna|michael jackson|prince|rihanna|whitney houston;aretha franklin|ariana grande|billie eilish|david bowie|johnny cash|stevie wonder;bob marley|bruce springsteen|kate bush;nina simone|tom waits;bjork"],["Name a band.","A group that plays music.","abba|beatles|nirvana|queen|u2;ac dc|coldplay|fleetwood mac|guns n roses|led zeppelin|metallica|pink floyd|radiohead|rolling stones|who;aerosmith|black sabbath|clash|doors|green day;joy division|pearl jam|smiths;sonic youth|velvet underground;can"],["Name a book.","A book people know.","bible|harry potter|hobbit|lord of the rings|pride and prejudice;1984|catcher in the rye|dracula|frankenstein|great gatsby|jane eyre|moby dick|to kill a mockingbird|war and peace|wuthering heights;brave new world|crime and punishment|da vinci code|don quixote|hunger games|picture of dorian gray;beloved|middlemarch|ulysses;gravity s rainbow|infinite jest;recognitions"],["Name a dessert.","Something sweet after a meal.","apple pie|cake|cheesecake|chocolate|ice cream;biscuit|brownie|cookie|custard|donut|doughnut|jelly|pie|pudding|tiramisu;baklava|creme brulee|macaron|meringue;panna cotta|profiteroles|sticky toffee pudding;crepes suzette|tarte tatin;baked alaska"],["Name a sandwich filling.","Something between two slices of bread.","cheese|chicken|egg|ham|tuna;bacon|beef|cucumber|jam|lettuce|peanut butter|pickle|salmon|tomato|turkey;avocado|hummus|pastrami|prawn;brie|coronation chicken|cranberry;falafel|salami;marmite"],["Name a pasta shape.","A shape of pasta.","fusilli|lasagne|macaroni|penne|spaghetti;cannelloni|farfalle|fettuccine|gnocchi|lasagna|linguine|ravioli|rigatoni|tagliatelle|tortellini;bucatini|conchiglie|orecchiette|pappardelle;campanelle|cavatelli|strozzapreti;pici|trofie;fregola"],["Name a bread.","A loaf or a flat bread.","baguette|brown bread|sourdough|toast|white bread;bagel|brioche|ciabatta|croissant|focaccia|naan|pita|rye|tortilla|wholemeal;bannock|challah|cornbread|soda bread|whole wheat|whole wheat bread;fougasse|pain de campagne|pumpernickel;injera|lavash;matzo"],["Name a cocktail.","A mixed alcoholic drink.","cosmopolitan|margarita|martini|mojito|pina colada;aperol spritz|bloody mary|daiquiri|gin and tonic|mai tai|manhattan|moscow mule|negroni|old fashioned|whiskey sour;boulevardier|espresso martini|paloma|sazerac|sidecar;aviation|clover club|corpse reviver;last word|penicillin;bijou"],["Name a coffee drink.","A drink made with coffee.","americano|cappuccino|espresso|flat white|latte;black coffee|cortado|decaf|filter coffee|iced coffee|instant coffee|lungo|macchiato|mocha|ristretto;affogato|cafe au lait|turkish coffee|vienna coffee;bulletproof coffee|irish coffee|red eye;cold brew|nitro cold brew;yuanyang"],["Name a snack.","A small food between meals.","chips|chocolate|crisps|nuts|popcorn;biscuits|cheese|cookies|crackers|fruit|granola bar|pretzels|trail mix|yoghurt|yogurt;hummus|olives|pork scratchings|rice cakes;beef jerky|edamame|seaweed;scotch egg|wasabi peas;pork pie"],["Name a fast food chain.","A chain that sells quick food.","burger king|kfc|mcdonalds|pizza hut|subway;chipotle|domino s|dunkin|five guys|greggs|nando s|popeyes|starbucks|taco bell|wendy s;chick fil a|in n out|panera|shake shack;culver s|sonic|whataburger;hesburger|jollibee;mos burger"],["Name a supermarket.","A shop that sells food.","aldi|asda|lidl|tesco|walmart;carrefour|coop|costco|kroger|morrisons|sainsbury s|target|trader joe s|waitrose|whole foods;albertsons|marks and spencer|publix|safeway;h e b|wegmans|woolworths;jumbo|migros;rema 1000"],["Name a job.","Work a person does.","doctor|firefighter|nurse|police officer|teacher;accountant|builder|chef|electrician|engineer|farmer|lawyer|mechanic|plumber|waiter;architect|dentist|pharmacist|pilot;journalist|scientist|vet;paramedic|surveyor;actuary"],["Name a football team.","A club that plays football.","arsenal|chelsea|liverpool|manchester united|real madrid;ac milan|ajax|barcelona|bayern munich|celtic|inter milan|juventus|manchester city|psg|tottenham;atletico madrid|borussia dortmund|dallas cowboys|napoli|roma;benfica|galatasaray|porto;boca juniors|river plate;deportivo la coruna"],["Name an airline.","A company that flies people.","british airways|delta|easyjet|emirates|ryanair;air france|american airlines|cathay pacific|jetblue|klm|lufthansa|qantas|singapore airlines|united airlines|virgin atlantic;etihad|qatar airways|southwest|swiss|turkish airlines;air canada|ana|jal;ethiopian airlines|iberia;garuda indonesia"],["Name a currency.","Money used in a country.","dollar|euro|pound|rupee|yen;dirham|franc|krone|lira|peso|real|rouble|ruble|won|yuan;baht|rand|ringgit|riyal;forint|koruna|zloty;dinar|shekel;kyat"],["Name a crisp flavour.","A flavour of potato crisps.","cheese and onion|prawn cocktail|ready salted|salt and pepper|salt and vinegar;barbecue|beef|chicken|chili|chilli|paprika|pickled onion|smoky bacon|sour cream and onion|tomato ketchup|worcester sauce;flame grilled steak|mature cheddar and onion|sea salt and cider vinegar|sweet chilli and sour cream|worcestershire|worcestershire sauce;jalapeno|truffle|wasabi;grilled chorizo|maple bacon;roast ox"],["Name a holiday.","A day or season people celebrate.","christmas|easter|halloween|new year|thanksgiving;boxing day|chinese new year|diwali|eid|father s day|hanukkah|independence day|mother s day|st patrick s day|valentine s day;day of the dead|easter monday|mardi gras|ramadan;passover|rosh hashanah|vaisakhi;carnival|holi;nowruz"],["Name a shape.","A form with a name.","circle|oval|rectangle|square|triangle;cone|cube|cylinder|diamond|heart|hexagon|octagon|pentagon|sphere|star;parallelogram|rhombus|trapezium|trapezoid;heptagon|nonagon|pyramid;decagon|dodecahedron;tesseract"],["Name a body part.","A part of the body.","eye|foot|hand|head|nose;arm|back|ear|finger|heart|knee|leg|mouth|neck|shoulder;brain|kidney|liver|lung|skin|stomach;ankle|elbow|wrist;pancreas|spleen;diaphragm"],["Name a disease.","An illness with a name.","cancer|chickenpox|cold|flu|measles;aids|arthritis|asthma|covid|diabetes|hiv|malaria|polio|smallpox|tuberculosis;alzheimer s|cholera|hepatitis|parkinson s|rabies|stroke|typhoid;leprosy|plague|yellow fever;ebola|zika;guinea worm"],["Name a weapon.","A thing used to fight.","bomb|bow and arrow|gun|knife|sword;axe|cannon|club|grenade|mace|missile|pistol|rifle|spear|tank;bow|crossbow|halberd|katana|rapier;flamethrower|machine gun|mortar;ballista|trebuchet;atlatl"],["Name a US president.","A US president, any of them.","abraham lincoln|barack obama|donald trump|george washington|joe biden;bill clinton|dwight eisenhower|franklin roosevelt|george bush|jimmy carter|john f kennedy|richard nixon|ronald reagan|theodore roosevelt|thomas jefferson;andrew jackson|harry truman|jfk|lyndon johnson|woodrow wilson;james madison|john adams|ulysses s grant;calvin coolidge|william mckinley;chester arthur"],["Name a Greek god.","A god from Greek myth.","apollo|athena|hades|poseidon|zeus;aphrodite|ares|artemis|cronus|demeter|dionysus|hephaestus|hera|hermes|hestia;eros|nemesis|pan|persephone|uranus;hecate|iris|nyx;eos|selene;phanes"],["Name a musical.","A stage show with songs.","cats|les miserables|lion king|phantom of the opera|wicked;annie|chicago|grease|hamilton|mamma mia|mary poppins|matilda|oliver|sound of music|west side story;book of mormon|chitty chitty bang bang|guys and dolls|king and i|rent|south pacific;company|into the woods|sweeney todd;fiddler on the roof|sunday in the park with george;pacific overtures"]],"b":[["Name a country in Africa.","One of the 54. Any name will do.","egypt;ghana|kenya|morocco|nigeria|south africa;algeria|cameroon|chad|congo|cote d ivoire|democratic republic of the congo|dr congo|ethiopia|ivory coast|libya|madagascar|mali|niger|senegal|somalia|sudan|tanzania|tunisia|uganda|zimbabwe;angola|benin|botswana|burkina faso|djibouti|eritrea|eswatini|gabon|guinea|lesotho|malawi|mozambique|namibia|rwanda|south sudan|swaziland|zambia;burundi|cabo verde|cape verde|central african republic|congo brazzaville|gambia|guinea bissau|liberia|mauritania|mauritius|republic of the congo|seychelles|sierra leone|the gambia|togo;comoros|equatorial guinea|sao tome and principe"],["Name a European capital city.","A capital of a country in Europe, any of them.","london|paris|rome;amsterdam|athens|berlin|brussels|dublin|lisbon|madrid|prague|vienna;belgrade|bucharest|budapest|copenhagen|helsinki|oslo|sofia|stockholm|warsaw|zagreb;bratislava|kiev|kyiv|ljubljana|pristina|reykjavik|riga|sarajevo|skopje|tallinn|tirana|vilnius;andorra la vella|baku|bern|chisinau|luxembourg|minsk|monaco|podgorica|san marino|tbilisi|valletta|yerevan;city of san marino|longyearbyen|vaduz"],["Name a country in Europe.","Any country on the European continent.","france|germany|greece|italy|netherlands|poland|portugal|spain|uk|united kingdom;austria|belgium|croatia|denmark|iceland|ireland|norway|russia|sweden|switzerland;bulgaria|czech republic|czechia|finland|hungary|romania|serbia|slovakia|slovenia|turkey;albania|bosnia|cyprus|estonia|latvia|lithuania|luxembourg|malta|montenegro|north macedonia;andorra|armenia|azerbaijan|belarus|georgia|kosovo|moldova|ukraine;liechtenstein|monaco|san marino|vatican"],["Name a country in Asia.","Any country on the Asian continent.","china|india|indonesia|japan|south korea|thailand|vietnam;bhutan|laos|malaysia|mongolia|myanmar|nepal|pakistan|philippines|russia|singapore;afghanistan|bangladesh|cambodia|iran|iraq|israel|jordan|north korea|sri lanka|taiwan;kuwait|lebanon|oman|qatar|saudi arabia|syria|turkey|uae|united arab emirates|yemen;azerbaijan|cyprus|kazakhstan|kyrgyzstan|tajikistan|turkmenistan|uzbekistan;armenia|brunei|georgia|maldives"],["Name a country in South America.","Any country on the South American continent.","argentina|brazil;chile|peru;colombia|venezuela;bolivia|ecuador;paraguay|uruguay;guyana|suriname"],["Name a country in North America.","Including Central America and the Caribbean.","america|united states|united states of america|us|usa;canada|costa rica|cuba|jamaica|mexico;belize|guatemala|honduras|nicaragua|panama;bahamas|dominican republic|el salvador|haiti|trinidad and tobago;antigua and barbuda|barbados|grenada|st lucia;dominica|saint kitts and nevis|saint vincent and the grenadines"],["Name a country in Oceania.","Including the Pacific islands.","australia|new zealand;fiji|papua new guinea;samoa|tonga|vanuatu;kiribati|micronesia|solomon islands;nauru|palau;marshall islands|tuvalu"],["Name a US state.","One of the 50 states.","california|florida|georgia|illinois|michigan|new york|ohio|texas;arizona|colorado|massachusetts|nevada|north carolina|oregon|pennsylvania|tennessee|virginia|washington;alabama|alaska|arkansas|connecticut|hawaii|idaho|indiana|iowa|missouri|montana;kansas|kentucky|louisiana|maine|maryland|minnesota|mississippi|nebraska|new hampshire|new jersey;new mexico|north dakota|oklahoma|south carolina|south dakota|utah|vermont|west virginia;delaware|rhode island|wisconsin|wyoming"],["Name an Asian capital city.","A capital city in Asia.","bangkok|beijing|delhi|new delhi|seoul|tokyo;colombo|dhaka|hanoi|islamabad|jakarta|kathmandu|kuala lumpur|manila|singapore;amman|baghdad|beirut|damascus|jerusalem|kabul|manama|taipei|tehran;ankara|astana|baku|doha|kuwait city|muscat|riyadh|sanaa|tashkent;male|phnom penh|pyongyang|tbilisi|ulaanbaatar|yangon|yerevan;bandar seri begawan|naypyidaw|thimphu|vientiane"],["Name an African capital city.","A capital city in Africa.","abuja|accra|addis ababa|cairo|nairobi|pretoria|rabat|tunis|windhoek;asmara|bamako|bissau|dakar|gaborone|khartoum|maseru|n djamena|niamey|ouagadougou;bangui|brazzaville|djibouti|kampala|kigali|kinshasa|libreville|luanda|mogadishu|yaounde;algiers|antananarivo|dodoma|harare|lilongwe|lusaka|maputo|port louis|tripoli;abidjan|banjul|cape town|conakry|freetown|monrovia|nouakchott|praia|victoria;dar es salaam|moroni|sao tome|yamoussoukro"],["Name a South American capital city.","A capital city in South America.","brasilia|buenos aires;lima;bogota|caracas|santiago;asuncion|montevideo|quito;la paz|sucre;georgetown|paramaribo"],["Name a city in Italy.","Any city, not only the capital.","bologna|florence|milan|naples|rome|turin|venice;bari|catania|genoa|genova|palermo|pisa|trieste|verona;assisi|cagliari|matera|perugia|pompeii|siena|sorrento|taranto;amalfi|ferrara|lucca|modena|parma|positano|ravenna|rimini;ancona|aosta|bolzano|livorno|trento|udine;brindisi|lecce|tropea|urbino"],["Name a city in France.","Any city, not only the capital.","bordeaux|lyon|marseille|nice|paris|toulouse;avignon|biarritz|colmar|lille|montpellier|nantes|rennes|strasbourg;angers|brest|cannes|dijon|grenoble|orleans|reims|tours;amiens|annecy|besancon|caen|le havre|metz|nancy|rouen;arles|bayonne|chamonix|la rochelle|limoges|perpignan;carcassonne|clermont ferrand|lourdes|rochefort"],["Name a city in Spain.","Any city, not only the capital.","barcelona|bilbao|madrid|seville|valencia;cordoba|granada|malaga|salamanca|san sebastian|segovia|toledo|zaragoza;alicante|burgos|cadiz|ibiza|murcia|palma|ronda|valladolid;badajoz|cuenca|figueres|girona|leon|oviedo|santander|tarragona;almeria|avila|benidorm|jerez|marbella|santiago de compostela;huelva|jaen|soria|teruel"],["Name a city in Germany.","Any city, not only the capital.","berlin|cologne|dresden|frankfurt|hamburg|munich|stuttgart;bremen|dusseldorf|hanover|heidelberg|leipzig|nuremberg|potsdam|weimar;bonn|dortmund|essen|kiel|lubeck|mainz|rostock|wiesbaden;chemnitz|erfurt|freiburg|halle|jena|magdeburg|schwerin|ulm;augsburg|bamberg|regensburg|saarbrucken|trier|wurzburg;aachen|bautzen|bayreuth|munster"],["Name a city in Japan.","Any city, not only the capital.","fukuoka|hiroshima|kobe|kyoto|nagoya|osaka|sapporo|tokyo;kanazawa|kawasaki|matsuyama|nagasaki|nara|niigata|sendai|shizuoka|takayama|yokohama;hamamatsu|himeji|kagoshima|kumamoto|kurashiki|miyazaki|oita|okayama;akita|aomori|fukushima|maebashi|mito|morioka|naha|toyama|utsunomiya;fukui|kofu|matsue|otsu|tsu|wakayama|yamaguchi;kochi|saga|tokushima|tottori"],["Name a river.","Any river with a name.","amazon|danube|ganges|mississippi|nile|rhine|thames|yangtze;colorado|congo|euphrates|huang he|indus|mekong|niger|volga|yellow river|zambezi;columbia|elbe|loire|missouri|ohio|rhone|seine|snake|tennessee|tigris;douro|ebro|lena|ob|oder|po|tagus|tiber|vistula|yenisei;amur|hudson|mackenzie|orinoco|parana|rio grande|st lawrence|yukon;darling|murray|potomac|waikato"],["Name a mountain.","Any named mountain.","denali|everest|fuji|kilimanjaro|matterhorn|mont blanc;aconcagua|cotopaxi|eiger|elbrus|k2|mckinley|rainier|vinson;ben nevis|etna|kosciuszko|olympus|scafell pike|snowdon|table mountain|vesuvius;annapurna|ararat|cook|makalu|rushmore|shasta|tasman|whitney;broad peak|cho oyu|dhaulagiri|gasherbrum|manaslu|nanga parbat;chimborazo|huascaran|popocatepetl|shishapangma"],["Name an island.","Any island, large or small.","bali|bora bora|crete|cyprus|easter island|hawaii|iceland|malta|sicily;corsica|ibiza|isle of man|majorca|mallorca|sardinia|svalbard|tasmania|tenerife|zanzibar;corfu|cuba|gran canaria|hispaniola|jamaica|lanzarote|mykonos|puerto rico|rhodes|santorini;borneo|greenland|isle of wight|java|long island|madagascar|prince edward island|sky|sumatra|vancouver island;hokkaido|honshu|kyushu|new guinea|oahu|shikoku|sri lanka|sulawesi;falklands|galapagos|kauai|maui"],["Name a sea or ocean.","Any sea or ocean.","arctic|atlantic|indian|mediterranean|pacific;baltic|black sea|caribbean|caspian|dead sea|north sea|red sea;barents sea|bering sea|east china sea|sargasso|south china sea|white sea|yellow sea;adriatic|aegean|coral sea|ionian|tasman sea|tyrrhenian|weddell sea;celtic sea|irish sea|labrador sea|norwegian sea|ross sea;bay of biscay|english channel|okhotsk|sea of japan"],["Name a desert.","Any desert.","arabian|gobi|kalahari|sahara;atacama|mojave|namib|sonoran;gibson|patagonian|taklamakan|thar;death valley|karakum|kyzylkum|simpson;dash e lut|lut|rub al khali;danakil|empty quarter"],["Name a city in the United States.","Any city in the US.","atlanta|austin|boston|chicago|denver|la|los angeles|miami|new york|new york city|nyc|seattle;dallas|detroit|houston|las vegas|new orleans|philadelphia|phoenix|portland|san diego|san francisco|santa fe|savannah;baltimore|charlotte|cleveland|memphis|minneapolis|nashville|pittsburgh|raleigh|richmond|st louis|washington|washington dc;anchorage|buffalo|honolulu|jacksonville|kansas city|milwaukee|oklahoma city|orlando|sacramento|salt lake city|tampa|tulsa;albuquerque|boise|des moines|el paso|oakland|omaha|san antonio|san jose|tucson;anaheim|bakersfield|fresno|long beach"],["Name a city in the United Kingdom.","Any city in the UK.","belfast|birmingham|bristol|cardiff|edinburgh|glasgow|leeds|liverpool|london|manchester|york;bath|brighton|cambridge|durham|newcastle|newcastle upon tyne|nottingham|oxford|portsmouth|sheffield|southampton|sunderland;aberdeen|coventry|derry|dundee|exeter|inverness|londonderry|newport|plymouth|reading|stirling|swansea;blackpool|canterbury|colchester|derby|hull|ipswich|leicester|norwich|preston|salisbury|stoke|winchester;bangor|bradford|chester|doncaster|huddersfield|lancaster|st andrews|stratford upon avon|wakefield;barnsley|gateshead|middlesbrough|rotherham"],["Name a lake.","Any named lake.","baikal|michigan|superior|victoria;como|crater lake|geneva|great slave|loch ness|tahoe|tanganyika|titicaca;derwentwater|erie|great bear|great salt lake|huron|ontario|ullswater|windermere;bled|constance|garda|loch awe|loch lomond|lucerne|maggiore|placid;balaton|ladoga|maracaibo|onega|vanern|vattern;atitlan|mead|nicaragua|powell"],["Name a city or town in Australia.","Any city or town, not only the capital.","adelaide|brisbane|melbourne|perth|sydney;cairns|canberra|darwin|geelong|gold coast|hobart|newcastle|townsville|wollongong;alice springs|ballarat|bendigo|toowoomba;launceston|mackay|rockhampton;bunbury|coffs harbour;port macquarie"],["Name a city or town in Canada.","Any city or town, not only the capital.","calgary|montreal|ottawa|toronto|vancouver;edmonton|halifax|hamilton|kitchener|quebec city|regina|saskatoon|st john s|winnipeg;kelowna|mississauga|quebec|thunder bay|windsor;charlottetown|fredericton|sudbury;whitehorse|yellowknife;red deer"],["Name a city or town in Brazil.","Any city or town, not only the capital.","brasilia|fortaleza|rio de janeiro|salvador|sao paulo;belem|belo horizonte|campinas|curitiba|goiania|manaus|porto alegre|recife|sao luis;florianopolis|joao pessoa|maceio|natal;campo grande|cuiaba|santos;joinville|niteroi;londrina"],["Name a city or town in India.","Any city or town, not only the capital.","bangalore|chennai|delhi|kolkata|mumbai;ahmedabad|hyderabad|indore|jaipur|kanpur|lucknow|nagpur|pune|surat;agra|bhopal|new delhi|patna|varanasi;amritsar|chandigarh|kochi;mysore|udaipur;jodhpur"],["Name a city or town in China.","Any city or town, not only the capital.","beijing|chengdu|guangzhou|shanghai|shenzhen;chongqing|dalian|hangzhou|nanjing|qingdao|suzhou|tianjin|wuhan|xian;harbin|hong kong|kunming|shenyang|xiamen;changsha|jinan|zhengzhou;fuzhou|nanning;guilin"],["Name a city or town in Mexico.","Any city or town, not only the capital.","cancun|guadalajara|mexico city|monterrey|tijuana;acapulco|leon|mazatlan|merida|oaxaca|puebla|queretaro|toluca|veracruz;chihuahua|culiacan|hermosillo|morelia;playa del carmen|puerto vallarta|san miguel de allende;cuernavaca|guanajuato;villahermosa"],["Name a city or town in Russia.","Any city or town, not only the capital.","kazan|moscow|novosibirsk|saint petersburg|yekaterinburg;chelyabinsk|krasnoyarsk|nizhny novgorod|omsk|perm|rostov on don|samara|ufa|voronezh;krasnodar|saratov|st petersburg|tyumen|volgograd;irkutsk|tomsk|vladivostok;kaliningrad|sochi;murmansk"],["Name a city or town in Egypt.","Any city or town, not only the capital.","alexandria|aswan|cairo|giza|luxor;faiyum|hurghada|ismailia|mansoura|port said|sharm el sheikh|suez|tanta|zagazig;asyut|damanhur|minya|sohag;beni suef|el arish|kafr el sheikh;edfu|marsa matruh;kom ombo"],["Name a city or town in South Africa.","Any city or town, not only the capital.","cape town|durban|johannesburg|port elizabeth|pretoria;bloemfontein|east london|kimberley|nelspruit|pietermaritzburg|polokwane|rustenburg|soweto|stellenbosch;george|knysna|mossel bay|oudtshoorn;mthatha|richards bay|upington;grahamstown|ladysmith;hermanus"],["Name a city or town in the Republic of Ireland.","Any city or town in the Republic, not only Dublin.","cork|dublin|galway|limerick|waterford;bray|carlow|drogheda|dundalk|ennis|kilkenny|navan|swords|tralee;athlone|mullingar|newbridge|portlaoise;letterkenny|sligo|wexford;arklow|clonmel;cobh"],["Name a city or town in Portugal.","Any city or town, not only the capital.","braga|coimbra|faro|lisbon|porto;aveiro|cascais|evora|funchal|guimaraes|leiria|setubal|sintra|viseu;almada|barcelos|lagos|portimao;nazare|obidos|tavira;peniche|viana do castelo;fafe"],["Name a city or town in Greece.","Any city or town, not only the capital.","athens|heraklion|larissa|patras|thessaloniki;alexandroupoli|chania|ioannina|kavala|lamia|rhodes|serres|trikala|volos;corfu|kalamata|kos|mykonos;nafplio|piraeus;elefsina|veria;drama"],["Name a city or town in Turkey.","Any city or town, not only the capital.","ankara|antalya|bursa|istanbul|izmir;adana|denizli|diyarbakir|eskisehir|gaziantep|kayseri|konya|mersin|samsun;erzurum|malatya|sanliurfa|trabzon;alanya|bodrum|fethiye;canakkale|edirne;kemer"],["Name a city or town in the Netherlands.","Any city or town, not only the capital.","amsterdam|eindhoven|hague|rotterdam|utrecht;almere|apeldoorn|arnhem|breda|enschede|groningen|haarlem|nijmegen|tilburg;amersfoort|den bosch|zaanstad|zwolle;delft|leiden|maastricht;alkmaar|deventer;dordrecht"],["Name a city or town in Switzerland.","Any city or town, not only the capital.","basel|bern|geneva|lausanne|zurich;biel|chur|fribourg|lucerne|lugano|neuchatel|st gallen|thun|winterthur;interlaken|montreux|schaffhausen|sion;davos|locarno|zermatt;vevey|yverdon;bellinzona"],["Name a city or town in Sweden.","Any city or town, not only the capital.","gothenburg|malmo|stockholm|uppsala|vasteras;boras|gavle|helsingborg|jonkoping|linkoping|lund|norrkoping|orebro|umea;karlstad|sodertalje|taby|vaxjo;halmstad|lulea|ostersund;sundsvall|trollhattan;kalmar"],["Name a city or town in Poland.","Any city or town, not only the capital.","krakow|lodz|poznan|warsaw|wroclaw;bialystok|bydgoszcz|czestochowa|gdansk|gdynia|katowice|lublin|radom|szczecin;gliwice|kielce|rzeszow|torun;bielsko biala|olsztyn|zabrze;bytom|zielona gora;opole"],["Name a capital city in North America.","A capital of a country or territory in North America.","havana|kingston|mexico city|ottawa|washington dc;belmopan|guatemala city|managua|nassau|panama city|port au prince|san jose|san salvador|santo domingo|tegucigalpa;basseterre|castries|kingstown|st george s;bridgetown|philipsburg|port of spain;oranjestad|willemstad;nuuk"],["Name a capital city in Oceania.","A capital of a country or territory in Oceania.","canberra|honiara|port moresby|suva|wellington;apia|funafuti|majuro|nuku alofa|pago pago|palikir|port vila|tarawa|yaren;alofi|avarua|noumea|papeete;hagatna|mata utu|ngerulmud;kingston;adamstown"],["Name a famous landmark.","A famous place or building.","big ben|eiffel tower|great wall of china|statue of liberty|taj mahal;brandenburg gate|christ the redeemer|colosseum|empire state building|golden gate bridge|notre dame|pyramids of giza|sagrada familia|sydney opera house|tower bridge;angkor wat|machu picchu|petra|stonehenge;acropolis|space needle|times square;burj khalifa|leaning tower of pisa;mount rushmore"],["Name a national park.","A protected park with a name.","grand canyon|kruger|serengeti|yellowstone|yosemite;acadia|banff|bryce canyon|death valley|everglades|glacier|great smoky mountains|joshua tree|rocky mountain|zion;jasper|kilimanjaro|plitvice lakes|torres del paine;daintree|fiordland|kakadu;galapagos|uluru kata tjuta;tikal"],["Name a waterfall.","A named waterfall.","angel falls|iguazu falls|niagara falls|victoria falls|yosemite falls;boyoma falls|dettifoss|dudhsagar falls|gullfoss|jog falls|kaieteur falls|khone falls|rhine falls|sutherland falls|tugela falls;ban gioc falls|huangguoshu falls|multnomah falls|plitvice falls;bridalveil falls|havasu falls|shoshone falls;staubbach falls|wailua falls;trummelbach falls"],["Name a beach or beach resort.","A named beach or beach resort.","bondi beach|copacabana|ipanema|miami beach|waikiki beach;blackpool|bournemouth|brighton|jumeirah|kuta|malibu|palm beach|patong|santa monica|venice beach;bondi|boracay|maya bay|nha trang|seven mile beach|waikiki;canggu|seminyak|tulum;sanya|varadero;bora bora"],["Name a canal.","A named canal.","corinth canal|erie canal|kiel canal|panama canal|suez canal;damse vaart|gota canal|grand canal|herengracht|jiangnan canal|manchester ship canal|rideau canal|volga don canal|welland canal|white sea canal;birmingham canal|caledonian canal|kennet and avon canal|leeds and liverpool canal;danube black sea canal|houston ship channel|sault ste marie canal;mittellandkanal|rhine main danube canal;albert canal"]],"c":[["Name a film that won Best Picture.","Any winner of the Academy Award for Best Picture.","godfather|titanic;braveheart|departed|forrest gump|gladiator|rocky;american beauty|everything everywhere all at once|lord of the rings the return of the king|moonlight|oppenheimer|parasite|silence of the lambs|slumdog millionaire;12 years a slave|ben hur|birdman|casablanca|gone with the wind|green book|lawrence of arabia|nomadland|shape of water|spotlight;a beautiful mind|amadeus|annie hall|artist|chariots of fire|chicago|crash|deer hunter|english patient|gandhi|hurt locker|no country for old men|out of africa|shakespeare in love;a man for all seasons|all the king s men|cavalcade|cimarron|coda|gigi|going my way|great ziegfeld|in the heat of the night|lost weekend|midnight cowboy|oliver|patton|tom jones"],["Name a film that won Best Animated Feature.","Any film that won the Oscar.","finding nemo|frozen|shrek|toy story 3|up;coco|incredibles|inside out|spirited away|wall e;rango|ratatouille|toy story 4|wallace and gromit|walle;big hero 6|brave|happy feet|zootopia|zootropolis;boy and the heron|encanto|soul|spider man into the spider verse;flow|guillermo del toro s pinocchio|pinocchio"],["Name a film that won Best International Feature.","Any film that won this Oscar.","cinema paradiso|life is beautiful|parasite;amour|crouching tiger|crouching tiger hidden dragon|sea inside;another round|mar adentro|roma|son of saul;all quiet on the western front|drive my car|great beauty|kolya;departures|i m still here|zone of interest;a separation|salesman"],["Name a film that won Best Visual Effects.","Any film that won this Oscar.","jurassic park|lord of the rings the return of the king|matrix|star wars|titanic;avatar|dune|gravity|inception|interstellar|lord of the rings;blade runner 2049|dune part two|ex machina|jungle book|king kong|pirates of the caribbean;1917|curious case of benjamin button|first man|hugo|life of pi|spider man 2;alien|e t|godzilla minus one|tenet|terminator 2;gladiator|independence day|who framed roger rabbit"],["Name a film with an Oscar-winning song.","Any film with a song that won the Oscar.","frozen|lion king|titanic;aladdin|beauty and the beast|bodyguard|little mermaid|selma;8 mile|a star is born|coco|la la land|spectre;dirty dancing|flashdance|pocahontas|skyfall|top gun;breakfast at tiffany s|philadelphia|way we were|wizard of oz;love story|pinocchio"],["Name a film that won Best Original Screenplay.","Any film that won this Oscar.","almost famous|eternal sunshine|good will hunting|lost in translation|pulp fiction;eternal sunshine of the spotless mind|get out|her|juno|little miss sunshine|parasite;birdman|king s speech|manchester by the sea|midnight in paris|promising young woman|spotlight;crash|django unchained|hurt locker|milk|piano|talk to her;annie hall|apartment|citizen kane|network;american beauty|chinatown|thelma and louise"],["Name a film that won Best Director.","Any film that won this Oscar.","forrest gump|schindler s list|titanic;artist|birdman|departed|gravity|king s speech|no country for old men|slumdog millionaire;braveheart|la la land|parasite|revenant|shape of water;everything everywhere all at once|nomadland|oppenheimer;lord of the rings the return of the king|saving private ryan;american beauty|hurt locker"],["Name a film that won Best Actor.","Any film that won this Oscar.","forrest gump|godfather|philadelphia;joker|oppenheimer|pianist|rain man|revenant|silence of the lambs|whale;capote|darkest hour|on the waterfront|raging bull;king s speech|milk|theory of everything;lincoln|there will be blood;last king of scotland|my left foot"],["Name a film that won Best Actress.","Any film that won this Oscar.","blind side|erin brockovich|la la land;black swan|everything everywhere all at once|monster s ball|nomadland|room|silence of the lambs|three billboards outside ebbing missouri;blue jasmine|iron lady|reader|still alice;boys don t cry|fargo|hours;eyes of tammy faye|poor things;monster|moonstruck"],["Name a film that won Best Adapted Screenplay.","Any film that won this Oscar.","forrest gump|godfather|schindler s list;12 years a slave|departed|lord of the rings the return of the king|no country for old men|silence of the lambs|slumdog millionaire|social network;call me by your name|imitation game|jojo rabbit|moonlight;american fiction|coda|women talking;argo|big short;brokeback mountain|precious"],["Name a film that won Best Original Score.","Any film that won this Oscar.","jaws|lion king|star wars;black panther|e t|finding nemo|la la land|lord of the rings the fellowship of the ring|titanic|up;dances with wolves|english patient|et|grand budapest hotel|out of africa;gravity|joker|soul;dune|life is beautiful;shape of water|social network"],["Name a film that won Best Cinematography.","Any film that won this Oscar.","avatar|lawrence of arabia|titanic;birdman|crouching tiger hidden dragon|gravity|la la land|revenant|saving private ryan|schindler s list;blade runner 2049|life of pi|roma|slumdog millionaire;1917|dune|mank;last emperor|legends of the fall;days of heaven|hugo"]]};;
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
  var PARTIAL_KEY = "quirk.partial.v1";

  var DATA = window.QUIRK;
  var QUESTIONS = [];
  var DIVE_NO = 1;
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
     repeated place subject. Each plain question appears once in every 15-day
     block, each place once in every 24-day block, each award once in every
     12-day block. The table is checked by test-bank.js; regenerate it if the
     bank changes. */
var ROTATION = [
  [35,52,54,56,24,8,1],
  [9,7,43,39,38,19,2],
  [53,44,4,45,40,18,0],
  [12,48,10,57,28,46,10],
  [8,11,50,36,32,20,5],
  [0,17,21,2,35,47,3],
  [31,25,3,38,39,43,9],
  [59,27,30,23,15,4,7],
  [33,47,51,24,33,7,4],
  [19,16,46,49,31,41,6],
  [37,32,29,6,37,5,8],
  [5,58,55,14,13,16,11],
  [1,41,42,20,26,42,1],
  [40,15,26,28,22,6,2],
  [34,22,18,13,27,2,0],
  [35,52,54,56,21,10,10],
  [9,7,43,39,14,0,5],
  [53,44,4,45,34,17,3],
  [12,48,10,57,36,45,9],
  [8,11,50,36,30,1,7],
  [0,17,21,2,25,9,4],
  [31,25,3,38,11,44,6],
  [59,27,30,23,29,23,8],
  [33,47,51,24,12,3,11],
  [19,16,46,49,24,8,1],
  [37,32,29,6,38,19,2],
  [5,58,55,14,40,18,0],
  [1,41,42,20,28,46,10],
  [40,15,26,28,32,20,5],
  [34,22,18,13,35,47,3],
  [35,52,54,56,39,43,9],
  [9,7,43,39,15,4,7],
  [53,44,4,45,33,7,4],
  [12,48,10,57,31,41,6],
  [8,11,50,36,37,5,8],
  [0,17,21,2,13,16,11],
  [31,25,3,38,26,42,1],
  [59,27,30,23,22,6,2],
  [33,47,51,24,27,2,0],
  [19,16,46,49,21,10,10],
  [37,32,29,6,14,0,5],
  [5,58,55,14,34,17,3],
  [1,41,42,20,36,45,9],
  [40,15,26,28,30,1,7],
  [34,22,18,13,25,9,4],
  [35,52,54,56,11,44,6],
  [9,7,43,39,29,23,8],
  [53,44,4,45,12,3,11],
  [12,48,10,57,24,8,1],
  [8,11,50,36,38,19,2],
  [0,17,21,2,40,18,0],
  [31,25,3,38,28,46,10],
  [59,27,30,23,32,20,5],
  [33,47,51,24,35,47,3],
  [19,16,46,49,39,43,9],
  [37,32,29,6,15,4,7],
  [5,58,55,14,33,7,4],
  [1,41,42,20,31,41,6],
  [40,15,26,28,37,5,8],
  [34,22,18,13,13,16,11],
  [35,52,54,56,26,42,1],
  [9,7,43,39,22,6,2],
  [53,44,4,45,27,2,0],
  [12,48,10,57,21,10,10],
  [8,11,50,36,14,0,5],
  [0,17,21,2,34,17,3],
  [31,25,3,38,36,45,9],
  [59,27,30,23,30,1,7],
  [33,47,51,24,25,9,4],
  [19,16,46,49,11,44,6],
  [37,32,29,6,29,23,8],
  [5,58,55,14,12,3,11],
  [1,41,42,20,24,8,1],
  [40,15,26,28,38,19,2],
  [34,22,18,13,40,18,0],
  [35,52,54,56,28,46,10],
  [9,7,43,39,32,20,5],
  [53,44,4,45,35,47,3],
  [12,48,10,57,39,43,9],
  [8,11,50,36,15,4,7],
  [0,17,21,2,33,7,4],
  [31,25,3,38,31,41,6],
  [59,27,30,23,37,5,8],
  [33,47,51,24,13,16,11],
  [19,16,46,49,26,42,1],
  [37,32,29,6,22,6,2],
  [5,58,55,14,27,2,0],
  [1,41,42,20,21,10,10],
  [40,15,26,28,14,0,5],
  [34,22,18,13,34,17,3],
  [35,52,54,56,36,45,9],
  [9,7,43,39,30,1,7],
  [53,44,4,45,25,9,4],
  [12,48,10,57,11,44,6],
  [8,11,50,36,29,23,8],
  [0,17,21,2,12,3,11],
  [31,25,3,38,24,8,1],
  [59,27,30,23,38,19,2],
  [33,47,51,24,40,18,0],
  [19,16,46,49,28,46,10],
  [37,32,29,6,32,20,5],
  [5,58,55,14,35,47,3],
  [1,41,42,20,39,43,9],
  [40,15,26,28,15,4,7],
  [34,22,18,13,33,7,4],
  [35,52,54,56,31,41,6],
  [9,7,43,39,37,5,8],
  [53,44,4,45,13,16,11],
  [12,48,10,57,26,42,1],
  [8,11,50,36,22,6,2],
  [0,17,21,2,27,2,0],
  [31,25,3,38,21,10,10],
  [59,27,30,23,14,0,5],
  [33,47,51,24,34,17,3],
  [19,16,46,49,36,45,9],
  [37,32,29,6,30,1,7],
  [5,58,55,14,25,9,4],
  [1,41,42,20,11,44,6],
  [40,15,26,28,29,23,8],
  [34,22,18,13,12,3,11],
]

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

  var run = { index: 0, points: 0, results: [], phase: "idle", tick: 0, timeout: 0, day: "", dive: 1, saved: false };
  var fuseEl = $("fuse");
  var fuseBlocks = [];
  var lastZone = "";
  var lastOn = -1;
  var lastHot = null;
  var countTimer = 0;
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
    var names = [[4500, "the rift"], [2500, "the crystal gallery"], [1000, "the dark zone"], [300, "the moss passage"], [0, "the entrance"]];
    for (var i = 0; i < names.length; i += 1) {
      if (depth >= names[i][0]) { return { name: names[i][1], note: "The cave art did not start." }; }
    }
    return { name: "the entrance", note: "The cave art did not start." };
  }

  function noteZone(depth) {
    var zone = zoneFor(depth);
    var label = $("zone-now");
    if (zone.name === lastZone) { return; }
    lastZone = zone.name;
    var narrow = false;
    try { narrow = window.matchMedia("(max-width: 360px)").matches; } catch (error) { narrow = false; }
    label.textContent = narrow ? zone.short : zone.name;
    label.classList.remove("pulse");
    void label.offsetWidth;
    label.classList.add("pulse");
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

  /* ---------- round ---------- */

  function start() {
    window.clearInterval(run.tick);
    window.clearTimeout(run.timeout);
    window.clearInterval(countTimer);
    window.clearTimeout(refuseTimer);
    setDay();
    run = { index: 0, points: 0, results: [], phase: "idle", tick: 0, timeout: 0, day: dayKey(), dive: DIVE_NO, saved: false };
    $("dive-label").textContent = "Dive #" + DIVE_NO;
    lastZone = "";
    if (window.Art) { window.Art.reset(); }
    show("dive");
    ask();
  }

  /* One clock: it only runs while the field is open. No separate preview time. */
  function ask() {
    var question = QUESTIONS[run.index];
    run.phase = "typing";
    savePartial();

    $("qcount").textContent = "Question " + (run.index + 1) + "/" + QUESTIONS.length;
    $("question").textContent = question.q;
    $("hint").textContent = question.hint || "";
    $("depth-now").textContent = metres(depthOf(run.points));
    noteZone(depthOf(run.points));
    $("answer").value = "";
    $("answer").disabled = false;
    $("btn-submit").disabled = false;
    $("btn-next").textContent = run.index === QUESTIONS.length - 1 ? "Surface" : "Descend";
    $("answer-form").classList.remove("hidden");
    $("reveal").classList.add("hidden");
    setFuse(1);
    if (window.Art) { window.Art.mood("idle"); }

    $("answer").focus();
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

  function submit() {
    if (run.phase !== "typing") { return; }
    var question = QUESTIONS[run.index];
    var raw = $("answer").value.trim();
    if (!raw) { return; }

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

    run.points += points;
    run.results.push({
      question: question.q,
      answer: answer,
      tier: hit ? hit.id : null,
      points: points
    });

    $("answer").disabled = true;
    $("btn-submit").disabled = true;
    $("answer-form").classList.add("hidden");
    $("reveal").classList.remove("hidden");
    $("hint").textContent = question.hint || "";

    var stamp = $("reveal-tier");
    stamp.className = "stamp";

    var line = $("reveal-line");

    if (hit) {
      stamp.classList.add(hit.tier.css);
      stamp.textContent = hit.tier.name + " · " + points + " pts · +" + metres(depthOf(points));
      line.textContent = "\u201c" + answer + "\u201d counts.";
      if (window.Art) {
        window.Art.descendTo(depthOf(run.points), 1600, function () {
          noteZone(depthOf(run.points));
          line.textContent = "\u201c" + answer + "\u201d counts. " + zoneFor(depthOf(run.points)).note;
        });
        window.Art.hit(hit.id === "quirk");
      } else {
        noteZone(depthOf(run.points));
        line.textContent = "\u201c" + answer + "\u201d counts. " + zoneFor(depthOf(run.points)).note;
      }
    } else {
      stamp.classList.add("tier-miss");
      stamp.textContent = reason === "timeout" ? "Out of time · 0 pts" : "No answer · 0 pts";
      $("reveal-line").textContent = reason === "timeout"
        ? "The clock ran out. You stay where you are."
        : "No answer given. You stay where you are.";
      if (window.Art) { window.Art.mood("sad"); }
    }

    $("depth-now").textContent = metres(depthOf(run.points));
    if (!hit) { noteZone(depthOf(run.points)); }
    $("btn-next").focus();
  }

  function next() {
    if (run.phase !== "reveal") { return; }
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
    var saved = saveRun({ date: run.day || dayKey(), at: Date.now(), dive: run.dive || DIVE_NO, points: run.points, depth: depth, results: run.results });
    run.saved = !!saved;
    loadedDay = dayKey();
    renderEnd(depth);
    if (!saved) {
      $("end-note").textContent = "Your result is not saved. Storage is blocked or full.";
    }
    show("end");
    if (window.Art) {
      window.Art.setDepth(depth);
      window.Art.mood(depth > 0 ? "cheer" : "sad");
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

  function countUp(target) {
    var el = $("end-depth");
    var steps = 12;
    var step = 0;
    window.clearInterval(countTimer);
    el.textContent = metres(0);
    countTimer = window.setInterval(function () {
      step += 1;
      var value = Math.round(target * step / steps);
      el.textContent = metres(value);
      if (step >= steps) { window.clearInterval(countTimer); }
    }, 60);
  }

  function renderEnd(depth) {
    var zone = zoneFor(depth);
    $("end-eyebrow").textContent = "Dive complete";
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

    $("end-note").textContent = "Next dive tomorrow. Same questions for everyone.";
  }

  function shareText() {
    var results = Array.isArray(run.results) ? run.results : [];
    var names = results.map(function (result) {
      var rank = rankOf(result);
      return rank ? rank.name : "Miss";
    }).join(" · ");
    return "QUIRK #" + (run.dive || DIVE_NO) + " — " + metres(depthOf(run.points)) + "\n" + names + "\nhttps://quir.k.vu";
  }

  function copyShare() {
    var text = shareText();
    var button = $("btn-share");

    function done(ok) {
      button.textContent = ok ? "Copied" : "Select and copy";
      window.setTimeout(function () { button.textContent = "Copy result"; }, 1600);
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

  function saveRun(value) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(value));
      return true;
    } catch (error) {
      return false;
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
    try {
      sessionStorage.setItem(PARTIAL_KEY, JSON.stringify({
        date: run.day || dayKey(), dive: run.dive || DIVE_NO,
        index: run.index, points: run.points, results: run.results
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

    var cave = $("cave");
    if (!window.Art) {
      cave.hidden = true;
      warn("The cave art did not start. You can still play.");
    } else {
      try {
        window.Art.init(cave);
      } catch (error) {
        window.Art = null;
        cave.hidden = true;
        warn("The cave art did not start. You can still play.");
      }
    }
    buildFuse();
    setDay();
    $("dive-label").textContent = "Dive #" + DIVE_NO;
    if ("serviceWorker" in navigator) {
      try {
        navigator.serviceWorker.addEventListener("controllerchange", applyUpdate);
      } catch (error) { /* keep the game */ }
    }

    var saved = loadRun();
    if (saved) {
      run.phase = "done";
      run.saved = true;
      clearPartial();
      run.points = saved.points;
      run.results = saved.results || [];
      renderEnd(saved.depth);
      $("end-eyebrow").textContent = "Today's dive is done";
      $("dive-label").textContent = "Dive #" + (saved.dive || DIVE_NO);
      show("end");
      if (window.Art) { window.Art.setDepth(saved.depth); }
      var registered = registerWorker();
      if (registered && registered.then) {
        registered.then(checkForUpdate, function () {});
      }
    } else {
      var partial = loadPartial();
      if (partial) {
        run.index = partial.index;
        run.points = partial.points;
        run.results = partial.results;
        run.day = partial.date;
        run.dive = partial.dive;
        run.phase = "idle";
        run.saved = false;
        $("dive-label").textContent = "Dive #" + (partial.dive || DIVE_NO);
        show("dive");
        if (window.Art) { window.Art.setDepth(depthOf(run.points)); }
        ask();
      } else {
        show("start");
        if (window.Art) { window.Art.reset(); }
        checkForUpdate();
      }
    }

    button.textContent = "Begin descent";
    button.disabled = false;
    $("btn-start").addEventListener("click", start);
    $("btn-next").addEventListener("click", next);
    $("btn-share").addEventListener("click", copyShare);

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