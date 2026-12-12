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
    { at: 0, name: "the entrance", note: "Daylight is still behind you.", bg: "#1c1610", far: "#332a1c", mid: "#2a2115", near: "#0f0b06", glow: "#ffd489" },
    { at: 300, name: "the moss passage", note: "Damp stone and green light.", bg: "#14190f", far: "#2a3820", mid: "#22301a", near: "#0a0f07", glow: "#b8e07a" },
    { at: 1000, name: "the dark zone", note: "No daylight reaches here.", bg: "#0e0d15", far: "#1d1e33", mid: "#161728", near: "#07070d", glow: "#8fb8e8" },
    { at: 2500, name: "the crystal gallery", note: "The walls glitter as you pass.", bg: "#120e24", far: "#241b44", mid: "#1a1434", near: "#080514", glow: "#c39bff" },
    { at: 4500, name: "the rift", note: "The rock opens up under you.", bg: "#160c08", far: "#2a1610", mid: "#1e0f0a", near: "#080302", glow: "#ff8a5c" }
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

    if (index >= 3) {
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
    zoneAt: zoneFor
  };
})();
} catch (error) {
  window.Art = null;
}
/* QUIRK question bank. Three pools: plain (a), place (b), award (c).
   Every question accepts answers in all six tiers, so it can score at any depth. */
