/* Cohabitt — service worker (application installable)
   - Pages : réseau d'abord, copie en cache si hors ligne.
   - Fichiers du site (CSS, JS, images, polices) : cache d'abord, mis à jour en arrière-plan.
   - Jamais de cache pour Supabase, les paiements, les requêtes POST ou les autres sites (hors polices). */
const VERSION = 'cohabitt-v1';
const SHELL = ['/', '/index.html', '/404.html', '/styles.css', '/script.js', '/assets/icons.js', '/assets/cohabitt-logo.webp', '/assets/pwa-192.png', '/manifest.webmanifest'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL).catch(() => {})).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

const isFont = url => /(^|\.)fontshare\.com$/.test(url.hostname);
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const same = url.origin === self.location.origin;
  if (!same && !isFont(url)) return;                      // Supabase, paiements, WhatsApp… : toujours en direct
  if (same && (url.pathname.startsWith('/admin') || url.pathname.startsWith('/connexion-admin') || url.pathname.startsWith('/api/'))) return;

  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then(r => r || caches.match('/index.html'))));
    return;
  }
  e.respondWith(caches.match(req).then(hit => {
    const net = fetch(req).then(res => {
      if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => hit);
    return hit || net;
  }));
});

/* Rappels envoyés par Cohabitt (fonction push-notify) : affichés sur l'écran du téléphone, même application fermée */
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title || 'Cohabitt', {
    body: d.body || '', icon: '/assets/pwa-192.png', lang: 'fr', tag: d.tag || 'cohabitt', renotify: true, data: { url: d.url || '/' },
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data && e.notification.data.url || '/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async list => {
    const w = list.find(c => new URL(c.url).origin === self.location.origin && !/^\/(admin|connexion-admin)/.test(new URL(c.url).pathname));
    if (w) { try { await w.focus(); if (await w.navigate(url.href)) return; } catch {} }
    return self.clients.openWindow(url.href);
  }));
});
