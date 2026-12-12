/* QUIRK cache worker. Repeat visits load from the cache, first visits stay on the network. */
var CACHE = "quirk-v57";
var ASSETS = ["./index.html", "./app.js?v=57", "./fonts/ps2p.woff2?v=57", "./bank.js?v=57", "./fonts/pixelify.woff2?v=57"];

self.addEventListener("install", function (event) {
  event.waitUntil(caches.open(CACHE).then(function (cache) {
    return cache.addAll(ASSETS);
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (key) { return key !== CACHE; }).map(function (key) {
      return caches.delete(key);
    }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") { return; }
  var url = new URL(request.url);
  if (url.origin !== self.location.origin) { return; }

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then(function (response) {
      var copy = response.clone();
      caches.open(CACHE).then(function (cache) { cache.put("./index.html", copy); }).catch(function () {});
      return response;
    }).catch(function () {
      return caches.match("./index.html").then(function (hit) { return hit || Response.error(); }).catch(function () { return Response.error(); });
    }));
    return;
  }

  event.respondWith(caches.match(request).then(function (hit) {
    if (hit) { return hit; }
    return fetch(request).then(function (response) {
      if (response.ok) {
        var copy = response.clone();
        caches.open(CACHE).then(function (cache) { cache.put(request, copy); }).catch(function () {});
      }
      return response;
    });
  }).catch(function () { return fetch(request); }));
});
