/* QUIRK bundle: cave art, questions, game flow. Built from art.js + data.js + game.js. */
/* ===== art.js ===== */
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
  function buildLights() {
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
      viewCtx.fillStyle = y % 4 === 0 ? "#4a3d2a" : "#7a6a4a";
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
        viewCtx.fillStyle = y % 7 === 0 ? "#8fc463" : "#3f6b2c";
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
      if (s.zone >= 0) { s.prev = s.zone; s.blend = 1; }
      s.zone = index;
    }

    var scroll = reduce ? 0 : s.shown / MAX_DEPTH * 900;

    viewCtx.fillStyle = "#060504";
    viewCtx.fillRect(0, 0, W, H);

    paintCave(index, 1, now, scroll);
    if (s.blend > 0 && s.prev >= 0 && s.prev !== index) {
      paintCave(s.prev, s.blend, now, scroll);
    }

    drawLadder(scroll * 0.8);
    drawLamp(now, index, s.shown);

    if (!reduce) {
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
    for (j = 0; j < motes.length; j++) {
      var m = motes[j];
      if (!reduce) {
        m.y += m.sp * 0.4;
        if (m.y > H) { m.y = 0; m.x = Math.floor(Math.random() * W); }
      }
      var mote = DUST.frames[(moteFrame + m.ph) % 4];
      viewCtx.globalAlpha = 0.65;
      viewCtx.drawImage(mote, m.x, Math.round(m.y));
      viewCtx.globalAlpha = 1;
    }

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

  /* The visible canvas is the art buffer. CSS scales it up by a whole number,
     so there is no second full-screen copy to draw each frame.
     Shake moves the element, not the pixels. */
  function blit() {
    if (s.shake > 0 && !reduce) {
      var dx = Math.round((Math.random() - 0.5) * 2) * scaleK;
      var dy = Math.round((Math.random() - 0.5) * 2) * scaleK;
      view.style.transform = "translate(" + dx + "px," + dy + "px)";
    } else if (view.style.transform) {
      view.style.transform = "";
    }
  }

  var rafId = 0;
  var running = false;

  function wake() {
    if (running || document.hidden) { return; }
    running = true;
    s.t = 0;
    rafId = requestAnimationFrame(loop);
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
    if (s.blend > 0) { s.blend = Math.max(0, s.blend - dt / 620); }

    if (now > s.nextBlink && now > s.blinkEnd && s.mood === "idle") {
      s.blinkEnd = now + 170;
      s.nextBlink = now + 2400 + Math.random() * 2600;
    }

    render(now, dt);
    blit();

    /* With reduced motion the cave can settle. Redraw only on a state change. */
    if (reduce && !cam.on && s.mood === "idle" && s.blend === 0 && s.flash === 0 && s.shake === 0) {
      running = false;
      return;
    }

    rafId = requestAnimationFrame(loop);
  }

  var scaleK = 2;
  var lastCW = 0;
  var lastCH = 0;
  var resizeTimer = 0;

  function onResize() {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(resize, 150);
  }

  /* Integer scale: every art pixel is exactly k screen pixels, so nothing blurs. */
  function resize() {
    var cw = document.documentElement.clientWidth || window.innerWidth;
    var ch = window.innerHeight;
    if (cw === lastCW && ch === lastCH) { return; }
    lastCW = cw;
    lastCH = ch;
    var k = Math.floor(cw / 300);
    k = Math.max(2, Math.min(6, k));
    W = Math.floor(cw / k);
    H = Math.floor(ch / k);

    scaleK = k;
    view.width = W;
    view.height = H;
    view.style.width = (W * k) + "px";
    view.style.height = (H * k) + "px";
    view.style.left = Math.floor((cw - W * k) / 2) + "px";
    viewCtx = view.getContext("2d");
    viewCtx.imageSmoothingEnabled = false;

    buildLayers();
    buildLights();
    seedScene();
    s.prev = -1;
    s.blend = 0;
    s.zone = -1;
    wake();
  }

  function init(element) {
    view = element;
    viewCtx = view.getContext("2d");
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

/* ===== data.js ===== */
/* QUIRK question data.
   Every answer is one key, lower case, no accents, no punctuation.
   The value is the tier id: grit, shale, quartz, silver, gold, quirk.
   Add questions and answers here. Nothing else needs to change. */

window.QUIRK = {
  dive: 1,
  questions: [
    {
      q: "Name a metal.",
      hint: "Any element from the periodic table will do.",
      answers: {
        iron: "grit",

        aluminium: "shale",
        aluminum: "shale",
        copper: "shale",
        gold: "shale",

        silver: "quartz",
        tin: "quartz",
        lead: "quartz",
        zinc: "quartz",
        nickel: "quartz",
        steel: "quartz",
        bronze: "quartz",
        brass: "quartz",
        mercury: "quartz",
        calcium: "quartz",
        sodium: "quartz",

        titanium: "silver",
        platinum: "silver",
        uranium: "silver",
        lithium: "silver",
        potassium: "silver",
        magnesium: "silver",
        chromium: "silver",
        cobalt: "silver",
        manganese: "silver",

        tungsten: "gold",
        bismuth: "gold",
        antimony: "gold",
        osmium: "gold",
        iridium: "gold",
        palladium: "gold",
        vanadium: "gold",
        zirconium: "gold",
        gallium: "gold",
        germanium: "gold",
        cadmium: "gold",
        arsenic: "gold",

        rhodium: "quirk",
        molybdenum: "quirk",
        tantalum: "quirk",
        niobium: "quirk",
        indium: "quirk",
        neodymium: "quirk",
        gadolinium: "quirk",
        dysprosium: "quirk",
        scandium: "quirk",
        yttrium: "quirk",
        tellurium: "quirk",
        rhenium: "quirk",
        hafnium: "quirk"
      }
    },
    {
      q: "Name a board game.",
      hint: "A game played on a board, not on a screen.",
      answers: {
        chess: "grit",
        monopoly: "grit",

        scrabble: "shale",
        cluedo: "shale",
        clue: "shale",
        checkers: "shale",
        draughts: "shale",
        snakesandladders: "shale",
        "snakes and ladders": "shale",
        sorry: "shale",
        ludo: "shale",
        risk: "shale",

        backgammon: "quartz",
        go: "quartz",
        mahjong: "quartz",
        othello: "quartz",
        reversi: "quartz",
        catan: "quartz",
        "settlers of catan": "quartz",
        "ticket to ride": "quartz",
        splendor: "quartz",
        parcheesi: "quartz",
        carrom: "quartz",
        blokus: "quartz",
        dominion: "quartz",

        pandemic: "silver",
        azul: "silver",
        wingspan: "silver",
        scythe: "silver",
        dixit: "silver",
        hanabi: "silver",
        "power grid": "silver",
        "puerto rico": "silver",
        carcassonne: "silver",
        agricola: "silver",
        "7 wonders": "silver",

        gloomhaven: "gold",
        "spirit island": "gold",
        "brass birmingham": "gold",
        "terraforming mars": "gold",
        everdell: "gold",
        root: "gold",
        "twilight struggle": "gold",
        cascadia: "gold",

        "twilight imperium": "quirk",
        "nine men s morris": "quirk",
        "nine mens morris": "quirk",
        senet: "quirk",
        "tigris and euphrates": "quirk",
        "dominant species": "quirk",
        "ark nova": "quirk",
        "through the ages": "quirk",
        "war of the ring": "quirk",
        "here i stand": "quirk",
        "die macher": "quirk",
        "food chain magnate": "quirk",
        "roads and boats": "quirk"
      }
    },
    {
      q: "Name a country in Africa.",
      hint: "One of the 54. Any name will do.",
      answers: {
        egypt: "grit",

        "south africa": "shale",
        nigeria: "shale",
        kenya: "shale",
        morocco: "shale",
        ghana: "shale",

        ethiopia: "quartz",
        algeria: "quartz",
        libya: "quartz",
        tunisia: "quartz",
        senegal: "quartz",
        tanzania: "quartz",
        uganda: "quartz",
        zimbabwe: "quartz",
        madagascar: "quartz",
        sudan: "quartz",
        somalia: "quartz",
        chad: "quartz",
        mali: "quartz",
        niger: "quartz",
        cameroon: "quartz",
        congo: "quartz",
        "dr congo": "quartz",
        "democratic republic of the congo": "quartz",
        "ivory coast": "quartz",
        "cote d ivoire": "quartz",

        angola: "silver",
        mozambique: "silver",
        zambia: "silver",
        namibia: "silver",
        botswana: "silver",
        rwanda: "silver",
        malawi: "silver",
        benin: "silver",
        guinea: "silver",
        gabon: "silver",
        "burkina faso": "silver",
        "south sudan": "silver",
        eritrea: "silver",
        djibouti: "silver",
        lesotho: "silver",
        eswatini: "silver",
        swaziland: "silver",

        togo: "gold",
        liberia: "gold",
        "sierra leone": "gold",
        gambia: "gold",
        "the gambia": "gold",
        "guinea bissau": "gold",
        mauritania: "gold",
        "central african republic": "gold",
        "republic of the congo": "gold",
        "congo brazzaville": "gold",
        seychelles: "gold",
        mauritius: "gold",
        "cape verde": "gold",
        "cabo verde": "gold",
        burundi: "gold",

        comoros: "quirk",
        "sao tome and principe": "quirk",
        "equatorial guinea": "quirk"
      }
    },
    {
      q: "Name a European capital city.",
      hint: "A capital of a country in Europe, any of them.",
      answers: {
        paris: "grit",
        london: "grit",
        rome: "grit",

        berlin: "shale",
        madrid: "shale",
        lisbon: "shale",
        amsterdam: "shale",
        brussels: "shale",
        vienna: "shale",
        prague: "shale",
        dublin: "shale",
        athens: "shale",

        budapest: "quartz",
        warsaw: "quartz",
        stockholm: "quartz",
        oslo: "quartz",
        copenhagen: "quartz",
        helsinki: "quartz",
        bucharest: "quartz",
        sofia: "quartz",
        zagreb: "quartz",
        belgrade: "quartz",

        bratislava: "silver",
        ljubljana: "silver",
        tallinn: "silver",
        riga: "silver",
        vilnius: "silver",
        reykjavik: "silver",
        kyiv: "silver",
        kiev: "silver",
        tirana: "silver",
        skopje: "silver",
        sarajevo: "silver",
        pristina: "silver",

        podgorica: "gold",
        chisinau: "gold",
        tbilisi: "gold",
        yerevan: "gold",
        baku: "gold",
        minsk: "gold",
        bern: "gold",
        valletta: "gold",
        luxembourg: "gold",
        "andorra la vella": "gold",
        "san marino": "gold",
        monaco: "gold",

        vaduz: "quirk",
        "city of san marino": "quirk",
        longyearbyen: "quirk"
      }
    },
    {
      q: "Name a fruit.",
      hint: "Any fruit, from the common to the strange.",
      answers: {
        apple: "grit",
        banana: "grit",
        orange: "grit",

        grape: "shale",
        strawberry: "shale",
        mango: "shale",
        watermelon: "shale",
        pear: "shale",
        peach: "shale",

        pineapple: "quartz",
        cherry: "quartz",
        lemon: "quartz",
        lime: "quartz",
        kiwi: "quartz",
        plum: "quartz",
        blueberry: "quartz",
        raspberry: "quartz",
        coconut: "quartz",
        grapefruit: "quartz",

        pomegranate: "silver",
        papaya: "silver",
        apricot: "silver",
        fig: "silver",
        avocado: "silver",
        melon: "silver",
        cranberry: "silver",
        nectarine: "silver",
        blackberry: "silver",

        guava: "gold",
        lychee: "gold",
        "passion fruit": "gold",
        "dragon fruit": "gold",
        persimmon: "gold",
        quince: "gold",
        starfruit: "gold",
        tamarind: "gold",
        plantain: "gold",
        "custard apple": "gold",

        rambutan: "quirk",
        mangosteen: "quirk",
        durian: "quirk",
        jackfruit: "quirk",
        cherimoya: "quirk",
        salak: "quirk",
        longan: "quirk",
        sapodilla: "quirk",
        breadfruit: "quirk",
        "african horned melon": "quirk"
      }
    },
    {
      q: "Name a film that won Best Picture.",
      hint: "Any winner of the Academy Award for Best Picture.",
      answers: {
        titanic: "grit",
        "the godfather": "grit",

        "forrest gump": "shale",
        gladiator: "shale",
        rocky: "shale",
        "the departed": "shale",
        braveheart: "shale",

        parasite: "quartz",
        moonlight: "quartz",
        oppenheimer: "quartz",
        "everything everywhere all at once": "quartz",
        "the lord of the rings the return of the king": "quartz",
        "slumdog millionaire": "quartz",
        "american beauty": "quartz",
        "the silence of the lambs": "quartz",

        birdman: "silver",
        "12 years a slave": "silver",
        spotlight: "silver",
        "the shape of water": "silver",
        "green book": "silver",
        nomadland: "silver",
        casablanca: "silver",
        "gone with the wind": "silver",
        "ben hur": "silver",
        "lawrence of arabia": "silver",

        "the artist": "gold",
        "the hurt locker": "gold",
        "no country for old men": "gold",
        crash: "gold",
        chicago: "gold",
        "a beautiful mind": "gold",
        "shakespeare in love": "gold",
        "the english patient": "gold",
        "out of africa": "gold",
        amadeus: "gold",
        gandhi: "gold",
        "chariots of fire": "gold",
        "the deer hunter": "gold",
        "annie hall": "gold",

        coda: "quirk",
        cimarron: "quirk",
        cavalcade: "quirk",
        "the great ziegfeld": "quirk",
        "going my way": "quirk",
        "the lost weekend": "quirk",
        "all the king s men": "quirk",
        gigi: "quirk",
        "tom jones": "quirk",
        "a man for all seasons": "quirk",
        "in the heat of the night": "quirk",
        oliver: "quirk",
        "midnight cowboy": "quirk",
        patton: "quirk"
      }
    },
    {
      q: "Name a musical instrument.",
      hint: "Anything played to make music.",
      answers: {
        guitar: "grit",
        piano: "grit",
        drums: "grit",

        violin: "shale",
        flute: "shale",
        trumpet: "shale",
        saxophone: "shale",
        cello: "shale",
        bass: "shale",

        clarinet: "quartz",
        trombone: "quartz",
        tuba: "quartz",
        harp: "quartz",
        banjo: "quartz",
        ukulele: "quartz",
        harmonica: "quartz",
        viola: "quartz",
        oboe: "quartz",
        bassoon: "quartz",

        accordion: "silver",
        mandolin: "silver",
        sitar: "silver",
        bagpipes: "silver",
        xylophone: "silver",
        marimba: "silver",
        "french horn": "silver",
        recorder: "silver",
        organ: "silver",
        harpsichord: "silver",

        theremin: "gold",
        didgeridoo: "gold",
        bouzouki: "gold",
        kalimba: "gold",
        duduk: "gold",
        erhu: "gold",
        shamisen: "gold",
        balalaika: "gold",
        concertina: "gold",
        lute: "gold",

        "glass harmonica": "quirk",
        "ondes martenot": "quirk",
        "hurdy gurdy": "quirk",
        kora: "quirk",
        berimbau: "quirk",
        mbira: "quirk",
        waterphone: "quirk",
        dulcimer: "quirk",
        clavichord: "quirk",
        "jaw harp": "quirk"
      }
    }
  ]
};

/* ===== game.js ===== */
/* QUIRK game logic. Plain browser JavaScript, no build step. */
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
  var QUESTIONS = DATA.questions;
  var TODAY = new Date().toISOString().slice(0, 10);

  function $(id) { return document.getElementById(id); }

  var screens = {
    start: $("screen-start"),
    dive: $("screen-dive"),
    end: $("screen-end")
  };

  var run = { index: 0, points: 0, results: [], phase: "idle", tick: 0, timeout: 0 };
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

  /* Accept "the godfather", "godfather" and "The Godfather" for the same key. */
  function tierFor(question, raw) {
    var key = norm(raw);
    if (!key) { return null; }
    var id = question.answers[key];
    if (!id && key.slice(0, 4) === "the ") { id = question.answers[key.slice(4)]; }
    if (!id) { id = question.answers["the " + key]; }
    if (!id) { return null; }
    return { id: id, tier: TIERS[id] };
  }

  function depthOf(points) { return points * METRES_PER_POINT; }

  function metres(value) { return value.toLocaleString("en-US") + " m"; }

  function zoneFor(depth) {
    if (window.Art && window.Art.zoneAt) { return window.Art.zoneAt(depth); }
    return { name: "the entrance", note: "Daylight is still behind you." };
  }

  function noteZone(depth) {
    var zone = zoneFor(depth);
    var label = $("zone-now");
    label.textContent = zone.name;
    if (zone.name === lastZone) { return; }
    lastZone = zone.name;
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
    run = { index: 0, points: 0, results: [], phase: "idle", tick: 0, timeout: 0 };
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

  function refuse(text) {
    $("hint").textContent = "\u201c" + text + "\u201d is not in the answer list. Try another answer. The clock keeps running.";
    $("hint").classList.add("warn");
    window.setTimeout(function () { $("hint").classList.remove("warn"); }, 900);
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
    saveRun({ date: TODAY, dive: DATA.dive, points: run.points, depth: depth, results: run.results });
    renderEnd(depth);
    show("end");
    if (window.Art) {
      window.Art.setDepth(depth);
      window.Art.mood(depth > 0 ? "cheer" : "sad");
    }
    countUp(depth);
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
    run.results.forEach(function (result) {
      var li = document.createElement("li");
      var chip = document.createElement("span");
      var answer = document.createElement("span");
      var tier = document.createElement("span");

      chip.className = "chip " + (result.tier ? TIERS[result.tier].css : "tier-miss");
      answer.className = "r-answer";
      answer.textContent = result.answer || "no answer";
      var sub = document.createElement("small");
      sub.textContent = result.question;
      answer.appendChild(sub);

      tier.className = "r-tier" + (result.tier ? "" : " miss");
      tier.textContent = result.tier
        ? TIERS[result.tier].name + " +" + result.points
        : "0 pts";

      li.appendChild(chip);
      li.appendChild(answer);
      li.appendChild(tier);
      list.appendChild(li);
    });

    $("end-note").textContent = "Next dive tomorrow. Same questions for everyone.";
  }

  function shareText() {
    var names = run.results.map(function (result) {
      return result.tier ? TIERS[result.tier].name : "Miss";
    }).join(" · ");
    return "QUIRK #" + DATA.dive + " — " + metres(depthOf(run.points)) + "\n" + names + "\nhttps://quir.k.vu";
  }

  function copyShare() {
    var text = shareText();
    var button = $("btn-share");

    function done(ok) {
      button.textContent = ok ? "Copied" : "Select and copy";
      window.setTimeout(function () { button.textContent = "Copy result"; }, 1600);
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(false); });
      return;
    }

    var field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    var ok = false;
    try { ok = document.execCommand("copy"); } catch (error) { ok = false; }
    document.body.removeChild(field);
    done(ok);
  }

  /* ---------- storage ---------- */

  function saveRun(value) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(value)); } catch (error) { /* private mode */ }
  }

  function loadRun() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) { return null; }
      var value = JSON.parse(raw);
      return value && value.date === TODAY ? value : null;
    } catch (error) {
      return null;
    }
  }

  /* ---------- boot ---------- */

  function boot() {
    if (window.Art) { window.Art.init($("cave")); }
    buildFuse();
    $("dive-label").textContent = "Dive #" + DATA.dive;

    var saved = loadRun();
    if (saved) {
      run.points = saved.points;
      run.results = saved.results || [];
      renderEnd(saved.depth);
      $("end-eyebrow").textContent = "Today's dive is done";
      show("end");
      if (window.Art) { window.Art.setDepth(saved.depth); }
    } else {
      show("start");
      if (window.Art) { window.Art.reset(); }
    }

    $("btn-start").addEventListener("click", start);
    $("btn-next").addEventListener("click", next);
    $("btn-share").addEventListener("click", copyShare);

    $("answer-form").addEventListener("submit", function (event) {
      event.preventDefault();
      submit();
    });

    /* Repeat visits load from the cache. Registered late so it never competes
       with the first question. */
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", function () {
        window.setTimeout(function () {
          navigator.serviceWorker.register("./sw.js").catch(function () {});
        }, 4000);
      });
    }
  }

  boot();
})();
