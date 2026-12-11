/* QUIRK game logic. Plain browser JavaScript, no build step. */
(function () {
  "use strict";

  var TIERS = {
    grit:   { name: "Grit",   points: 10,  emoji: "🪨" },
    shale:  { name: "Shale",  points: 15,  emoji: "⬛" },
    quartz: { name: "Quartz", points: 30,  emoji: "⬜" },
    silver: { name: "Silver", points: 60,  emoji: "🔘" },
    gold:   { name: "Gold",   points: 85,  emoji: "🟡" },
    quirk:  { name: "Quirk",  points: 100, emoji: "💎" }
  };

  var MISS = "❌";
  var METRES_PER_POINT = 10;
  var MAX_DEPTH = 3000;
  var PREVIEW_MS = 3000;
  var ANSWER_MS = 25000;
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

  function zoneFor(metres) {
    if (metres < 100) { return { name: "the entrance", note: "Daylight behind you." }; }
    if (metres < 300) { return { name: "the moss passage", note: "Damp stone. Green light." }; }
    if (metres < 1000) { return { name: "the dark zone", note: "No light reaches here." }; }
    if (metres < 2500) { return { name: "the crystal gallery", note: "The walls sparkle." }; }
    return { name: "the rift", note: "The floor gives way." };
  }

  function metres(value) { return value.toLocaleString("en-US") + " m"; }

  /* ---------- meter ---------- */

  function renderMeter() {
    var depth = Math.min(depthOf(run.points), MAX_DEPTH);
    /* 0 m is the top of the shaft, so the marker moves up as the score falls */
    $("marker").style.bottom = (100 - depth / MAX_DEPTH * 100) + "%";
    $("marker-label").textContent = metres(depth);
    $("depth-now").textContent = metres(depth);
  }

  function setBar(fraction) {
    var bar = $("timer-fill");
    var left = Math.max(0, Math.min(1, fraction));
    bar.style.width = (left * 100) + "%";
    bar.style.background = left < 0.25 ? "#b4552d" : "#f2b544";
  }

  function countdown(ms, done) {
    var start = performance.now();
    cancelAnimationFrame(run.raf);
    function tick(now) {
      var t = Math.min((now - start) / ms, 1);
      setBar(1 - t);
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
    show("dive");
    renderMeter();
    ask();
  }

  function ask() {
    var question = QUESTIONS[run.index];
    run.phase = "preview";

    $("qcount").textContent = "Question " + (run.index + 1) + " of " + QUESTIONS.length;
    $("question").textContent = question.q;
    $("hint").textContent = question.hint || "";
    $("answer").value = "";
    $("answer").disabled = true;
    $("btn-submit").disabled = true;
    $("btn-next").textContent = run.index === QUESTIONS.length - 1 ? "See result" : "Next";
    $("answer-form").classList.remove("hidden");
    $("reveal").classList.add("hidden");
    renderMeter();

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
    setBar(0);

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

    if (hit) {
      $("reveal-tier").textContent = hit.tier.name + " · " + points + " points · +" + metres(depthOf(points));
      $("reveal-line").textContent = "\u201c" + raw + "\u201d counts. " + zoneFor(depthOf(run.points)).note;
    } else if (!raw) {
      $("reveal-tier").textContent = "Out of time · 0 points";
      $("reveal-line").textContent = "No answer. The shaft stays shallow.";
    } else {
      $("reveal-tier").textContent = "Not in the list · 0 points";
      $("reveal-line").textContent = "\u201c" + raw + "\u201d is not one we know. Valid answers can be missing.";
    }

    renderMeter();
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
      var mark = document.createElement("span");
      var answer = document.createElement("span");
      var tier = document.createElement("span");

      mark.textContent = result.tier ? TIERS[result.tier].emoji : MISS;
      answer.className = "r-answer";
      answer.textContent = result.answer || "no answer";
      var sub = document.createElement("small");
      sub.textContent = result.question;
      answer.appendChild(sub);

      tier.className = "r-tier";
      tier.textContent = result.tier
        ? TIERS[result.tier].name + " +" + result.points
        : "0";

      li.appendChild(mark);
      li.appendChild(answer);
      li.appendChild(tier);
      list.appendChild(li);
    });

    $("end-note").textContent = "Next dive tomorrow. Same questions for everyone.";
  }

  function shareText() {
    var row = run.results.map(function (result) {
      return result.tier ? TIERS[result.tier].emoji : MISS;
    }).join("");
    return "QUIRK #" + DATA.dive + " — " + metres(depthOf(run.points)) + "\n" + row;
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
    $("dive-label").textContent = "Dive #" + DATA.dive;

    var saved = loadRun();
    if (saved) {
      run.points = saved.points;
      run.results = saved.results || [];
      renderEnd(saved.depth);
      $("end-eyebrow").textContent = "Today's dive is done";
      show("end");
    } else {
      show("start");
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
