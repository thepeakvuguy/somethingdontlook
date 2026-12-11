window.Art = (function () {
  "use strict";

  var W = 320;
  var H = 180;

  var view = null;
  var viewCtx = null;
  var buf = null;
  var bctx = null;

  var s = {
    depth: 0,
    shown: 0,
    mood: "idle",
    moodEnd: 0,
    flash: 0,
    shake: 0,
    wipe: 0,
    zone: -1,
    primed: false,
    nextBlink: 2200,
    blinkEnd: 0,
    t: 0
  };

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

  /* One table for the whole game: thresholds, names, notes and colours. */
  var ZONES = [
    { at: 0, name: "the entrance", note: "Daylight is still behind you.", bg: "#1c1610", far: "#332a1c", mid: "#2a2115", near: "#0f0b06", glow: "#ffd489" },
    { at: 100, name: "the moss passage", note: "Damp stone and green light.", bg: "#14190f", far: "#2a3820", mid: "#22301a", near: "#0a0f07", glow: "#b8e07a" },
    { at: 300, name: "the dark zone", note: "No daylight reaches here.", bg: "#0e0d15", far: "#1d1e33", mid: "#161728", near: "#07070d", glow: "#8fb8e8" },
    { at: 1000, name: "the crystal gallery", note: "The walls glitter as you pass.", bg: "#120e24", far: "#241b44", mid: "#1a1434", near: "#080514", glow: "#c39bff" },
    { at: 2500, name: "the rift", note: "The rock opens up under you.", bg: "#160c08", far: "#2a1610", mid: "#1e0f0a", near: "#080302", glow: "#ff8a5c" }
  ];

  function zoneFor(depth) {
    var zone = ZONES[0];
    for (var i = 0; i < ZONES.length; i++) {
      if (depth >= ZONES[i].at) { zone = ZONES[i]; }
    }
    return zone;
  }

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

  var NEWT_PAL = { o: "#17130d", b: "#93b877", l: "#c8dda6", d: "#6b8a51", e: "#12100c", w: "#f6efd9", p: "#c98f86", m: "#3a2f22" };

  var NEWT = {
    idle: anim([
      [
        "...........",
        ".p.......p.",
        "..ooooooo..",
        ".obbbbbbbo.",
        ".obebbbebo.",
        ".obbbbbbbo.",
        "..o.bbb.o..",
        "...o...o...",
        "..........."
      ],
      [
        "...........",
        "p.........p",
        "..ooooooo..",
        ".obbbbbbbo.",
        ".obebbbebo.",
        ".obbbbbbbo.",
        "..o.bbb.o..",
        "..o.....o..",
        "..........."
      ],
      [
        "...........",
        "...........",
        "..ooooooo..",
        ".obbbbbbbo.",
        ".obebbbebo.",
        ".obbbbbbbo.",
        "..o.bbb.o..",
        "...o...o...",
        "...m...m..."
      ],
      [
        "...........",
        ".p.......p.",
        "..ooooooo..",
        ".obbbbbbbo.",
        ".obebbbebo.",
        ".obbbbbbbo.",
        "..o.bbb.om.",
        "...o...o.m."
      ]
    ], NEWT_PAL, 4),

    blink: anim([
      [
        "...........",
        ".p.......p.",
        "..ooooooo..",
        ".obbbbbbbo.",
        ".obdbbbdbo.",
        ".obbbbbbbo.",
        "..o.bbb.o..",
        "...o...o...",
        "..........."
      ],
      [
        "...........",
        "p.........p",
        "..ooooooo..",
        ".obbbbbbbo.",
        ".obbbbbbbo.",
        ".obbbbbbbo.",
        "..o.bbb.o..",
        "..o.....o..",
        "..........."
      ]
    ], NEWT_PAL, 8),

    fall: anim([
      [
        ".p.......p.",
        "..ooooooo..",
        ".obbbbbbbo.",
        ".obwbbbwbo.",
        ".obbbbbbbo.",
        ".o.ooooo.o.",
        "...o...o...",
        "...........",
        "..........."
      ],
      [
        "...........",
        "...........",
        "..ooooooo..",
        ".obbbbbbbo.",
        ".obwbbbwbo.",
        ".obbbbbbbo.",
        ".o.o.b.o.o.",
        "...o...o...",
        "...m...m..."
      ],
      [
        "...........",
        ".p.......p.",
        "..ooooooo..",
        ".obbbbbbbo.",
        ".obwbbbwbo.",
        ".obbbbbbbo.",
        ".o.ooooo.o.",
        "...o...o...",
        "..........."
      ]
    ], NEWT_PAL, 10),

    sad: anim([
      [
        "...........",
        ".p.......p.",
        "..ooooooo..",
        ".obbbbbbbo.",
        ".obdbbbdbo.",
        ".obbbbbdbo.",
        "..o.bbb.o..",
        "...o...o...",
        "..........."
      ],
      [
        "...........",
        ".p.......p.",
        "..ooooooo..",
        ".obbbbbbbo.",
        ".obdbbbdbo.",
        ".obbbbbdbo.",
        "..o.bbb.o..",
        "..o.....o..",
        "..........."
      ]
    ], NEWT_PAL, 3),

    cheer: anim([
      [
        ".p.......p.",
        "..ooooooo..",
        ".obbbbbbbo.",
        ".obebbbebo.",
        ".obbbbbbbo.",
        ".o.ooooo.o.",
        "...o...o...",
        "...m...m...",
        "..........."
      ],
      [
        "p.........p",
        "..ooooooo..",
        ".obbbbbbbo.",
        ".obebbbebo.",
        ".obbbbbbbo.",
        ".o.ooooo.o.",
        "..o.....o..",
        "...m...m...",
        "..........."
      ],
      [
        ".p.......p.",
        "..ooooooo..",
        ".obbbbbbbo.",
        ".obebbbebo.",
        ".obbbbbbbo.",
        ".o.ooooo.o.",
        "..o.....o..",
        "...m...m...",
        "..........."
      ],
      [
        "p.........p",
        "..ooooooo..",
        ".obbbbbbbo.",
        ".obebbbebo.",
        ".obbbbbbbo.",
        ".o.ooooo.o.",
        "...o...o...",
        "..m.....m..",
        "..........."
      ]
    ], NEWT_PAL, 8)
  };

  var LAMP_PAL = { o: "#17130d", m: "#7a6446", h: "#a98f63", g: "#f2b544", y: "#ffe9a8", r: "#c4642a", k: "#2a2118" };

  var LAMP = anim([
    [
      "....o....",
      "....o....",
      "...omo...",
      "..o...o..",
      ".o.ggg.o.",
      ".o.gyg.o.",
      ".o.gyg.o.",
      ".o.ggg.o.",
      "..o...o..",
      "..ommmo..",
      "...oko...",
      "....o...."
    ],
    [
      "....o....",
      "....o....",
      "...omo...",
      "..o...o..",
      ".o.ggg.o.",
      ".o.ggy.o.",
      ".o.gyg.o.",
      ".o.ggg.o.",
      "..o...o..",
      "..ommmo..",
      "...oko...",
      "....o...."
    ],
    [
      "....o....",
      "....o....",
      "...omo...",
      "..o...o..",
      ".o.ggg.o.",
      ".o.gyg.o.",
      ".o.gyy.o.",
      ".o.ggg.o.",
      "..o...o..",
      "..ommmo..",
      "...oko...",
      "....o...."
    ],
    [
      "....o....",
      "....o....",
      "...omo...",
      "..o...o..",
      ".o.ggg.o.",
      ".o.gyg.o.",
      ".o.ggg.o.",
      ".o.gyg.o.",
      "..o...o..",
      "..ommmo..",
      "...oko...",
      "....o...."
    ]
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

  var CRYST_PAL = { o: "#17130d", c: "#8f6dd8", l: "#cbb6f5", w: "#f0e6ff", d: "#5a3f96" };
  var CRYSTAL = anim([
    [
      "....o....",
      "...oco...",
      "..ocwco..",
      ".occlcco.",
      "oclllccco",
      ".occlcco.",
      "..occco..",
      "...ooo...",
      "........."
    ],
    [
      "....o....",
      "...oco...",
      "..ocwco..",
      ".occwcco.",
      "occllwcco",
      ".occlcco.",
      "..occco..",
      "...ooo...",
      "........."
    ],
    [
      "....o....",
      "...oco...",
      "..occo...",
      ".occwcco.",
      "occllccco",
      ".occwcco.",
      "..occco..",
      "...ooo...",
      "........."
    ],
    [
      "....o....",
      "...oco...",
      "..ocwco..",
      ".occlcco.",
      "occlwccco",
      ".occlcco.",
      "..occco..",
      "...ooo...",
      "........."
    ]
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

  /* distant rock face, seen behind the shaft */
  function rockLayer(zone) {
    var c = canvas(W, H * 2);
    var g = c.getContext("2d");
    var rand = seeded(90);
    var x;
    var i;
    var y;

    g.fillStyle = shade(zone.bg, -8);
    g.fillRect(0, 0, W, c.height);

    for (y = 0; y < c.height; y += 1) {
      if (y % 3 !== 0) { continue; }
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

    for (i = 0; i < 220; i++) {
      x = Math.floor(rand() * W);
      y = Math.floor(rand() * c.height);
      g.fillStyle = shade(zone.far, rand() > 0.5 ? -34 : -16);
      g.fillRect(x, y, 1 + Math.floor(rand() * 2), 1);
    }

    return c;
  }

  /* the two shaft walls, scrolling past */
  function wallLayer(zone) {
    var c = canvas(W, H * 2);
    var g = c.getContext("2d");
    var rand = seeded(77);
    var y;
    var x;

    function wallWidth(base, wobble) {
      return Math.round(base + Math.sin(y / 26) * wobble + rand() * wobble * 0.6);
    }

    for (y = 0; y < c.height; y += 1) {
      var lw = wallWidth(W * 0.055, W * 0.012);
      var rw = wallWidth(W * 0.055, W * 0.012);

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
      if (y % 17 === 0) {
        g.fillStyle = shade(zone.near, 6);
        g.fillRect(lw >> 1, y, 1, 3);
        g.fillRect(W - (rw >> 1), y, 1, 3);
      }
    }

    /* outcrops biting into the shaft */
    for (var i = 0; i < 16; i++) {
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

  /* fixed cave ceiling with stalactites, drawn at the top */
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

  var layers = { zone: -1, rock: null, wall: null, ceiling: null };

  function rebuildLayers(zone, index) {
    layers.zone = index;
    layers.rock = rockLayer(zone);
    layers.wall = wallLayer(zone);
    layers.ceiling = ceilingLayer(zone);
  }

  /* ---------------- scene bits ---------------- */

  var rand = seeded(7);
  var motes = [];
  var worms = [];
  var crystals = [];
  var drips = [];
  var dripTimer = 0;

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
  }
  seedScene();

  function drawTiled(layer, offset) {
    var h = layer.height;
    var y = -((offset % h) + h) % h;
    bctx.drawImage(layer, 0, Math.round(y));
    bctx.drawImage(layer, 0, Math.round(y + h));
  }

  function drawRope(x, length, now) {
    var sway = Math.floor(now / 420) % 2 === 0 ? 0 : 1;
    for (var y = 0; y < length; y++) {
      var dx = Math.round(Math.sin(y / 24 + sway * 0.6) * 1.4);
      bctx.fillStyle = y % 4 === 0 ? "#4a3d2a" : "#7a6a4a";
      bctx.fillRect(x + dx, y, 1, 1);
    }
  }

  function drawLamp(now, glowColour, depth) {
    var ceiling = Math.round(H * 0.2);
    var ropeLength = ceiling + Math.min(Math.round(H * 0.22), Math.round(depth / 40) * 2);
    var lx = Math.round(W * 0.12) + Math.round(Math.sin(now / 900));
    drawRope(lx + 8, ropeLength, now);

    var gx = lx + 8;
    var gy = ropeLength + 10;
    var radius = Math.round(W * 0.24);
    var glow = bctx.createRadialGradient(gx, gy, 2, gx, gy, radius);
    glow.addColorStop(0, glowColour);
    glow.addColorStop(1, "rgba(0,0,0,0)");
    bctx.globalAlpha = 0.22;
    bctx.fillStyle = glow;
    bctx.fillRect(gx - radius, gy - radius, radius * 2, radius * 2);
    bctx.globalAlpha = 1;

    var lamp = frameOf(LAMP, now);
    bctx.drawImage(lamp, lx, ropeLength, lamp.width * 2, lamp.height * 2);
  }

  function drawLadder(offset) {
    var gap = Math.max(12, Math.round(W * 0.055));
    var x = W - Math.round(W * 0.17);
    var step = 9;
    var start = -((offset % step) + step) % step;
    bctx.fillStyle = "#3a2c1c";
    bctx.fillRect(x, 0, 2, H);
    bctx.fillRect(x + gap, 0, 2, H);
    for (var y = start; y < H; y += step) {
      bctx.fillStyle = Math.floor((y + offset) / step) % 2 === 0 ? "#4a3a26" : "#33261a";
      bctx.fillRect(x, Math.round(y), gap + 2, 2);
    }
  }

  /* ---------------- zone props ---------------- */

  /* 0-100 m: timber supports and roots */
  function drawBeams(scroll) {
    var spacing = Math.max(70, Math.round(H * 0.42));
    var offset = -((scroll * 0.8) % spacing + spacing) % spacing;
    var left = Math.round(W * 0.19);
    var right = Math.round(W * 0.81);
    for (var y = offset; y < H + spacing; y += spacing) {
      var yy = Math.round(y);
      bctx.fillStyle = "#33230f";
      bctx.fillRect(left, yy, 4, Math.round(H * 0.22));
      bctx.fillRect(right - 4, yy, 4, Math.round(H * 0.22));
      bctx.fillStyle = "#5a3d22";
      bctx.fillRect(left - 3, yy, 10, 3);
      bctx.fillRect(right - 7, yy, 10, 3);
      bctx.fillStyle = "#7a542e";
      bctx.fillRect(left - 3, yy, 10, 1);
      bctx.fillRect(right - 7, yy, 10, 1);
    }
  }

  /* 100-300 m: moss, vines and shallow water */
  function drawVines(now, scroll) {
    var r = seeded(33);
    for (var i = 0; i < 10; i++) {
      var x = Math.round(W * 0.1 + r() * W * 0.8);
      var len = 14 + Math.floor(r() * 46);
      var y0 = Math.round(((r() * H - scroll * 0.7) % H + H) % H);
      for (var y = 0; y < len; y++) {
        var wob = Math.round(Math.sin((y + now / 620) / 6) * 2);
        bctx.fillStyle = y % 7 === 0 ? "#8fc463" : "#3f6b2c";
        bctx.fillRect(x + wob, (y0 + y) % H, 1, 1);
      }
    }
    bctx.fillStyle = "rgba(120,180,140,0.12)";
    bctx.fillRect(0, H - 14, W, 14);
    bctx.fillStyle = "rgba(190,240,210,0.18)";
    bctx.fillRect(0, H - 15, W, 1);
  }

  /* 300-1000 m: webs and cold dust */
  function drawWebs(scroll) {
    var r = seeded(51);
    for (var i = 0; i < 5; i++) {
      var side = i % 2 === 0 ? Math.round(W * 0.1) : Math.round(W * 0.82);
      var x = side + Math.floor(r() * Math.round(W * 0.06));
      var y = Math.round(((r() * H - scroll * 0.6) % H + H) % H);
      bctx.fillStyle = "rgba(160,185,220,0.3)";
      for (var k = 0; k < 8; k++) {
        bctx.fillRect(x + k * 2, y + k, 1, 1);
        bctx.fillRect(x + k * 2, y - k, 1, 1);
        bctx.fillRect(x + k, y + k * 2, 1, 1);
      }
    }
  }

  /* 1000-2500 m: crystal clusters on the walls */
  function drawCrystalWall(now, scroll) {
    var r = seeded(63);
    for (var i = 0; i < 6; i++) {
      var x = i % 2 === 0 ? Math.round(W * 0.06) : Math.round(W * 0.86);
      var y = Math.round(((r() * H - scroll * 0.5) % H + H) % H);
      var img = CRYSTAL.frames[(Math.floor(now / 200) + i) % 4];
      bctx.drawImage(img, x, y, img.width * 3, img.height * 3);
    }
  }

  /* 2500 m and deeper: lava seams and embers */
  function drawLava(now, scroll) {
    var r = seeded(71);
    for (var i = 0; i < 5; i++) {
      var x = Math.round(W * (0.08 + r() * 0.84));
      var y = Math.round(((r() * H - scroll * 0.5) % H + H) % H);
      var len = 10 + Math.floor(r() * 22);
      for (var k = 0; k < len; k++) {
        var wob = Math.round(Math.sin((k + now / 900) / 5) * 2);
        bctx.fillStyle = k % 3 === 0 ? "#ff9a3c" : "#c4441c";
        bctx.fillRect(x + wob, (y + k) % H, 1, 1);
        bctx.fillStyle = "rgba(255,154,60,0.12)";
        bctx.fillRect(x + wob - 1, (y + k) % H, 3, 1);
      }
    }
  }

  function drawZoneProps(now, index, scroll) {
    if (index === 0) { drawBeams(scroll); }
    else if (index === 1) { drawVines(now, scroll); }
    else if (index === 2) { drawWebs(scroll); }
    else if (index === 3) { drawCrystalWall(now, scroll); }
    else if (index >= 4) { drawLava(now, scroll); }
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

    bctx.fillStyle = "rgba(0,0,0,0.45)";
    bctx.fillRect(x - 4, H - 31, img.width * 2 + 8, 3);

    bctx.drawImage(img, x, y, img.width * 2, img.height * 2);
  }

  function render(now) {
    var zone = zoneFor(s.shown);
    var index = ZONES.indexOf(zone);
    if (index !== layers.zone) { rebuildLayers(zone, index); }
    if (!s.primed && s.depth > 0) {
      s.primed = true;
      s.zone = index;
    } else if (index !== s.zone) {
      s.zone = index;
      s.wipe = 1;
    }

    var scroll = reduce ? 0 : s.shown / 3000 * 620;

    bctx.fillStyle = shade(zone.bg, -40);
    bctx.fillRect(0, 0, W, H);

    drawTiled(layers.rock, scroll * 0.3);

    var i;
    var img;

    for (i = 0; i < worms.length; i++) {
      var wm = worms[i];
      img = reduce ? GLOW.frames[1] : GLOW.frames[(Math.floor(now / 260) + wm.ph) % 3];
      var wy = ((wm.y - scroll * 0.4) % H + H) % H;
      bctx.drawImage(img, wm.x, Math.round(wy));
    }

    if (index >= 3) {
      for (i = 0; i < crystals.length; i++) {
        var cr = crystals[i];
        img = CRYSTAL.frames[(Math.floor(now / 220) + cr.ph) % 4];
        var cy = ((cr.y - scroll * 0.4) % H + H) % H;
        bctx.drawImage(img, cr.x, Math.round(cy), img.width * 2, img.height * 2);
      }
    }

    drawLadder(scroll * 0.8);
    drawLamp(now, zone.glow, s.shown);

    if (!reduce) {
      dripTimer -= 16;
      if (dripTimer <= 0) {
        dripTimer = 900 + Math.random() * 1400;
        drips.push({ x: Math.round(W * 0.08) + Math.floor(Math.random() * Math.round(W * 0.84)), y: Math.round(H * 0.2), age: 0 });
        if (drips.length > 8) { drips.shift(); }
      }
      for (i = drips.length - 1; i >= 0; i--) {
        var d = drips[i];
        d.age += 16;
        d.y += 1.1;
        img = DRIP.frames[Math.min(2, Math.floor(d.age / 140))];
        bctx.drawImage(img, d.x, Math.round(d.y));
        if (d.y > H) { drips.splice(i, 1); }
      }
    }

    for (i = 0; i < motes.length; i++) {
      var m = motes[i];
      if (!reduce) {
        m.y += m.sp * 0.4;
        if (m.y > H) { m.y = 0; m.x = Math.floor(Math.random() * W); }
      }
      img = DUST.frames[(Math.floor(now / 300) + m.ph) % 4];
      bctx.globalAlpha = 0.65;
      bctx.drawImage(img, m.x, Math.round(m.y));
      bctx.globalAlpha = 1;
    }

    drawNewt(now);

    drawTiled(layers.wall, scroll * 0.8);
    drawZoneProps(now, index, scroll);
    bctx.drawImage(layers.ceiling, 0, 0);

    var vignette = bctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, Math.max(W, H) * 0.7);
    vignette.addColorStop(0, "rgba(0,0,0,0)");
    vignette.addColorStop(1, "rgba(0,0,0,0.62)");
    bctx.fillStyle = vignette;
    bctx.fillRect(0, 0, W, H);

    if (s.wipe > 0) {
      bctx.fillStyle = "rgba(0,0,0," + (s.wipe * 0.85).toFixed(3) + ")";
      bctx.fillRect(0, 0, W, H);
    }

    if (s.flash > 0) {
      bctx.fillStyle = "rgba(255,236,180," + (s.flash * 0.45).toFixed(3) + ")";
      bctx.fillRect(0, 0, W, H);
    }
  }

  function blit() {
    var cw = view.width;
    var ch = view.height;
    var scaleFactor = Math.max(cw / W, ch / H);
    var dw = Math.round(W * scaleFactor);
    var dh = Math.round(H * scaleFactor);
    var dx = Math.round((cw - dw) / 2);
    var dy = Math.round((ch - dh) / 2);
    if (s.shake > 0 && !reduce) {
      dx += Math.round((Math.random() - 0.5) * 3);
      dy += Math.round((Math.random() - 0.5) * 3);
    }
    viewCtx.imageSmoothingEnabled = false;
    viewCtx.fillStyle = "#060504";
    viewCtx.fillRect(0, 0, cw, ch);
    viewCtx.drawImage(buf, dx, dy, dw, dh);
  }

  function loop(now) {
    if (!s.t) { s.t = now; }
    var dt = Math.min(60, now - s.t);
    s.t = now;

    s.shown += (s.depth - s.shown) * Math.min(1, dt / 160);
    if (Math.abs(s.depth - s.shown) < 0.4) { s.shown = s.depth; }

    if (s.mood !== "idle" && now > s.moodEnd) { s.mood = "idle"; }
    if (s.flash > 0) { s.flash = Math.max(0, s.flash - dt / 260); }
    if (s.shake > 0) { s.shake = Math.max(0, s.shake - dt); }
    if (s.wipe > 0) { s.wipe = Math.max(0, s.wipe - dt / 420); }

    if (now > s.nextBlink && now > s.blinkEnd && s.mood === "idle") {
      s.blinkEnd = now + 170;
      s.nextBlink = now + 2400 + Math.random() * 2600;
    }

    render(now);
    blit();
    requestAnimationFrame(loop);
  }

  function resize() {
    s.primed = false;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    view.width = Math.floor(window.innerWidth * dpr);
    view.height = Math.floor(window.innerHeight * dpr);
    viewCtx = view.getContext("2d");
    viewCtx.imageSmoothingEnabled = false;

    var phone = window.innerWidth < 720;
    W = Math.max(150, Math.min(400, Math.round(window.innerWidth / (phone ? 2.4 : 3.6))));
    H = Math.max(150, Math.min(760, Math.round(W * (view.height / view.width))));

    buf.width = W;
    buf.height = H;
    bctx = buf.getContext("2d");
    bctx.imageSmoothingEnabled = false;

    layers.zone = -1;
    seedScene();
  }

  function init(element) {
    view = element;
    buf = canvas(W, H);
    bctx = buf.getContext("2d");
    resize();
    window.addEventListener("resize", resize);
    requestAnimationFrame(loop);
  }

  function setDepth(metres) {
    s.depth = Math.max(0, Math.min(7000, metres));
  }

  function mood(name) {
    s.mood = name;
    s.moodEnd = performance.now() + (name === "cheer" ? 1400 : 900);
  }

  function hit(strong) {
    s.flash = 1;
    if (strong) { s.shake = 260; }
    mood("cheer");
  }

  function reset() {
    s.depth = 0;
    s.shown = 0;
    s.flash = 0;
    s.shake = 0;
    s.wipe = 0;
    s.zone = -1;
    s.primed = false;
    mood("idle");
  }

  return {
    init: init,
    setDepth: setDepth,
    mood: mood,
    hit: hit,
    reset: reset,
    zoneAt: zoneFor
  };
})();