window.QUIRK = {
  pools: {
    a: [
      { q: "Name a metal.", hint: "Any element from the periodic table will do.", answers: {
        "iron": "grit",
        "aluminium": "shale",
        "aluminum": "shale",
        "copper": "shale",
        "gold": "shale",
        "silver": "quartz",
        "tin": "quartz",
        "lead": "quartz",
        "zinc": "quartz",
        "nickel": "quartz",
        "steel": "quartz",
        "bronze": "quartz",
        "brass": "quartz",
        "mercury": "quartz",
        "calcium": "quartz",
        "sodium": "quartz",
        "titanium": "silver",
        "platinum": "silver",
        "uranium": "silver",
        "lithium": "silver",
        "potassium": "silver",
        "magnesium": "silver",
        "chromium": "silver",
        "cobalt": "silver",
        "manganese": "silver",
        "tungsten": "gold",
        "bismuth": "gold",
        "antimony": "gold",
        "osmium": "gold",
        "iridium": "gold",
        "palladium": "gold",
        "vanadium": "gold",
        "zirconium": "gold",
        "gallium": "gold",
        "germanium": "gold",
        "cadmium": "gold",
        "arsenic": "gold",
        "rhodium": "quirk",
        "molybdenum": "quirk",
        "tantalum": "quirk",
        "niobium": "quirk",
        "indium": "quirk",
        "neodymium": "quirk",
        "gadolinium": "quirk",
        "dysprosium": "quirk",
        "scandium": "quirk",
        "yttrium": "quirk",
        "tellurium": "quirk",
        "rhenium": "quirk",
        "hafnium": "quirk",
      } },
      { q: "Name a board game.", hint: "A game played on a board, not on a screen.", answers: {
        "chess": "grit",
        "monopoly": "grit",
        "scrabble": "shale",
        "cluedo": "shale",
        "clue": "shale",
        "checkers": "shale",
        "draughts": "shale",
        "snakesandladders": "shale",
        "snakes and ladders": "shale",
        "sorry": "shale",
        "ludo": "shale",
        "risk": "shale",
        "backgammon": "quartz",
        "go": "quartz",
        "mahjong": "quartz",
        "othello": "quartz",
        "reversi": "quartz",
        "catan": "quartz",
        "settlers of catan": "quartz",
        "ticket to ride": "quartz",
        "splendor": "quartz",
        "parcheesi": "quartz",
        "carrom": "quartz",
        "blokus": "quartz",
        "dominion": "quartz",
        "pandemic": "silver",
        "azul": "silver",
        "wingspan": "silver",
        "scythe": "silver",
        "dixit": "silver",
        "hanabi": "silver",
        "power grid": "silver",
        "puerto rico": "silver",
        "carcassonne": "silver",
        "agricola": "silver",
        "7 wonders": "silver",
        "gloomhaven": "gold",
        "spirit island": "gold",
        "brass birmingham": "gold",
        "terraforming mars": "gold",
        "everdell": "gold",
        "root": "gold",
        "twilight struggle": "gold",
        "cascadia": "gold",
        "twilight imperium": "quirk",
        "nine men s morris": "quirk",
        "nine mens morris": "quirk",
        "senet": "quirk",
        "tigris and euphrates": "quirk",
        "dominant species": "quirk",
        "ark nova": "quirk",
        "through the ages": "quirk",
        "war of the ring": "quirk",
        "here i stand": "quirk",
        "die macher": "quirk",
        "food chain magnate": "quirk",
        "roads and boats": "quirk",
      } },
      { q: "Name a fruit.", hint: "Any fruit, from the common to the strange.", answers: {
        "apple": "grit",
        "banana": "grit",
        "orange": "grit",
        "grape": "shale",
        "strawberry": "shale",
        "mango": "shale",
        "watermelon": "shale",
        "pear": "shale",
        "peach": "shale",
        "pineapple": "quartz",
        "cherry": "quartz",
        "lemon": "quartz",
        "lime": "quartz",
        "kiwi": "quartz",
        "plum": "quartz",
        "blueberry": "quartz",
        "raspberry": "quartz",
        "coconut": "quartz",
        "grapefruit": "quartz",
        "pomegranate": "silver",
        "papaya": "silver",
        "apricot": "silver",
        "fig": "silver",
        "avocado": "silver",
        "melon": "silver",
        "cranberry": "silver",
        "nectarine": "silver",
        "blackberry": "silver",
        "berry": "silver",
        "berries": "silver",
        "guava": "gold",
        "lychee": "gold",
        "passion fruit": "gold",
        "dragon fruit": "gold",
        "persimmon": "gold",
        "quince": "gold",
        "starfruit": "gold",
        "tamarind": "gold",
        "plantain": "gold",
        "custard apple": "gold",
        "rambutan": "quirk",
        "mangosteen": "quirk",
        "durian": "quirk",
        "jackfruit": "quirk",
        "cherimoya": "quirk",
        "salak": "quirk",
        "longan": "quirk",
        "sapodilla": "quirk",
        "breadfruit": "quirk",
        "african horned melon": "quirk",
      } },
      { q: "Name a musical instrument.", hint: "Anything played to make music.", answers: {
        "guitar": "grit",
        "piano": "grit",
        "drums": "grit",
        "violin": "shale",
        "flute": "shale",
        "trumpet": "shale",
        "saxophone": "shale",
        "cello": "shale",
        "bass": "shale",
        "clarinet": "quartz",
        "trombone": "quartz",
        "tuba": "quartz",
        "harp": "quartz",
        "banjo": "quartz",
        "ukulele": "quartz",
        "harmonica": "quartz",
        "viola": "quartz",
        "oboe": "quartz",
        "bassoon": "quartz",
        "accordion": "silver",
        "mandolin": "silver",
        "sitar": "silver",
        "bagpipes": "silver",
        "xylophone": "silver",
        "marimba": "silver",
        "french horn": "silver",
        "recorder": "silver",
        "organ": "silver",
        "harpsichord": "silver",
        "theremin": "gold",
        "didgeridoo": "gold",
        "bouzouki": "gold",
        "kalimba": "gold",
        "duduk": "gold",
        "erhu": "gold",
        "shamisen": "gold",
        "balalaika": "gold",
        "concertina": "gold",
        "lute": "gold",
        "glass harmonica": "quirk",
        "ondes martenot": "quirk",
        "hurdy gurdy": "quirk",
        "kora": "quirk",
        "berimbau": "quirk",
        "mbira": "quirk",
        "waterphone": "quirk",
        "dulcimer": "quirk",
        "clavichord": "quirk",
        "jaw harp": "quirk",
      } },
      { q: "Name a vegetable.", hint: "Any vegetable, raw or cooked.", answers: {
        "carrot": "grit",
        "onion": "grit",
        "potato": "grit",
        "tomato": "grit",
        "lettuce": "grit",
        "broccoli": "grit",
        "cabbage": "shale",
        "spinach": "shale",
        "cucumber": "shale",
        "pepper": "shale",
        "pea": "shale",
        "bean": "shale",
        "corn": "shale",
        "mushroom": "shale",
        "pumpkin": "quartz",
        "celery": "quartz",
        "beetroot": "quartz",
        "radish": "quartz",
        "turnip": "quartz",
        "cauliflower": "quartz",
        "zucchini": "quartz",
        "courgette": "quartz",
        "eggplant": "silver",
        "aubergine": "silver",
        "capsicum": "silver",
        "bell pepper": "silver",
        "asparagus": "silver",
        "artichoke": "silver",
        "leek": "silver",
        "garlic": "silver",
        "ginger": "gold",
        "sweet potato": "gold",
        "kale": "gold",
        "sprouts": "gold",
        "brussels sprouts": "gold",
        "okra": "gold",
        "parsnip": "quirk",
        "butternut squash": "quirk",
        "kohlrabi": "quirk",
        "romanesco": "quirk",
      } },
      { q: "Name a dog breed.", hint: "A breed, not a dog's name.", answers: {
        "labrador": "grit",
        "poodle": "grit",
        "german shepherd": "grit",
        "bulldog": "grit",
        "beagle": "grit",
        "pug": "grit",
        "husky": "grit",
        "chihuahua": "shale",
        "dalmatian": "shale",
        "boxer": "shale",
        "golden retriever": "shale",
        "rottweiler": "shale",
        "dachshund": "shale",
        "shih tzu": "shale",
        "great dane": "shale",
        "border collie": "shale",
        "cocker spaniel": "quartz",
        "terrier": "quartz",
        "collie": "quartz",
        "corgi": "quartz",
        "pomeranian": "quartz",
        "mastiff": "quartz",
        "doberman": "quartz",
        "french bulldog": "quartz",
        "pit bull": "quartz",
        "greyhound": "silver",
        "bichon frise": "silver",
        "akita": "silver",
        "springer spaniel": "silver",
        "staffordshire bull terrier": "silver",
        "staffy": "silver",
        "cavalier": "silver",
        "shar pei": "silver",
        "weimaraner": "silver",
        "vizsla": "gold",
        "newfoundland": "gold",
        "st bernard": "gold",
        "saint bernard": "gold",
        "bernese mountain dog": "gold",
        "shiba inu": "gold",
        "samoyed": "gold",
        "maltese": "quirk",
        "papillon": "quirk",
        "saluki": "quirk",
        "komondor": "quirk",
      } },
      { q: "Name a flower.", hint: "Any flower you know by name.", answers: {
        "rose": "grit",
        "tulip": "grit",
        "daisy": "grit",
        "sunflower": "grit",
        "lily": "grit",
        "orchid": "grit",
        "lavender": "shale",
        "poppy": "shale",
        "peony": "shale",
        "iris": "shale",
        "carnation": "shale",
        "chrysanthemum": "shale",
        "violet": "shale",
        "dahlia": "shale",
        "hyacinth": "quartz",
        "daffodil": "quartz",
        "bluebell": "quartz",
        "snowdrop": "quartz",
        "marigold": "quartz",
        "geranium": "quartz",
        "freesia": "quartz",
        "foxglove": "quartz",
        "magnolia": "silver",
        "lotus": "silver",
        "jasmine": "silver",
        "lilac": "silver",
        "pansy": "silver",
        "primrose": "silver",
        "begonia": "silver",
        "petunia": "silver",
        "azalea": "gold",
        "camellia": "gold",
        "clematis": "gold",
        "baby s breath": "gold",
        "babys breath": "gold",
        "sweet pea": "gold",
        "forget me not": "quirk",
        "lily of the valley": "quirk",
        "protea": "quirk",
        "corpse flower": "quirk",
      } },
      { q: "Name a tree.", hint: "Any kind of tree.", answers: {
        "oak": "grit",
        "pine": "grit",
        "maple": "grit",
        "birch": "grit",
        "willow": "grit",
        "cedar": "grit",
        "palm": "grit",
        "redwood": "grit",
        "elm": "shale",
        "ash": "shale",
        "beech": "shale",
        "spruce": "shale",
        "fir": "shale",
        "apple": "shale",
        "cherry": "shale",
        "olive": "shale",
        "fig": "shale",
        "poplar": "shale",
        "sycamore": "quartz",
        "chestnut": "quartz",
        "walnut": "quartz",
        "cypress": "quartz",
        "lemon": "quartz",
        "orange": "quartz",
        "pear": "quartz",
        "plum": "quartz",
        "peach": "quartz",
        "coconut": "quartz",
        "banana": "silver",
        "magnolia": "silver",
        "eucalyptus": "silver",
        "acacia": "silver",
        "mangrove": "silver",
        "teak": "silver",
        "mahogany": "silver",
        "larch": "silver",
        "juniper": "silver",
        "rowan": "silver",
        "alder": "gold",
        "hawthorn": "gold",
        "holly": "gold",
        "apple tree": "gold",
        "cherry tree": "gold",
        "olive tree": "gold",
        "fig tree": "gold",
        "baobab": "quirk",
        "sequoia": "quirk",
        "ginkgo": "quirk",
        "banyan": "quirk",
      } },
      { q: "Name a bird.", hint: "Any bird, common or not.", answers: {
        "pigeon": "grit",
        "sparrow": "grit",
        "robin": "grit",
        "eagle": "grit",
        "owl": "grit",
        "parrot": "grit",
        "penguin": "grit",
        "flamingo": "shale",
        "chicken": "shale",
        "turkey": "shale",
        "peacock": "shale",
        "hummingbird": "shale",
        "crow": "shale",
        "duck": "shale",
        "swan": "shale",
        "goose": "shale",
        "seagull": "quartz",
        "hawk": "quartz",
        "falcon": "quartz",
        "vulture": "quartz",
        "ostrich": "quartz",
        "emu": "quartz",
        "woodpecker": "quartz",
        "magpie": "quartz",
        "starling": "quartz",
        "kingfisher": "silver",
        "heron": "silver",
        "pelican": "silver",
        "stork": "silver",
        "crane": "silver",
        "budgie": "silver",
        "canary": "silver",
        "dove": "silver",
        "raven": "silver",
        "jay": "gold",
        "finch": "gold",
        "wren": "gold",
        "swallow": "gold",
        "cuckoo": "gold",
        "pheasant": "gold",
        "kiwi": "gold",
        "toucan": "quirk",
        "cockatoo": "quirk",
        "macaw": "quirk",
        "puffin": "quirk",
      } },
      { q: "Name a sport.", hint: "A sport people play or watch.", answers: {
        "football": "grit",
        "basketball": "grit",
        "tennis": "grit",
        "cricket": "grit",
        "golf": "grit",
        "rugby": "grit",
        "hockey": "grit",
        "volleyball": "grit",
        "badminton": "shale",
        "table tennis": "shale",
        "baseball": "shale",
        "swimming": "shale",
        "boxing": "shale",
        "running": "shale",
        "cycling": "shale",
        "skiing": "shale",
        "snowboarding": "quartz",
        "surfing": "quartz",
        "skating": "quartz",
        "gymnastics": "quartz",
        "wrestling": "quartz",
        "judo": "quartz",
        "karate": "quartz",
        "archery": "quartz",
        "sailing": "silver",
        "rowing": "silver",
        "climbing": "silver",
        "squash": "silver",
        "handball": "silver",
        "polo": "silver",
        "darts": "silver",
        "snooker": "silver",
        "bowling": "gold",
        "netball": "gold",
        "lacrosse": "gold",
        "skateboarding": "gold",
        "billiards": "gold",
        "pool": "gold",
        "rounders": "quirk",
        "curling": "quirk",
        "fencing": "quirk",
        "taekwondo": "quirk",
      } },
      { q: "Name a car brand.", hint: "A maker of cars.", answers: {
        "toyota": "grit",
        "ford": "grit",
        "honda": "grit",
        "volkswagen": "grit",
        "bmw": "grit",
        "mercedes": "grit",
        "audi": "grit",
        "nissan": "grit",
        "porsche": "grit",
        "ferrari": "shale",
        "tesla": "shale",
        "hyundai": "shale",
        "volvo": "shale",
        "kia": "shale",
        "mazda": "shale",
        "subaru": "shale",
        "chevrolet": "shale",
        "dodge": "shale",
        "chrysler": "shale",
        "jeep": "shale",
        "renault": "quartz",
        "peugeot": "quartz",
        "citroen": "quartz",
        "fiat": "quartz",
        "alfa romeo": "quartz",
        "jaguar": "quartz",
        "land rover": "quartz",
        "mini": "quartz",
        "bentley": "quartz",
        "rolls royce": "quartz",
        "lamborghini": "quartz",
        "maserati": "silver",
        "aston martin": "silver",
        "mclaren": "silver",
        "skoda": "silver",
        "seat": "silver",
        "opel": "silver",
        "suzuki": "silver",
        "mitsubishi": "silver",
        "lexus": "silver",
        "cadillac": "silver",
        "buick": "silver",
        "byd": "gold",
        "dacia": "gold",
        "saab": "gold",
        "daewoo": "gold",
        "lada": "gold",
        "holden": "gold",
        "bugatti": "gold",
        "lotus": "gold",
        "koenigsegg": "quirk",
        "pagani": "quirk",
        "rivian": "quirk",
        "polestar": "quirk",
      } },
      { q: "Name a colour.", hint: "Any colour with a name.", answers: {
        "red": "grit",
        "blue": "grit",
        "green": "grit",
        "yellow": "grit",
        "purple": "grit",
        "orange": "grit",
        "pink": "grit",
        "brown": "grit",
        "black": "grit",
        "white": "shale",
        "grey": "shale",
        "gray": "shale",
        "turquoise": "shale",
        "violet": "shale",
        "indigo": "shale",
        "cyan": "shale",
        "teal": "shale",
        "gold": "shale",
        "silver": "quartz",
        "bronze": "quartz",
        "magenta": "quartz",
        "maroon": "quartz",
        "beige": "quartz",
        "cream": "quartz",
        "navy": "quartz",
        "olive": "quartz",
        "lime": "quartz",
        "coral": "silver",
        "salmon": "silver",
        "peach": "silver",
        "lavender": "silver",
        "lilac": "silver",
        "crimson": "silver",
        "scarlet": "silver",
        "amber": "silver",
        "aqua": "silver",
        "mint": "gold",
        "mauve": "gold",
        "plum": "gold",
        "tan": "gold",
        "ivory": "gold",
        "charcoal": "gold",
        "copper": "gold",
        "rose": "quirk",
        "burgundy": "quirk",
        "chartreuse": "quirk",
        "vermilion": "quirk",
      } },
      { q: "Name a gemstone.", hint: "A stone used in jewellery.", answers: {
        "diamond": "grit",
        "ruby": "grit",
        "emerald": "grit",
        "sapphire": "shale",
        "pearl": "shale",
        "opal": "shale",
        "topaz": "shale",
        "amethyst": "shale",
        "jade": "shale",
        "turquoise": "quartz",
        "garnet": "quartz",
        "aquamarine": "quartz",
        "onyx": "quartz",
        "citrine": "quartz",
        "moonstone": "quartz",
        "tourmaline": "silver",
        "lapis lazuli": "silver",
        "malachite": "silver",
        "obsidian": "silver",
        "amber": "silver",
        "coral": "silver",
        "agate": "gold",
        "quartz": "gold",
        "tanzanite": "gold",
        "alexandrite": "gold",
        "peridot": "quirk",
        "labradorite": "quirk",
        "spinel": "quirk",
      } },
      { q: "Name a dance.", hint: "A dance people do.", answers: {
        "waltz": "grit",
        "salsa": "grit",
        "tango": "grit",
        "ballet": "grit",
        "hip hop": "grit",
        "foxtrot": "shale",
        "samba": "shale",
        "rumba": "shale",
        "flamenco": "shale",
        "swing": "shale",
        "bolero": "shale",
        "mambo": "shale",
        "cha cha": "quartz",
        "jive": "quartz",
        "quickstep": "quartz",
        "polka": "quartz",
        "tap": "quartz",
        "jazz": "quartz",
        "contemporary": "quartz",
        "breakdance": "silver",
        "moonwalk": "silver",
        "conga": "silver",
        "twist": "silver",
        "macarena": "silver",
        "square dance": "silver",
        "line dance": "silver",
        "disco": "gold",
        "bachata": "gold",
        "merengue": "gold",
        "ballroom": "gold",
        "street dance": "gold",
        "capoeira": "quirk",
        "kathak": "quirk",
        "bharatanatyam": "quirk",
      } },
      { q: "Name a pizza topping.", hint: "Something that goes on a pizza.", answers: {
        "cheese": "grit",
        "pepperoni": "grit",
        "mushroom": "grit",
        "ham": "grit",
        "pineapple": "grit",
        "olives": "shale",
        "onion": "shale",
        "pepper": "shale",
        "anchovy": "shale",
        "artichoke": "shale",
        "sausage": "shale",
        "bacon": "shale",
        "peppers": "quartz",
        "bell pepper": "quartz",
        "capsicum": "quartz",
        "chili": "quartz",
        "chicken": "quartz",
        "beef": "quartz",
        "salami": "quartz",
        "tomato": "silver",
        "spinach": "silver",
        "basil": "silver",
        "garlic": "silver",
        "jalapeno": "silver",
        "chilli": "silver",
        "corn": "silver",
        "tuna": "gold",
        "egg": "gold",
        "feta": "gold",
        "parmesan": "gold",
        "mozzarella": "gold",
        "rocket": "quirk",
        "arugula": "quirk",
        "prosciutto": "quirk",
        "truffle": "quirk",
      } },
      { q: "Name an ice cream flavour.", hint: "A flavour you can buy.", answers: {
        "vanilla": "grit",
        "chocolate": "grit",
        "strawberry": "grit",
        "mint": "grit",
        "mango": "shale",
        "coffee": "shale",
        "pistachio": "shale",
        "caramel": "shale",
        "banana": "shale",
        "raspberry": "shale",
        "blueberry": "shale",
        "lemon": "quartz",
        "coconut": "quartz",
        "cookie dough": "quartz",
        "cookies and cream": "quartz",
        "bubblegum": "quartz",
        "cotton candy": "quartz",
        "peanut butter": "quartz",
        "hazelnut": "silver",
        "almond": "silver",
        "cherry": "silver",
        "peach": "silver",
        "passion fruit": "silver",
        "salted caramel": "silver",
        "tiramisu": "silver",
        "chocolate chip": "gold",
        "mint choc chip": "gold",
        "neapolitan": "gold",
        "rum raisin": "gold",
        "matcha": "gold",
        "lavender": "quirk",
        "black sesame": "quirk",
        "stracciatella": "quirk",
      } },
      { q: "Name a school subject.", hint: "A subject taught at school.", answers: {
        "maths": "grit",
        "math": "grit",
        "english": "grit",
        "science": "grit",
        "history": "grit",
        "geography": "grit",
        "art": "grit",
        "physics": "grit",
        "chemistry": "shale",
        "biology": "shale",
        "music": "shale",
        "drama": "shale",
        "pe": "shale",
        "physical education": "shale",
        "computing": "shale",
        "ict": "shale",
        "french": "quartz",
        "spanish": "quartz",
        "literature": "quartz",
        "social studies": "quartz",
        "civics": "quartz",
        "german": "quartz",
        "latin": "quartz",
        "religious studies": "quartz",
        "philosophy": "silver",
        "economics": "silver",
        "business studies": "silver",
        "accounting": "silver",
        "design technology": "silver",
        "cooking": "silver",
        "statistics": "silver",
        "calculus": "silver",
        "health": "gold",
        "reading": "gold",
        "writing": "gold",
        "spelling": "gold",
        "handwriting": "gold",
        "sociology": "gold",
        "psychology": "quirk",
        "home economics": "quirk",
        "woodwork": "quirk",
        "metalwork": "quirk",
      } },
      { q: "Name a kitchen utensil.", hint: "A tool used in the kitchen.", answers: {
        "spoon": "grit",
        "knife": "grit",
        "fork": "grit",
        "spatula": "grit",
        "whisk": "grit",
        "ladle": "grit",
        "pot": "grit",
        "pan": "grit",
        "bowl": "shale",
        "grater": "shale",
        "peeler": "shale",
        "colander": "shale",
        "frying pan": "shale",
        "saucepan": "shale",
        "wok": "shale",
        "mortar": "shale",
        "pestle": "shale",
        "tongs": "shale",
        "scissors": "quartz",
        "chopping board": "quartz",
        "plate": "quartz",
        "jug": "quartz",
        "tray": "quartz",
        "baking tray": "quartz",
        "mixing bowl": "quartz",
        "chopsticks": "quartz",
        "rolling pin": "quartz",
        "sieve": "quartz",
        "strainer": "silver",
        "funnel": "silver",
        "measuring cup": "silver",
        "scales": "silver",
        "thermometer": "silver",
        "corkscrew": "silver",
        "bottle opener": "silver",
        "can opener": "silver",
        "garlic press": "silver",
        "potato masher": "silver",
        "slotted spoon": "gold",
        "wooden spoon": "gold",
        "pastry brush": "gold",
        "juicer": "gold",
        "zester": "gold",
        "cleaver": "gold",
        "cup": "gold",
        "mug": "quirk",
        "kitchen scissors": "quirk",
        "mandoline": "quirk",
        "mezzaluna": "quirk",
      } },
      { q: "Name a tool.", hint: "A tool for making or fixing.", answers: {
        "hammer": "grit",
        "screwdriver": "grit",
        "drill": "grit",
        "saw": "grit",
        "wrench": "grit",
        "pliers": "grit",
        "chisel": "grit",
        "level": "grit",
        "sander": "shale",
        "crowbar": "shale",
        "spanner": "shale",
        "socket": "shale",
        "ratchet": "shale",
        "file": "shale",
        "plane": "shale",
        "vice": "shale",
        "clamp": "shale",
        "axe": "quartz",
        "hatchet": "quartz",
        "shovel": "quartz",
        "spade": "quartz",
        "rake": "quartz",
        "hoe": "quartz",
        "trowel": "quartz",
        "pickaxe": "quartz",
        "mallet": "quartz",
        "punch": "silver",
        "awl": "silver",
        "bolt cutter": "silver",
        "hacksaw": "silver",
        "jigsaw": "silver",
        "chainsaw": "silver",
        "nail gun": "silver",
        "staple gun": "silver",
        "tape measure": "silver",
        "square": "gold",
        "sledgehammer": "gold",
        "pick": "gold",
        "secateurs": "gold",
        "utility knife": "gold",
        "box cutter": "gold",
        "stanley knife": "gold",
        "soldering iron": "quirk",
        "multimeter": "quirk",
        "router": "quirk",
        "auger": "quirk",
      } },
      { q: "Name an insect.", hint: "A small creature with six legs.", answers: {
        "ant": "grit",
        "bee": "grit",
        "butterfly": "grit",
        "mosquito": "grit",
        "beetle": "grit",
        "fly": "grit",
        "moth": "shale",
        "ladybird": "shale",
        "ladybug": "shale",
        "dragonfly": "shale",
        "grasshopper": "shale",
        "cicada": "shale",
        "mantis": "shale",
        "wasp": "quartz",
        "caterpillar": "quartz",
        "hornet": "quartz",
        "termite": "quartz",
        "cockroach": "quartz",
        "cricket": "quartz",
        "earwig": "quartz",
        "aphid": "silver",
        "flea": "silver",
        "louse": "silver",
        "tick": "silver",
        "mite": "silver",
        "firefly": "silver",
        "glowworm": "silver",
        "bumblebee": "gold",
        "hoverfly": "gold",
        "weevil": "gold",
        "locust": "gold",
        "mayfly": "gold",
        "silverfish": "gold",
        "centipede": "quirk",
        "millipede": "quirk",
        "dung beetle": "quirk",
        "stag beetle": "quirk",
      } },
      { q: "Name a sea creature.", hint: "An animal that lives in the sea.", answers: {
        "fish": "grit",
        "shark": "grit",
        "whale": "grit",
        "dolphin": "grit",
        "octopus": "grit",
        "crab": "grit",
        "jellyfish": "grit",
        "turtle": "shale",
        "seahorse": "shale",
        "squid": "shale",
        "narwhal": "shale",
        "manta ray": "shale",
        "stingray": "shale",
        "lobster": "shale",
        "prawn": "shale",
        "shrimp": "shale",
        "starfish": "shale",
        "sea urchin": "quartz",
        "clam": "quartz",
        "oyster": "quartz",
        "mussel": "quartz",
        "scallop": "quartz",
        "seal": "quartz",
        "walrus": "quartz",
        "otter": "quartz",
        "eel": "quartz",
        "cod": "quartz",
        "salmon": "silver",
        "tuna": "silver",
        "clownfish": "silver",
        "angelfish": "silver",
        "swordfish": "silver",
        "marlin": "silver",
        "barracuda": "silver",
        "pufferfish": "silver",
        "cuttlefish": "silver",
        "sea lion": "silver",
        "orca": "gold",
        "killer whale": "gold",
        "great white": "gold",
        "hammerhead": "gold",
        "humpback": "gold",
        "blue whale": "gold",
        "manatee": "gold",
        "moray": "quirk",
        "goldfish": "quirk",
        "nautilus": "quirk",
        "anemone": "quirk",
      } },
      { q: "Name a language.", hint: "A language people speak.", answers: {
        "english": "grit",
        "spanish": "grit",
        "french": "grit",
        "german": "grit",
        "italian": "grit",
        "portuguese": "grit",
        "mandarin": "grit",
        "japanese": "grit",
        "arabic": "grit",
        "russian": "grit",
        "cantonese": "grit",
        "korean": "grit",
        "hindi": "grit",
        "urdu": "grit",
        "bengali": "shale",
        "punjabi": "shale",
        "tamil": "shale",
        "telugu": "shale",
        "malay": "shale",
        "indonesian": "shale",
        "thai": "shale",
        "vietnamese": "shale",
        "turkish": "shale",
        "persian": "shale",
        "farsi": "shale",
        "hebrew": "shale",
        "greek": "shale",
        "latin": "quartz",
        "dutch": "quartz",
        "swedish": "quartz",
        "norwegian": "quartz",
        "danish": "quartz",
        "finnish": "quartz",
        "polish": "quartz",
        "czech": "quartz",
        "hungarian": "quartz",
        "romanian": "quartz",
        "ukrainian": "quartz",
        "welsh": "quartz",
        "irish": "quartz",
        "gaelic": "silver",
        "catalan": "silver",
        "afrikaans": "silver",
        "tagalog": "silver",
        "marathi": "silver",
        "gujarati": "silver",
        "kannada": "silver",
        "malayalam": "silver",
        "sinhala": "silver",
        "burmese": "silver",
        "khmer": "silver",
        "mongolian": "silver",
        "kazakh": "silver",
        "swahili": "gold",
        "esperanto": "gold",
        "basque": "gold",
        "zulu": "gold",
        "xhosa": "gold",
        "amharic": "gold",
        "somali": "gold",
        "yoruba": "gold",
        "igbo": "gold",
        "hausa": "gold",
        "pashto": "quirk",
        "kurdish": "quirk",
        "yiddish": "quirk",
        "sign language": "quirk",
      } },
      { q: "Name a soft drink.", hint: "A fizzy or sweet drink.", answers: {
        "coke": "grit",
        "coca cola": "grit",
        "pepsi": "grit",
        "sprite": "grit",
        "fanta": "grit",
        "dr pepper": "grit",
        "7 up": "shale",
        "7up": "shale",
        "ginger ale": "shale",
        "root beer": "shale",
        "tonic water": "shale",
        "cream soda": "shale",
        "lemonade": "shale",
        "orangeade": "shale",
        "limeade": "shale",
        "cola": "quartz",
        "diet coke": "quartz",
        "coke zero": "quartz",
        "pepsi max": "quartz",
        "mountain dew": "quartz",
        "mello yello": "quartz",
        "sierra mist": "quartz",
        "schweppes": "quartz",
        "perrier": "quartz",
        "san pellegrino": "silver",
        "appletiser": "silver",
        "ribena": "silver",
        "lucozade": "silver",
        "gatorade": "silver",
        "powerade": "silver",
        "red bull": "silver",
        "monster": "silver",
        "rockstar": "silver",
        "vimto": "gold",
        "seltzer": "gold",
        "soda water": "gold",
        "sparkling water": "gold",
        "club soda": "gold",
        "squirt": "gold",
        "fresca": "gold",
        "irn bru": "quirk",
        "chinotto": "quirk",
        "dandelion and burdock": "quirk",
        "tizer": "quirk",
      } },
      { q: "Name a cheese.", hint: "A cheese you can name.", answers: {
        "cheddar": "grit",
        "mozzarella": "grit",
        "parmesan": "grit",
        "brie": "grit",
        "gouda": "grit",
        "feta": "grit",
        "camembert": "shale",
        "blue cheese": "shale",
        "manchego": "shale",
        "gruyere": "shale",
        "stilton": "shale",
        "pecorino": "shale",
        "swiss": "shale",
        "emmental": "shale",
        "edam": "shale",
        "havarti": "quartz",
        "provolone": "quartz",
        "ricotta": "quartz",
        "cottage cheese": "quartz",
        "cream cheese": "quartz",
        "mascarpone": "quartz",
        "halloumi": "quartz",
        "paneer": "quartz",
        "roquefort": "quartz",
        "gorgonzola": "silver",
        "wensleydale": "silver",
        "red leicester": "silver",
        "double gloucester": "silver",
        "caerphilly": "silver",
        "cheshire": "silver",
        "lancashire": "silver",
        "taleggio": "silver",
        "fontina": "silver",
        "asiago": "gold",
        "romano": "gold",
        "burrata": "gold",
        "american cheese": "gold",
        "pepper jack": "gold",
        "monterey jack": "gold",
        "colby": "quirk",
        "muenster": "quirk",
        "limburger": "quirk",
        "caciocavallo": "quirk",
      } },
      { q: "Name a hat.", hint: "Something you wear on your head.", answers: {
        "cap": "grit",
        "beanie": "grit",
        "fedora": "grit",
        "beret": "grit",
        "bowler": "grit",
        "cowboy hat": "shale",
        "top hat": "shale",
        "sombrero": "shale",
        "trilby": "shale",
        "panama": "shale",
        "fez": "shale",
        "deerstalker": "shale",
        "baseball cap": "shale",
        "sun hat": "quartz",
        "bucket hat": "quartz",
        "flat cap": "quartz",
        "pork pie": "quartz",
        "boater": "quartz",
        "bonnet": "quartz",
        "hood": "quartz",
        "turban": "quartz",
        "kippah": "silver",
        "yarmulke": "silver",
        "mitre": "silver",
        "helmet": "silver",
        "hard hat": "silver",
        "straw hat": "silver",
        "cloche": "silver",
        "pillbox": "silver",
        "ushanka": "gold",
        "balaclava": "gold",
        "snood": "gold",
        "headband": "gold",
        "bandana": "gold",
        "visor": "gold",
        "snapback": "quirk",
        "trucker hat": "quirk",
        "bicorne": "quirk",
        "tricorne": "quirk",
      } },
      { q: "Name a piece of furniture.", hint: "Something in a room you use.", answers: {
        "chair": "grit",
        "table": "grit",
        "sofa": "grit",
        "bed": "grit",
        "desk": "grit",
        "wardrobe": "grit",
        "bookshelf": "grit",
        "dresser": "grit",
        "armchair": "shale",
        "stool": "shale",
        "couch": "shale",
        "bench": "shale",
        "cabinet": "shale",
        "chaise longue": "shale",
        "sideboard": "shale",
        "drawer": "shale",
        "chest of drawers": "shale",
        "bedside table": "quartz",
        "coffee table": "quartz",
        "dining table": "quartz",
        "recliner": "quartz",
        "rocking chair": "quartz",
        "ottoman": "quartz",
        "footstool": "quartz",
        "futon": "quartz",
        "bunk bed": "quartz",
        "crib": "silver",
        "cot": "silver",
        "high chair": "silver",
        "vanity": "silver",
        "coat rack": "silver",
        "shoe rack": "silver",
        "tv stand": "silver",
        "bookcase": "silver",
        "cupboard": "silver",
        "side table": "gold",
        "pouffe": "gold",
        "loveseat": "gold",
        "sectional": "gold",
        "mattress": "gold",
        "shelf": "gold",
        "rack": "gold",
        "stand": "quirk",
        "filing cabinet": "quirk",
        "escritoire": "quirk",
        "davenport": "quirk",
      } },
      { q: "Name a home appliance.", hint: "A machine for the home.", answers: {
        "fridge": "grit",
        "oven": "grit",
        "washing machine": "grit",
        "microwave": "grit",
        "dishwasher": "grit",
        "kettle": "grit",
        "toaster": "grit",
        "blender": "grit",
        "dryer": "shale",
        "freezer": "shale",
        "food processor": "shale",
        "air fryer": "shale",
        "vacuum": "shale",
        "vacuum cleaner": "shale",
        "hoover": "shale",
        "iron": "shale",
        "sewing machine": "shale",
        "coffee machine": "shale",
        "espresso machine": "quartz",
        "rice cooker": "quartz",
        "slow cooker": "quartz",
        "pressure cooker": "quartz",
        "mixer": "quartz",
        "stand mixer": "quartz",
        "hand mixer": "quartz",
        "juicer": "quartz",
        "grinder": "quartz",
        "fan": "quartz",
        "heater": "silver",
        "air conditioner": "silver",
        "dehumidifier": "silver",
        "humidifier": "silver",
        "water heater": "silver",
        "boiler": "silver",
        "range hood": "silver",
        "extractor fan": "silver",
        "deep fryer": "silver",
        "bread maker": "silver",
        "ice cream maker": "gold",
        "hair dryer": "gold",
        "tumble dryer": "gold",
        "clothes dryer": "gold",
        "hair straightener": "gold",
        "electric toothbrush": "gold",
        "air purifier": "gold",
        "space heater": "quirk",
        "ceiling fan": "quirk",
        "sous vide": "quirk",
        "thermomix": "quirk",
      } },
      { q: "Name a superhero.", hint: "A hero from comics or films.", answers: {
        "superman": "grit",
        "batman": "grit",
        "spider man": "grit",
        "spiderman": "grit",
        "wonder woman": "grit",
        "iron man": "grit",
        "hulk": "shale",
        "captain america": "shale",
        "thor": "shale",
        "flash": "shale",
        "green lantern": "shale",
        "aquaman": "shale",
        "green arrow": "shale",
        "black widow": "shale",
        "hawkeye": "quartz",
        "doctor strange": "quartz",
        "black panther": "quartz",
        "ant man": "quartz",
        "wasp": "quartz",
        "captain marvel": "quartz",
        "scarlet witch": "quartz",
        "vision": "quartz",
        "quicksilver": "silver",
        "wolverine": "silver",
        "cyclops": "silver",
        "storm": "silver",
        "jean grey": "silver",
        "professor x": "silver",
        "daredevil": "silver",
        "punisher": "silver",
        "deadpool": "gold",
        "venom": "gold",
        "hellboy": "gold",
        "robin": "gold",
        "nightwing": "gold",
        "supergirl": "gold",
        "batgirl": "quirk",
        "shazam": "quirk",
        "martian manhunter": "quirk",
        "squirrel girl": "quirk",
      } },
      { q: "Name a kind of music.", hint: "A genre of music.", answers: {
        "rock": "grit",
        "pop": "grit",
        "jazz": "grit",
        "classical": "grit",
        "hip hop": "grit",
        "country": "grit",
        "blues": "grit",
        "reggae": "grit",
        "folk": "grit",
        "rap": "grit",
        "trap": "shale",
        "drill": "shale",
        "reggaeton": "shale",
        "punk": "shale",
        "bluegrass": "shale",
        "baroque": "shale",
        "metal": "shale",
        "rock and roll": "shale",
        "heavy metal": "shale",
        "emo": "shale",
        "lo fi": "quartz",
        "dancehall": "quartz",
        "calypso": "quartz",
        "soul": "quartz",
        "opera": "quartz",
        "r b": "quartz",
        "rhythm and blues": "quartz",
        "funk": "quartz",
        "disco": "quartz",
        "house": "quartz",
        "techno": "silver",
        "electronic": "silver",
        "edm": "silver",
        "dubstep": "silver",
        "drum and bass": "silver",
        "trance": "silver",
        "grime": "silver",
        "indie": "silver",
        "alternative": "silver",
        "grunge": "silver",
        "ska": "gold",
        "swing": "gold",
        "gospel": "gold",
        "latin": "gold",
        "salsa": "gold",
        "bossa nova": "gold",
        "k pop": "gold",
        "j pop": "gold",
        "afrobeat": "quirk",
        "ambient": "quirk",
        "shoegaze": "quirk",
        "vaporwave": "quirk",
      } },
      { q: "Name a breakfast food.", hint: "Something people eat in the morning.", answers: {
        "toast": "grit",
        "eggs": "grit",
        "cereal": "grit",
        "porridge": "grit",
        "pancakes": "grit",
        "bacon": "grit",
        "yogurt": "grit",
        "waffles": "grit",
        "bagel": "grit",
        "croissant": "grit",
        "granola": "shale",
        "oatmeal": "shale",
        "muesli": "shale",
        "yoghurt": "shale",
        "fruit": "shale",
        "orange juice": "shale",
        "coffee": "shale",
        "tea": "shale",
        "sausage": "shale",
        "hash browns": "shale",
        "omelette": "quartz",
        "scrambled eggs": "quartz",
        "fried eggs": "quartz",
        "boiled eggs": "quartz",
        "poached eggs": "quartz",
        "french toast": "quartz",
        "muffin": "quartz",
        "scone": "quartz",
        "crumpet": "quartz",
        "english muffin": "quartz",
        "doughnut": "silver",
        "danish": "silver",
        "smoothie": "silver",
        "shakshuka": "silver",
        "huevos rancheros": "silver",
        "avocado toast": "silver",
        "beans on toast": "silver",
        "kippers": "silver",
        "banana": "silver",
        "apple": "silver",
        "orange": "gold",
        "berries": "gold",
        "donut": "gold",
        "full english": "gold",
        "fry up": "gold",
        "cinnamon roll": "gold",
        "pop tart": "gold",
        "granola bar": "gold",
        "iced coffee": "quirk",
        "hash brown": "quirk",
        "kedgeree": "quirk",
        "congee": "quirk",
      } },
      { q: "Name a toy.", hint: "Something a child plays with.", answers: {
        "ball": "grit",
        "doll": "grit",
        "lego": "grit",
        "car": "grit",
        "train": "grit",
        "teddy bear": "grit",
        "puzzle": "grit",
        "kite": "grit",
        "yo yo": "grit",
        "yoyo": "grit",
        "train set": "shale",
        "rubik s cube": "shale",
        "frisbee": "shale",
        "kaleidoscope": "shale",
        "spinning top": "shale",
        "action figure": "shale",
        "barbie": "shale",
        "hot wheels": "shale",
        "matchbox": "shale",
        "playmobil": "shale",
        "play doh": "quartz",
        "slime": "quartz",
        "marble": "quartz",
        "jacks": "quartz",
        "skipping rope": "quartz",
        "hula hoop": "quartz",
        "rocking horse": "quartz",
        "toy car": "quartz",
        "toy train": "quartz",
        "building blocks": "quartz",
        "wooden blocks": "silver",
        "dollhouse": "silver",
        "stuffed animal": "silver",
        "plush": "silver",
        "robot": "silver",
        "drone": "silver",
        "remote control car": "silver",
        "water gun": "silver",
        "bubble wand": "silver",
        "jack in the box": "silver",
        "abacus": "gold",
        "nerf gun": "gold",
        "soft toy": "gold",
        "stuffed toy": "gold",
        "rag doll": "gold",
        "toy soldiers": "gold",
        "model kit": "gold",
        "trading cards": "gold",
        "pokemon cards": "quirk",
        "beyblade": "quirk",
        "diabolo": "quirk",
        "whirligig": "quirk",
      } },
      { q: "Name a kind of weather.", hint: "A type of weather.", answers: {
        "rain": "grit",
        "sun": "grit",
        "snow": "grit",
        "wind": "grit",
        "fog": "grit",
        "storm": "grit",
        "sunny": "grit",
        "rainy": "grit",
        "snowy": "shale",
        "windy": "shale",
        "hail": "shale",
        "thunder": "shale",
        "drizzle": "shale",
        "clear": "shale",
        "hot": "shale",
        "cold": "shale",
        "sleet": "shale",
        "tornado": "shale",
        "monsoon": "quartz",
        "warm": "quartz",
        "freezing": "quartz",
        "muggy": "quartz",
        "humid": "quartz",
        "dry": "quartz",
        "wet": "quartz",
        "sunshine": "quartz",
        "cloudy": "quartz",
        "overcast": "quartz",
        "mist": "silver",
        "gale": "silver",
        "blizzard": "silver",
        "hurricane": "silver",
        "typhoon": "silver",
        "cyclone": "silver",
        "lightning": "silver",
        "frost": "silver",
        "heatwave": "silver",
        "humidity": "silver",
        "dew": "gold",
        "rainbow": "gold",
        "showers": "gold",
        "downpour": "gold",
        "thunderstorm": "gold",
        "sandstorm": "gold",
        "dust storm": "gold",
        "smog": "gold",
        "squall": "quirk",
        "breeze": "quirk",
        "haboob": "quirk",
        "graupel": "quirk",
      } },
    ],
    b: [
      { q: "Name a country in Africa.", hint: "One of the 54. Any name will do.", answers: {
        "egypt": "grit",
        "south africa": "shale",
        "nigeria": "shale",
        "kenya": "shale",
        "morocco": "shale",
        "ghana": "shale",
        "ethiopia": "quartz",
        "algeria": "quartz",
        "libya": "quartz",
        "tunisia": "quartz",
        "senegal": "quartz",
        "tanzania": "quartz",
        "uganda": "quartz",
        "zimbabwe": "quartz",
        "madagascar": "quartz",
        "sudan": "quartz",
        "somalia": "quartz",
        "chad": "quartz",
        "mali": "quartz",
        "niger": "quartz",
        "cameroon": "quartz",
        "congo": "quartz",
        "dr congo": "quartz",
        "democratic republic of the congo": "quartz",
        "ivory coast": "quartz",
        "cote d ivoire": "quartz",
        "angola": "silver",
        "mozambique": "silver",
        "zambia": "silver",
        "namibia": "silver",
        "botswana": "silver",
        "rwanda": "silver",
        "malawi": "silver",
        "benin": "silver",
        "guinea": "silver",
        "gabon": "silver",
        "burkina faso": "silver",
        "south sudan": "silver",
        "eritrea": "silver",
        "djibouti": "silver",
        "lesotho": "silver",
        "eswatini": "silver",
        "swaziland": "silver",
        "togo": "gold",
        "liberia": "gold",
        "sierra leone": "gold",
        "gambia": "gold",
        "the gambia": "gold",
        "guinea bissau": "gold",
        "mauritania": "gold",
        "central african republic": "gold",
        "republic of the congo": "gold",
        "congo brazzaville": "gold",
        "seychelles": "gold",
        "mauritius": "gold",
        "cape verde": "gold",
        "cabo verde": "gold",
        "burundi": "gold",
        "comoros": "quirk",
        "sao tome and principe": "quirk",
        "equatorial guinea": "quirk",
      } },
      { q: "Name a European capital city.", hint: "A capital of a country in Europe, any of them.", answers: {
        "paris": "grit",
        "london": "grit",
        "rome": "grit",
        "berlin": "shale",
        "madrid": "shale",
        "lisbon": "shale",
        "amsterdam": "shale",
        "brussels": "shale",
        "vienna": "shale",
        "prague": "shale",
        "dublin": "shale",
        "athens": "shale",
        "budapest": "quartz",
        "warsaw": "quartz",
        "stockholm": "quartz",
        "oslo": "quartz",
        "copenhagen": "quartz",
        "helsinki": "quartz",
        "bucharest": "quartz",
        "sofia": "quartz",
        "zagreb": "quartz",
        "belgrade": "quartz",
        "bratislava": "silver",
        "ljubljana": "silver",
        "tallinn": "silver",
        "riga": "silver",
        "vilnius": "silver",
        "reykjavik": "silver",
        "kyiv": "silver",
        "kiev": "silver",
        "tirana": "silver",
        "skopje": "silver",
        "sarajevo": "silver",
        "pristina": "silver",
        "podgorica": "gold",
        "chisinau": "gold",
        "tbilisi": "gold",
        "yerevan": "gold",
        "baku": "gold",
        "minsk": "gold",
        "bern": "gold",
        "valletta": "gold",
        "luxembourg": "gold",
        "andorra la vella": "gold",
        "san marino": "gold",
        "monaco": "gold",
        "vaduz": "quirk",
        "city of san marino": "quirk",
        "longyearbyen": "quirk",
      } },
      { q: "Name a country in Europe.", hint: "Any country on the European continent.", answers: {
        "france": "grit",
        "germany": "grit",
        "uk": "grit",
        "united kingdom": "grit",
        "italy": "grit",
        "spain": "grit",
        "netherlands": "grit",
        "poland": "grit",
        "greece": "grit",
        "portugal": "grit",
        "ireland": "shale",
        "sweden": "shale",
        "iceland": "shale",
        "croatia": "shale",
        "belgium": "shale",
        "austria": "shale",
        "denmark": "shale",
        "norway": "shale",
        "switzerland": "shale",
        "russia": "shale",
        "turkey": "quartz",
        "finland": "quartz",
        "hungary": "quartz",
        "romania": "quartz",
        "bulgaria": "quartz",
        "serbia": "quartz",
        "slovakia": "quartz",
        "slovenia": "quartz",
        "czechia": "quartz",
        "czech republic": "quartz",
        "estonia": "silver",
        "latvia": "silver",
        "lithuania": "silver",
        "luxembourg": "silver",
        "malta": "silver",
        "cyprus": "silver",
        "albania": "silver",
        "bosnia": "silver",
        "montenegro": "silver",
        "north macedonia": "silver",
        "moldova": "gold",
        "ukraine": "gold",
        "belarus": "gold",
        "georgia": "gold",
        "armenia": "gold",
        "azerbaijan": "gold",
        "kosovo": "gold",
        "andorra": "gold",
        "liechtenstein": "quirk",
        "monaco": "quirk",
        "san marino": "quirk",
        "vatican": "quirk",
      } },
      { q: "Name a country in Asia.", hint: "Any country on the Asian continent.", answers: {
        "china": "grit",
        "india": "grit",
        "japan": "grit",
        "south korea": "grit",
        "thailand": "grit",
        "vietnam": "grit",
        "indonesia": "grit",
        "pakistan": "shale",
        "mongolia": "shale",
        "nepal": "shale",
        "bhutan": "shale",
        "laos": "shale",
        "malaysia": "shale",
        "russia": "shale",
        "philippines": "shale",
        "singapore": "shale",
        "myanmar": "shale",
        "bangladesh": "quartz",
        "sri lanka": "quartz",
        "cambodia": "quartz",
        "taiwan": "quartz",
        "north korea": "quartz",
        "afghanistan": "quartz",
        "iran": "quartz",
        "iraq": "quartz",
        "israel": "quartz",
        "jordan": "quartz",
        "lebanon": "silver",
        "syria": "silver",
        "turkey": "silver",
        "saudi arabia": "silver",
        "uae": "silver",
        "united arab emirates": "silver",
        "qatar": "silver",
        "kuwait": "silver",
        "oman": "silver",
        "yemen": "silver",
        "kazakhstan": "gold",
        "uzbekistan": "gold",
        "cyprus": "gold",
        "turkmenistan": "gold",
        "kyrgyzstan": "gold",
        "tajikistan": "gold",
        "azerbaijan": "gold",
        "armenia": "quirk",
        "georgia": "quirk",
        "maldives": "quirk",
        "brunei": "quirk",
      } },
      { q: "Name a country in South America.", hint: "Any country on the South American continent.", answers: {
        "brazil": "grit",
        "argentina": "grit",
        "chile": "shale",
        "peru": "shale",
        "colombia": "quartz",
        "venezuela": "quartz",
        "ecuador": "silver",
        "bolivia": "silver",
        "uruguay": "gold",
        "paraguay": "gold",
        "suriname": "quirk",
        "guyana": "quirk",
      } },
      { q: "Name a country in North America.", hint: "Including Central America and the Caribbean.", answers: {
        "usa": "grit",
        "us": "grit",
        "united states": "grit",
        "united states of america": "grit",
        "america": "grit",
        "canada": "shale",
        "mexico": "shale",
        "cuba": "shale",
        "jamaica": "shale",
        "costa rica": "shale",
        "panama": "quartz",
        "guatemala": "quartz",
        "honduras": "quartz",
        "nicaragua": "quartz",
        "belize": "quartz",
        "el salvador": "silver",
        "dominican republic": "silver",
        "haiti": "silver",
        "trinidad and tobago": "silver",
        "bahamas": "silver",
        "barbados": "gold",
        "grenada": "gold",
        "st lucia": "gold",
        "antigua and barbuda": "gold",
        "dominica": "quirk",
        "saint kitts and nevis": "quirk",
        "saint vincent and the grenadines": "quirk",
      } },
      { q: "Name a country in Oceania.", hint: "Including the Pacific islands.", answers: {
        "australia": "grit",
        "new zealand": "grit",
        "fiji": "shale",
        "papua new guinea": "shale",
        "samoa": "quartz",
        "tonga": "quartz",
        "vanuatu": "quartz",
        "solomon islands": "silver",
        "kiribati": "silver",
        "micronesia": "silver",
        "palau": "gold",
        "nauru": "gold",
        "marshall islands": "quirk",
        "tuvalu": "quirk",
      } },
      { q: "Name a US state.", hint: "One of the 50 states.", answers: {
        "california": "grit",
        "texas": "grit",
        "florida": "grit",
        "new york": "grit",
        "illinois": "grit",
        "ohio": "grit",
        "michigan": "grit",
        "georgia": "grit",
        "arizona": "shale",
        "colorado": "shale",
        "washington": "shale",
        "virginia": "shale",
        "oregon": "shale",
        "nevada": "shale",
        "massachusetts": "shale",
        "pennsylvania": "shale",
        "north carolina": "shale",
        "tennessee": "shale",
        "indiana": "quartz",
        "missouri": "quartz",
        "hawaii": "quartz",
        "montana": "quartz",
        "alabama": "quartz",
        "alaska": "quartz",
        "arkansas": "quartz",
        "connecticut": "quartz",
        "idaho": "quartz",
        "iowa": "quartz",
        "kansas": "silver",
        "kentucky": "silver",
        "louisiana": "silver",
        "maine": "silver",
        "maryland": "silver",
        "minnesota": "silver",
        "mississippi": "silver",
        "nebraska": "silver",
        "new hampshire": "silver",
        "new jersey": "silver",
        "new mexico": "gold",
        "north dakota": "gold",
        "oklahoma": "gold",
        "south carolina": "gold",
        "south dakota": "gold",
        "utah": "gold",
        "vermont": "gold",
        "west virginia": "gold",
        "wisconsin": "quirk",
        "wyoming": "quirk",
        "rhode island": "quirk",
        "delaware": "quirk",
      } },
      { q: "Name an Asian capital city.", hint: "A capital city in Asia.", answers: {
        "tokyo": "grit",
        "beijing": "grit",
        "delhi": "grit",
        "new delhi": "grit",
        "seoul": "grit",
        "bangkok": "grit",
        "hanoi": "shale",
        "jakarta": "shale",
        "manila": "shale",
        "kathmandu": "shale",
        "kuala lumpur": "shale",
        "singapore": "shale",
        "dhaka": "shale",
        "colombo": "shale",
        "islamabad": "shale",
        "kabul": "quartz",
        "tehran": "quartz",
        "taipei": "quartz",
        "manama": "quartz",
        "baghdad": "quartz",
        "damascus": "quartz",
        "beirut": "quartz",
        "amman": "quartz",
        "jerusalem": "quartz",
        "ankara": "silver",
        "riyadh": "silver",
        "doha": "silver",
        "kuwait city": "silver",
        "muscat": "silver",
        "sanaa": "silver",
        "tashkent": "silver",
        "astana": "silver",
        "baku": "silver",
        "yerevan": "gold",
        "tbilisi": "gold",
        "male": "gold",
        "phnom penh": "gold",
        "yangon": "gold",
        "pyongyang": "gold",
        "ulaanbaatar": "gold",
        "thimphu": "quirk",
        "vientiane": "quirk",
        "naypyidaw": "quirk",
        "bandar seri begawan": "quirk",
      } },
      { q: "Name an African capital city.", hint: "A capital city in Africa.", answers: {
        "cairo": "grit",
        "pretoria": "grit",
        "nairobi": "grit",
        "abuja": "grit",
        "accra": "grit",
        "addis ababa": "grit",
        "rabat": "grit",
        "tunis": "grit",
        "windhoek": "grit",
        "gaborone": "shale",
        "maseru": "shale",
        "bissau": "shale",
        "dakar": "shale",
        "bamako": "shale",
        "ouagadougou": "shale",
        "niamey": "shale",
        "n djamena": "shale",
        "khartoum": "shale",
        "asmara": "shale",
        "djibouti": "quartz",
        "mogadishu": "quartz",
        "kampala": "quartz",
        "kigali": "quartz",
        "bangui": "quartz",
        "yaounde": "quartz",
        "libreville": "quartz",
        "kinshasa": "quartz",
        "brazzaville": "quartz",
        "luanda": "quartz",
        "lusaka": "silver",
        "harare": "silver",
        "maputo": "silver",
        "lilongwe": "silver",
        "antananarivo": "silver",
        "port louis": "silver",
        "victoria": "silver",
        "dodoma": "silver",
        "tripoli": "silver",
        "algiers": "silver",
        "nouakchott": "gold",
        "monrovia": "gold",
        "freetown": "gold",
        "conakry": "gold",
        "banjul": "gold",
        "praia": "gold",
        "cape town": "gold",
        "abidjan": "gold",
        "yamoussoukro": "quirk",
        "dar es salaam": "quirk",
        "moroni": "quirk",
        "sao tome": "quirk",
      } },
      { q: "Name a South American capital city.", hint: "A capital city in South America.", answers: {
        "buenos aires": "grit",
        "brasilia": "grit",
        "lima": "shale",
        "santiago": "quartz",
        "bogota": "quartz",
        "caracas": "quartz",
        "quito": "silver",
        "montevideo": "silver",
        "asuncion": "silver",
        "la paz": "gold",
        "sucre": "gold",
        "georgetown": "quirk",
        "paramaribo": "quirk",
      } },
      { q: "Name a city in Italy.", hint: "Any city, not only the capital.", answers: {
        "rome": "grit",
        "milan": "grit",
        "venice": "grit",
        "florence": "grit",
        "naples": "grit",
        "turin": "grit",
        "bologna": "grit",
        "palermo": "shale",
        "verona": "shale",
        "pisa": "shale",
        "genoa": "shale",
        "genova": "shale",
        "catania": "shale",
        "bari": "shale",
        "trieste": "shale",
        "matera": "quartz",
        "taranto": "quartz",
        "cagliari": "quartz",
        "perugia": "quartz",
        "siena": "quartz",
        "assisi": "quartz",
        "pompeii": "quartz",
        "sorrento": "quartz",
        "positano": "silver",
        "amalfi": "silver",
        "rimini": "silver",
        "ravenna": "silver",
        "ferrara": "silver",
        "modena": "silver",
        "parma": "silver",
        "lucca": "silver",
        "livorno": "gold",
        "ancona": "gold",
        "udine": "gold",
        "trento": "gold",
        "bolzano": "gold",
        "aosta": "gold",
        "brindisi": "quirk",
        "lecce": "quirk",
        "urbino": "quirk",
        "tropea": "quirk",
      } },
      { q: "Name a city in France.", hint: "Any city, not only the capital.", answers: {
        "paris": "grit",
        "marseille": "grit",
        "lyon": "grit",
        "nice": "grit",
        "toulouse": "grit",
        "bordeaux": "grit",
        "strasbourg": "shale",
        "nantes": "shale",
        "montpellier": "shale",
        "avignon": "shale",
        "biarritz": "shale",
        "colmar": "shale",
        "lille": "shale",
        "rennes": "shale",
        "reims": "quartz",
        "dijon": "quartz",
        "grenoble": "quartz",
        "cannes": "quartz",
        "orleans": "quartz",
        "tours": "quartz",
        "angers": "quartz",
        "brest": "quartz",
        "rouen": "silver",
        "caen": "silver",
        "le havre": "silver",
        "amiens": "silver",
        "metz": "silver",
        "nancy": "silver",
        "besancon": "silver",
        "annecy": "silver",
        "chamonix": "gold",
        "arles": "gold",
        "perpignan": "gold",
        "bayonne": "gold",
        "la rochelle": "gold",
        "limoges": "gold",
        "clermont ferrand": "quirk",
        "carcassonne": "quirk",
        "lourdes": "quirk",
        "rochefort": "quirk",
      } },
      { q: "Name a city in Spain.", hint: "Any city, not only the capital.", answers: {
        "madrid": "grit",
        "barcelona": "grit",
        "seville": "grit",
        "valencia": "grit",
        "bilbao": "grit",
        "granada": "shale",
        "malaga": "shale",
        "zaragoza": "shale",
        "toledo": "shale",
        "san sebastian": "shale",
        "salamanca": "shale",
        "segovia": "shale",
        "cordoba": "shale",
        "cadiz": "quartz",
        "ronda": "quartz",
        "alicante": "quartz",
        "murcia": "quartz",
        "palma": "quartz",
        "ibiza": "quartz",
        "valladolid": "quartz",
        "burgos": "quartz",
        "leon": "silver",
        "oviedo": "silver",
        "santander": "silver",
        "badajoz": "silver",
        "tarragona": "silver",
        "girona": "silver",
        "figueres": "silver",
        "cuenca": "silver",
        "avila": "gold",
        "santiago de compostela": "gold",
        "jerez": "gold",
        "marbella": "gold",
        "benidorm": "gold",
        "almeria": "gold",
        "huelva": "quirk",
        "jaen": "quirk",
        "soria": "quirk",
        "teruel": "quirk",
      } },
      { q: "Name a city in Germany.", hint: "Any city, not only the capital.", answers: {
        "berlin": "grit",
        "munich": "grit",
        "hamburg": "grit",
        "cologne": "grit",
        "frankfurt": "grit",
        "stuttgart": "grit",
        "dresden": "grit",
        "leipzig": "shale",
        "heidelberg": "shale",
        "nuremberg": "shale",
        "weimar": "shale",
        "potsdam": "shale",
        "bremen": "shale",
        "hanover": "shale",
        "dusseldorf": "shale",
        "dortmund": "quartz",
        "essen": "quartz",
        "bonn": "quartz",
        "mainz": "quartz",
        "wiesbaden": "quartz",
        "kiel": "quartz",
        "lubeck": "quartz",
        "rostock": "quartz",
        "schwerin": "silver",
        "magdeburg": "silver",
        "erfurt": "silver",
        "jena": "silver",
        "halle": "silver",
        "chemnitz": "silver",
        "freiburg": "silver",
        "ulm": "silver",
        "augsburg": "gold",
        "regensburg": "gold",
        "wurzburg": "gold",
        "bamberg": "gold",
        "trier": "gold",
        "saarbrucken": "gold",
        "aachen": "quirk",
        "munster": "quirk",
        "bayreuth": "quirk",
        "bautzen": "quirk",
      } },
      { q: "Name a city in Japan.", hint: "Any city, not only the capital.", answers: {
        "tokyo": "grit",
        "kyoto": "grit",
        "osaka": "grit",
        "hiroshima": "grit",
        "nagoya": "grit",
        "sapporo": "grit",
        "fukuoka": "grit",
        "kobe": "grit",
        "nara": "shale",
        "kanazawa": "shale",
        "matsuyama": "shale",
        "takayama": "shale",
        "yokohama": "shale",
        "kawasaki": "shale",
        "sendai": "shale",
        "niigata": "shale",
        "shizuoka": "shale",
        "hamamatsu": "quartz",
        "okayama": "quartz",
        "kurashiki": "quartz",
        "himeji": "quartz",
        "kumamoto": "quartz",
        "kagoshima": "quartz",
        "nagasaki": "quartz",
        "oita": "quartz",
        "miyazaki": "quartz",
        "naha": "silver",
        "aomori": "silver",
        "akita": "silver",
        "morioka": "silver",
        "fukushima": "silver",
        "mito": "silver",
        "utsunomiya": "silver",
        "maebashi": "silver",
        "toyama": "silver",
        "fukui": "gold",
        "kofu": "gold",
        "tsu": "gold",
        "otsu": "gold",
        "wakayama": "gold",
        "matsue": "gold",
        "yamaguchi": "gold",
        "kochi": "quirk",
        "saga": "quirk",
        "tottori": "quirk",
        "tokushima": "quirk",
      } },
      { q: "Name a river.", hint: "Any river with a name.", answers: {
        "nile": "grit",
        "amazon": "grit",
        "mississippi": "grit",
        "thames": "grit",
        "danube": "grit",
        "yangtze": "grit",
        "rhine": "grit",
        "ganges": "grit",
        "mekong": "shale",
        "colorado": "shale",
        "volga": "shale",
        "zambezi": "shale",
        "congo": "shale",
        "niger": "shale",
        "indus": "shale",
        "yellow river": "shale",
        "huang he": "shale",
        "euphrates": "shale",
        "tigris": "quartz",
        "seine": "quartz",
        "loire": "quartz",
        "rhone": "quartz",
        "elbe": "quartz",
        "missouri": "quartz",
        "ohio": "quartz",
        "tennessee": "quartz",
        "snake": "quartz",
        "columbia": "quartz",
        "oder": "silver",
        "vistula": "silver",
        "tiber": "silver",
        "po": "silver",
        "ebro": "silver",
        "tagus": "silver",
        "douro": "silver",
        "ob": "silver",
        "yenisei": "silver",
        "lena": "silver",
        "amur": "gold",
        "mackenzie": "gold",
        "yukon": "gold",
        "rio grande": "gold",
        "parana": "gold",
        "orinoco": "gold",
        "st lawrence": "gold",
        "hudson": "gold",
        "potomac": "quirk",
        "murray": "quirk",
        "darling": "quirk",
        "waikato": "quirk",
      } },
      { q: "Name a mountain.", hint: "Any named mountain.", answers: {
        "everest": "grit",
        "kilimanjaro": "grit",
        "mont blanc": "grit",
        "fuji": "grit",
        "matterhorn": "grit",
        "denali": "grit",
        "elbrus": "shale",
        "rainier": "shale",
        "k2": "shale",
        "aconcagua": "shale",
        "eiger": "shale",
        "cotopaxi": "shale",
        "mckinley": "shale",
        "vinson": "shale",
        "kosciuszko": "quartz",
        "ben nevis": "quartz",
        "snowdon": "quartz",
        "scafell pike": "quartz",
        "table mountain": "quartz",
        "olympus": "quartz",
        "etna": "quartz",
        "vesuvius": "quartz",
        "ararat": "silver",
        "rushmore": "silver",
        "whitney": "silver",
        "shasta": "silver",
        "cook": "silver",
        "tasman": "silver",
        "annapurna": "silver",
        "makalu": "silver",
        "cho oyu": "gold",
        "manaslu": "gold",
        "dhaulagiri": "gold",
        "nanga parbat": "gold",
        "broad peak": "gold",
        "gasherbrum": "gold",
        "shishapangma": "quirk",
        "chimborazo": "quirk",
        "huascaran": "quirk",
        "popocatepetl": "quirk",
      } },
      { q: "Name an island.", hint: "Any island, large or small.", answers: {
        "sicily": "grit",
        "hawaii": "grit",
        "iceland": "grit",
        "bali": "grit",
        "crete": "grit",
        "malta": "grit",
        "cyprus": "grit",
        "easter island": "grit",
        "bora bora": "grit",
        "svalbard": "shale",
        "tasmania": "shale",
        "zanzibar": "shale",
        "isle of man": "shale",
        "sardinia": "shale",
        "corsica": "shale",
        "ibiza": "shale",
        "mallorca": "shale",
        "majorca": "shale",
        "tenerife": "shale",
        "lanzarote": "quartz",
        "gran canaria": "quartz",
        "rhodes": "quartz",
        "corfu": "quartz",
        "santorini": "quartz",
        "mykonos": "quartz",
        "jamaica": "quartz",
        "cuba": "quartz",
        "hispaniola": "quartz",
        "puerto rico": "quartz",
        "madagascar": "silver",
        "greenland": "silver",
        "long island": "silver",
        "vancouver island": "silver",
        "prince edward island": "silver",
        "isle of wight": "silver",
        "sky": "silver",
        "java": "silver",
        "sumatra": "silver",
        "borneo": "silver",
        "sulawesi": "gold",
        "honshu": "gold",
        "hokkaido": "gold",
        "kyushu": "gold",
        "shikoku": "gold",
        "sri lanka": "gold",
        "new guinea": "gold",
        "oahu": "gold",
        "maui": "quirk",
        "kauai": "quirk",
        "galapagos": "quirk",
        "falklands": "quirk",
      } },
      { q: "Name a sea or ocean.", hint: "Any sea or ocean.", answers: {
        "atlantic": "grit",
        "pacific": "grit",
        "indian": "grit",
        "mediterranean": "grit",
        "arctic": "grit",
        "caribbean": "shale",
        "red sea": "shale",
        "black sea": "shale",
        "baltic": "shale",
        "caspian": "shale",
        "dead sea": "shale",
        "north sea": "shale",
        "sargasso": "quartz",
        "south china sea": "quartz",
        "east china sea": "quartz",
        "yellow sea": "quartz",
        "bering sea": "quartz",
        "barents sea": "quartz",
        "white sea": "quartz",
        "adriatic": "silver",
        "aegean": "silver",
        "ionian": "silver",
        "tyrrhenian": "silver",
        "tasman sea": "silver",
        "coral sea": "silver",
        "weddell sea": "silver",
        "ross sea": "gold",
        "labrador sea": "gold",
        "norwegian sea": "gold",
        "celtic sea": "gold",
        "irish sea": "gold",
        "english channel": "quirk",
        "bay of biscay": "quirk",
        "sea of japan": "quirk",
        "okhotsk": "quirk",
      } },
      { q: "Name a desert.", hint: "Any desert.", answers: {
        "sahara": "grit",
        "gobi": "grit",
        "kalahari": "grit",
        "arabian": "grit",
        "atacama": "shale",
        "mojave": "shale",
        "sonoran": "shale",
        "namib": "shale",
        "thar": "quartz",
        "taklamakan": "quartz",
        "patagonian": "quartz",
        "gibson": "quartz",
        "simpson": "silver",
        "karakum": "silver",
        "kyzylkum": "silver",
        "death valley": "silver",
        "lut": "gold",
        "dash e lut": "gold",
        "rub al khali": "gold",
        "empty quarter": "quirk",
        "danakil": "quirk",
      } },
      { q: "Name a city in the United States.", hint: "Any city in the US.", answers: {
        "new york": "grit",
        "new york city": "grit",
        "nyc": "grit",
        "los angeles": "grit",
        "la": "grit",
        "chicago": "grit",
        "miami": "grit",
        "boston": "grit",
        "seattle": "grit",
        "denver": "grit",
        "atlanta": "grit",
        "austin": "grit",
        "new orleans": "shale",
        "santa fe": "shale",
        "savannah": "shale",
        "san francisco": "shale",
        "san diego": "shale",
        "las vegas": "shale",
        "houston": "shale",
        "dallas": "shale",
        "philadelphia": "shale",
        "phoenix": "shale",
        "portland": "shale",
        "detroit": "shale",
        "minneapolis": "quartz",
        "cleveland": "quartz",
        "pittsburgh": "quartz",
        "st louis": "quartz",
        "nashville": "quartz",
        "memphis": "quartz",
        "charlotte": "quartz",
        "raleigh": "quartz",
        "richmond": "quartz",
        "baltimore": "quartz",
        "washington": "quartz",
        "washington dc": "quartz",
        "orlando": "silver",
        "tampa": "silver",
        "jacksonville": "silver",
        "sacramento": "silver",
        "salt lake city": "silver",
        "honolulu": "silver",
        "anchorage": "silver",
        "buffalo": "silver",
        "milwaukee": "silver",
        "kansas city": "silver",
        "oklahoma city": "silver",
        "tulsa": "silver",
        "omaha": "gold",
        "des moines": "gold",
        "boise": "gold",
        "albuquerque": "gold",
        "tucson": "gold",
        "el paso": "gold",
        "san antonio": "gold",
        "san jose": "gold",
        "oakland": "gold",
        "long beach": "quirk",
        "anaheim": "quirk",
        "fresno": "quirk",
        "bakersfield": "quirk",
      } },
      { q: "Name a city in the United Kingdom.", hint: "Any city in the UK.", answers: {
        "london": "grit",
        "manchester": "grit",
        "birmingham": "grit",
        "liverpool": "grit",
        "edinburgh": "grit",
        "glasgow": "grit",
        "bristol": "grit",
        "leeds": "grit",
        "cardiff": "grit",
        "belfast": "grit",
        "york": "grit",
        "bath": "shale",
        "oxford": "shale",
        "cambridge": "shale",
        "nottingham": "shale",
        "sheffield": "shale",
        "newcastle": "shale",
        "newcastle upon tyne": "shale",
        "sunderland": "shale",
        "durham": "shale",
        "brighton": "shale",
        "southampton": "shale",
        "portsmouth": "shale",
        "plymouth": "quartz",
        "exeter": "quartz",
        "reading": "quartz",
        "swansea": "quartz",
        "newport": "quartz",
        "aberdeen": "quartz",
        "dundee": "quartz",
        "inverness": "quartz",
        "stirling": "quartz",
        "derry": "quartz",
        "londonderry": "quartz",
        "coventry": "quartz",
        "leicester": "silver",
        "derby": "silver",
        "stoke": "silver",
        "hull": "silver",
        "blackpool": "silver",
        "preston": "silver",
        "norwich": "silver",
        "ipswich": "silver",
        "colchester": "silver",
        "canterbury": "silver",
        "winchester": "silver",
        "salisbury": "silver",
        "chester": "gold",
        "lancaster": "gold",
        "stratford upon avon": "gold",
        "st andrews": "gold",
        "bangor": "gold",
        "wakefield": "gold",
        "huddersfield": "gold",
        "bradford": "gold",
        "doncaster": "gold",
        "rotherham": "quirk",
        "barnsley": "quirk",
        "middlesbrough": "quirk",
        "gateshead": "quirk",
      } },
      { q: "Name a lake.", hint: "Any named lake.", answers: {
        "victoria": "grit",
        "michigan": "grit",
        "superior": "grit",
        "baikal": "grit",
        "tanganyika": "shale",
        "geneva": "shale",
        "como": "shale",
        "tahoe": "shale",
        "great slave": "shale",
        "titicaca": "shale",
        "loch ness": "shale",
        "crater lake": "shale",
        "erie": "quartz",
        "ontario": "quartz",
        "huron": "quartz",
        "great bear": "quartz",
        "great salt lake": "quartz",
        "windermere": "quartz",
        "ullswater": "quartz",
        "derwentwater": "quartz",
        "loch lomond": "silver",
        "loch awe": "silver",
        "garda": "silver",
        "maggiore": "silver",
        "lucerne": "silver",
        "constance": "silver",
        "bled": "silver",
        "placid": "silver",
        "balaton": "gold",
        "vattern": "gold",
        "vanern": "gold",
        "ladoga": "gold",
        "onega": "gold",
        "maracaibo": "gold",
        "nicaragua": "quirk",
        "atitlan": "quirk",
        "powell": "quirk",
        "mead": "quirk",
      } },
    ],
    c: [
      { q: "Name a film that won Best Picture.", hint: "Any winner of the Academy Award for Best Picture.", answers: {
        "titanic": "grit",
        "the godfather": "grit",
        "forrest gump": "shale",
        "gladiator": "shale",
        "rocky": "shale",
        "the departed": "shale",
        "braveheart": "shale",
        "parasite": "quartz",
        "moonlight": "quartz",
        "oppenheimer": "quartz",
        "everything everywhere all at once": "quartz",
        "the lord of the rings the return of the king": "quartz",
        "slumdog millionaire": "quartz",
        "american beauty": "quartz",
        "the silence of the lambs": "quartz",
        "birdman": "silver",
        "12 years a slave": "silver",
        "spotlight": "silver",
        "the shape of water": "silver",
        "green book": "silver",
        "nomadland": "silver",
        "casablanca": "silver",
        "gone with the wind": "silver",
        "ben hur": "silver",
        "lawrence of arabia": "silver",
        "the artist": "gold",
        "the hurt locker": "gold",
        "no country for old men": "gold",
        "crash": "gold",
        "chicago": "gold",
        "a beautiful mind": "gold",
        "shakespeare in love": "gold",
        "the english patient": "gold",
        "out of africa": "gold",
        "amadeus": "gold",
        "gandhi": "gold",
        "chariots of fire": "gold",
        "the deer hunter": "gold",
        "annie hall": "gold",
        "coda": "quirk",
        "cimarron": "quirk",
        "cavalcade": "quirk",
        "the great ziegfeld": "quirk",
        "going my way": "quirk",
        "the lost weekend": "quirk",
        "all the king s men": "quirk",
        "gigi": "quirk",
        "tom jones": "quirk",
        "a man for all seasons": "quirk",
        "in the heat of the night": "quirk",
        "oliver": "quirk",
        "midnight cowboy": "quirk",
        "patton": "quirk",
      } },
      { q: "Name a film that won Best Animated Feature.", hint: "Any film that won the Oscar.", answers: {
        "shrek": "grit",
        "frozen": "grit",
        "toy story 3": "grit",
        "up": "grit",
        "finding nemo": "grit",
        "the incredibles": "shale",
        "inside out": "shale",
        "coco": "shale",
        "spirited away": "shale",
        "wall e": "shale",
        "walle": "quartz",
        "rango": "quartz",
        "toy story 4": "quartz",
        "ratatouille": "quartz",
        "wallace and gromit": "quartz",
        "happy feet": "silver",
        "brave": "silver",
        "big hero 6": "silver",
        "zootopia": "silver",
        "zootropolis": "silver",
        "spider man into the spider verse": "gold",
        "soul": "gold",
        "encanto": "gold",
        "the boy and the heron": "gold",
        "guillermo del toro s pinocchio": "quirk",
        "pinocchio": "quirk",
        "flow": "quirk",
      } },
      { q: "Name a film that won Best International Feature.", hint: "Any film that won this Oscar.", answers: {
        "parasite": "grit",
        "cinema paradiso": "grit",
        "life is beautiful": "grit",
        "crouching tiger hidden dragon": "shale",
        "crouching tiger": "shale",
        "amour": "shale",
        "the sea inside": "shale",
        "mar adentro": "quartz",
        "son of saul": "quartz",
        "another round": "quartz",
        "roma": "quartz",
        "drive my car": "silver",
        "the great beauty": "silver",
        "kolya": "silver",
        "all quiet on the western front": "silver",
        "the zone of interest": "gold",
        "i m still here": "gold",
        "departures": "gold",
        "a separation": "quirk",
        "the salesman": "quirk",
      } },
      { q: "Name a film that won Best Visual Effects.", hint: "Any film that won this Oscar.", answers: {
        "star wars": "grit",
        "jurassic park": "grit",
        "titanic": "grit",
        "the matrix": "grit",
        "the lord of the rings the return of the king": "grit",
        "lord of the rings": "shale",
        "avatar": "shale",
        "inception": "shale",
        "gravity": "shale",
        "interstellar": "shale",
        "dune": "shale",
        "dune part two": "quartz",
        "ex machina": "quartz",
        "blade runner 2049": "quartz",
        "the jungle book": "quartz",
        "king kong": "quartz",
        "pirates of the caribbean": "quartz",
        "spider man 2": "silver",
        "the curious case of benjamin button": "silver",
        "hugo": "silver",
        "life of pi": "silver",
        "first man": "silver",
        "1917": "silver",
        "tenet": "gold",
        "godzilla minus one": "gold",
        "alien": "gold",
        "e t": "gold",
        "terminator 2": "gold",
        "independence day": "quirk",
        "gladiator": "quirk",
        "who framed roger rabbit": "quirk",
      } },
      { q: "Name a film with an Oscar-winning song.", hint: "Any film with a song that won the Oscar.", answers: {
        "titanic": "grit",
        "frozen": "grit",
        "the lion king": "grit",
        "the little mermaid": "shale",
        "aladdin": "shale",
        "beauty and the beast": "shale",
        "the bodyguard": "shale",
        "selma": "shale",
        "spectre": "quartz",
        "coco": "quartz",
        "la la land": "quartz",
        "8 mile": "quartz",
        "a star is born": "quartz",
        "skyfall": "silver",
        "flashdance": "silver",
        "dirty dancing": "silver",
        "top gun": "silver",
        "pocahontas": "silver",
        "philadelphia": "gold",
        "the way we were": "gold",
        "breakfast at tiffany s": "gold",
        "the wizard of oz": "gold",
        "pinocchio": "quirk",
        "love story": "quirk",
      } },
      { q: "Name a film that won Best Original Screenplay.", hint: "Any film that won this Oscar.", answers: {
        "pulp fiction": "grit",
        "good will hunting": "grit",
        "almost famous": "grit",
        "lost in translation": "grit",
        "eternal sunshine": "grit",
        "eternal sunshine of the spotless mind": "shale",
        "little miss sunshine": "shale",
        "juno": "shale",
        "her": "shale",
        "get out": "shale",
        "parasite": "shale",
        "spotlight": "quartz",
        "promising young woman": "quartz",
        "manchester by the sea": "quartz",
        "birdman": "quartz",
        "the king s speech": "quartz",
        "midnight in paris": "quartz",
        "the hurt locker": "silver",
        "django unchained": "silver",
        "milk": "silver",
        "crash": "silver",
        "talk to her": "silver",
        "the piano": "silver",
        "citizen kane": "gold",
        "annie hall": "gold",
        "the apartment": "gold",
        "network": "gold",
        "thelma and louise": "quirk",
        "american beauty": "quirk",
        "chinatown": "quirk",
      } },
    ],
  }
};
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

  /* 24-day table: 4 plain, 2 place, 1 award a day, no shared answer and no
     repeated place subject. Each plain question appears once in every 8-day
     block, each place once in every 12-day block, each award once in every
     6-day block. The table is checked by test-bank.js; regenerate it if the
     bank changes. */
