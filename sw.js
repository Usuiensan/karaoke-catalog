'use strict';
/* カラオケ目録 Service Worker
   シェル: キャッシュ優先 / data/index.json: ネットワーク優先 /
   data-*.json: キャッシュ優先（URLに ?v=版 が付くので版ごとに保持） */
const SHELL = 'karaoke-shell-v69';
const DATA = 'karaoke-data-v1';
const SHELL_FILES = ['./', 'index.html', 'app-v69.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(k => ![SHELL, DATA].includes(k)).map(k => caches.delete(k))
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.pathname.endsWith('/data/index.json')) {
    e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
    return;
  }
  if (url.pathname.includes('/data/data-')) {
    e.respondWith(caches.open(DATA).then(async c => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const resp = await fetch(e.request);
      if (resp.ok) c.put(e.request, resp.clone());
      return resp;
    }));
    return;
  }
  // シェルはネットワーク優先（更新を即反映）、失敗時キャッシュ
  e.respondWith(fetch(e.request).then(resp => {
    if (resp.ok) {
      const copy = resp.clone();
      caches.open(SHELL).then(c => c.put(e.request, copy));
    }
    return resp;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
