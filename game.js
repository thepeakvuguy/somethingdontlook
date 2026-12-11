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
  var PREVIEW_MS = 3000;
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

  var run = { index: 0, points: 0, results: [], phase: "idle", raf: 0 };
  var fuseBlocks = [];
  var lastZone = "";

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
      .replace(/\s+/g, " ")
      .replace(/^the /, "");
  }

  function tierFor(question, raw) {
    var key = norm(raw);
    if (!key) { return null; }
    var id = question.answers[key];
    if (!id) { return null; }
    return { id: id, tier: TIERS[id] };
  }

  function depthOf(points) { return points * METRES_PER_POINT; }

  function metres(value) { return value.toLocaleString("en-US") + " m"; }

  function zoneFor(depth) {
    if (depth < 100) { return { name: "the entrance", note: "Daylight is still behind you." }; }
    if (depth < 300) { return { name: "the moss passage", note: "Damp stone and green light." }; }
    if (depth < 1000) { return { name: "the dark zone", note: "No daylight reaches here." }; }
    if (depth < 2500) { return { name: "the crystal gallery", note: "The walls glitter as you pass." }; }
    return { name: "the rift", note: "The rock opens up under you." };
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
    var fuse = $("fuse");
    fuse.innerHTML = "";
    fuseBlocks = [];
    for (var i = 0; i < FUSE_BLOCKS; i++) {
      var block = document.createElement("i");
      fuse.appendChild(block);
      fuseBlocks.push(block);
    }
  }

  function setFuse(fraction) {
    var left = Math.max(0, Math.min(1, fraction));
    var on = Math.ceil(left * FUSE_BLOCKS);
    for (var i = 0; i < fuseBlocks.length; i++) {
      fuseBlocks[i].classList.toggle("spent", i >= on);
    }
    $("fuse").classList.toggle("hot", left < 0.25);
  }

  function countdown(ms, done) {
    var start = performance.now();
    cancelAnimationFrame(run.raf);
    function tick(now) {
      var t = Math.min((now - start) / ms, 1);
      setFuse(1 - t);
      if (t < 1) {
        run.raf = requestAnimationFrame(tick);
      } else {
        done();
      }
    }
    run.raf = requestAnimationFrame(tick);
  }

  /* ---------- round ---------- */

  function start() {
    cancelAnimationFrame(run.raf);
    run = { index: 0, points: 0, results: [], phase: "idle", raf: 0 };
    lastZone = "";
    if (window.Art) { window.Art.reset(); }
    show("dive");
    ask();
  }

  function ask() {
    var question = QUESTIONS[run.index];
    run.phase = "preview";

    $("qcount").textContent = "Question " + (run.index + 1) + " of " + QUESTIONS.length;
    $("question").textContent = question.q;
    $("hint").textContent = question.hint || "";
    $("depth-now").textContent = metres(depthOf(run.points));
    noteZone(depthOf(run.points));
    $("answer").value = "";
    $("answer").disabled = true;
    $("btn-submit").disabled = true;
    $("btn-next").textContent = run.index === QUESTIONS.length - 1 ? "See result" : "Next";
    $("answer-form").classList.remove("hidden");
    $("reveal").classList.add("hidden");
    setFuse(1);
    if (window.Art) { window.Art.reset(); window.Art.mood("idle"); }

    countdown(PREVIEW_MS, openTyping);
  }

  function openTyping() {
    run.phase = "typing";
    $("answer").disabled = false;
    $("btn-submit").disabled = false;
    $("answer").focus();
    countdown(ANSWER_MS, function () {
      if (run.phase === "typing") { submit(); }
    });
  }

  function submit() {
    if (run.phase !== "typing") { return; }
    run.phase = "reveal";
    cancelAnimationFrame(run.raf);
    setFuse(0);

    var question = QUESTIONS[run.index];
    var raw = $("answer").value.trim();
    var hit = tierFor(question, raw);
    var points = hit ? hit.tier.points : 0;

    run.points += points;
    run.results.push({
      question: question.q,
      answer: raw,
      tier: hit ? hit.id : null,
      points: points
    });

    $("answer").disabled = true;
    $("btn-submit").disabled = true;
    $("answer-form").classList.add("hidden");
    $("reveal").classList.remove("hidden");
    $("depth-now").textContent = metres(depthOf(run.points));
    noteZone(depthOf(run.points));

    var stamp = $("reveal-tier");
    stamp.className = "stamp";

    if (hit) {
      stamp.classList.add(hit.tier.css);
      stamp.textContent = hit.tier.name + " · " + points + " pts";
      $("reveal-line").textContent = "\u201c" + raw + "\u201d counts. " + metres(depthOf(points)) + " deeper. " + zoneFor(depthOf(run.points)).note;
      if (window.Art) {
        window.Art.setDepth(depthOf(run.points));
        window.Art.hit(hit.id === "quirk");
      }
    } else if (!raw) {
      stamp.classList.add("tier-miss");
      stamp.textContent = "Out of time · 0 pts";
      $("reveal-line").textContent = "No answer. The shaft stays shallow.";
      if (window.Art) { window.Art.mood("sad"); }
    } else {
      stamp.classList.add("tier-miss");
      stamp.textContent = "Not in the list · 0 pts";
      $("reveal-line").textContent = "\u201c" + raw + "\u201d is not one we know. Valid answers can be missing.";
      if (window.Art) { window.Art.mood("sad"); }
    }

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
    el.textContent = metres(0);
    var timer = window.setInterval(function () {
      step += 1;
      var value = Math.round(target * step / steps);
      el.textContent = metres(value);
      if (step >= steps) { window.clearInterval(timer); }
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

  function clearRun() {
    try { localStorage.removeItem(STORE_KEY); } catch (error) { /* ignore */ }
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
    $("btn-reset").addEventListener("click", function () {
      clearRun();
      start();
    });

    $("answer-form").addEventListener("submit", function (event) {
      event.preventDefault();
      submit();
    });
  }

  boot();
})();
