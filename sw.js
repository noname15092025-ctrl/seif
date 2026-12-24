"use strict";
// Офлайн-режим: файлы приложения кешируются. Сначала сеть (чтобы получать обновления), при отсутствии сети — кеш.
const CACHE = "vault-v326";
const FILES = ["./", "index.html", "s.html", "s.js", "css/base.css", "css/entry.css", "css/shell.css", "css/auth.css", "css/notes.css", "css/list.css", "css/home.css", "css/calendar.css", "css/landing.css", "css/profile.css", "css/windows.css", "css/tasks.css", "css/motion.css", "app/motion.js", "app/demo.js", "app/invite.js", "plan.js", "vault-core.js", "app/core.js", "app/auth.js", "app/passgen.js", "app/types.js", "app/sync.js", "app/entry.js", "app/list.js", "app/home.js", "app/settings.js", "app/transfer.js", "app/start.js", "app/md.js", "app/merge.js", "app/qr.js", "app/loyalty.js", "app/calendar.js", "app/datepicker.js", "app/passkey.js", "app/notes-plus.js", "app/tasks-plus.js", "app/ux-plus.js", "app/devlink.js", "app/app-mode.js", "app/tg-inbox.js", "app/plus.js", "app/limits.js", "app/help-win.js", "app/landing.js","app/live.js", "app/widget.js", "support.js", "help.html", "security.html", "privacy.html", "date-ico.svg", "check-ico.svg", "time-ico.svg", "vendor/zxing.min.js", "argon2.js", "xchacha.js", "argon2-worker.js", "wordlist.js",
  "manifest.webmanifest", "shield.svg", "icon-192.png", "icon-512.png", "apple-touch-icon.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return; // внешние запросы (проверка утечек) не трогаем
  // no-cache: всегда сверяемся с сервером, чтобы получать новую версию сразу после обновления
  e.respondWith(fetch(url.href, { cache: "no-cache", credentials: "same-origin" }).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match("index.html"))));
});
