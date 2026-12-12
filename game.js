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
      registerWorker();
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

  }

  /* Repeat visits load from the cache. Register after a dive, never during one. */
  function registerWorker() {
    if (registerWorker.done || !("serviceWorker" in navigator)) { return; }
    registerWorker.done = true;
    navigator.serviceWorker.register("./sw.js").catch(function () {});
  }

  boot();
})();