var ROTATION = [
  [9,15,17,20,1,16,0],
  [5,6,23,24,2,20,1],
  [3,13,14,21,8,11,2],
  [11,19,22,30,0,15,3],
  [4,12,26,29,6,22,4],
  [0,10,16,18,18,23,5],
  [2,25,27,28,3,12,0],
  [1,7,8,31,4,9,1],
  [9,15,17,20,14,17,2],
  [5,6,23,24,10,21,3],
  [3,13,14,21,7,19,4],
  [11,19,22,30,5,13,5],
  [4,12,26,29,1,16,0],
  [0,10,16,18,2,20,1],
  [2,25,27,28,8,11,2],
  [1,7,8,31,0,15,3],
  [9,15,17,20,6,22,4],
  [5,6,23,24,18,23,5],
  [3,13,14,21,3,12,0],
  [11,19,22,30,4,9,1],
  [4,12,26,29,14,17,2],
  [0,10,16,18,10,21,3],
  [2,25,27,28,7,19,4],
  [1,7,8,31,5,13,5]
];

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

  var run = { index: 0, points: 0, results: [], phase: "idle", tick: 0, timeout: 0, day: "", dive: 1 };
  var fuseEl = $("fuse");
  var fuseBlocks = [];
  var lastZone = "";
  var lastOn = -1;
  var lastHot = null;
  var countTimer = 0;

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
    label.textContent = zone.name;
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
    run = { index: 0, points: 0, results: [], phase: "idle", tick: 0, timeout: 0, day: dayKey(), dive: DIVE_NO };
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
    var depth = depthOf(run.points);
    var saved = saveRun({ date: run.day || dayKey(), at: Date.now(), dive: run.dive || DIVE_NO, points: run.points, depth: depth, results: run.results });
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
    registerWorker();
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

    var saved = loadRun();
    if (saved) {
      run.phase = "done";
      run.points = saved.points;
      run.results = saved.results || [];
      renderEnd(saved.depth);
      $("end-eyebrow").textContent = "Today's dive is done";
      $("dive-label").textContent = "Dive #" + (saved.dive || DIVE_NO);
      show("end");
      if (window.Art) { window.Art.setDepth(saved.depth); }
      registerWorker();
    } else {
      show("start");
      if (window.Art) { window.Art.reset(); }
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
      if (document.visibilityState === "visible") { releaseDay(); }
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

  /* Repeat visits load from the cache. Register after a dive, never during one. */
  function registerWorker() {
    if (registerWorker.done || !("serviceWorker" in navigator)) { return; }
    registerWorker.done = true;
    try {
      navigator.serviceWorker.register("./sw.js").catch(function () {});
    } catch (error) {
      registerWorker.done = false;
    }
  }

  boot();
})();