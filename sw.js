// Service worker: lets Polynomial Pup run offline once it has been opened.
// Bump VERSION whenever you publish changed files, so players get the new ones.
const VERSION = 'pup-1.1';
const FILES = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "styles/game.css",
  "src/enemies.js",
  "src/game.js",
  "src/input.js",
  "src/leaderboard.js",
  "src/main.js",
  "src/rules.js",
  "src/storage.js",
  "data/modes/equals.json",
  "data/modes/evaluate.json",
  "data/modes/factors.json",
  "data/modes/index.json",
  "data/modes/multiples.json",
  "data/modes/primes.json",
  "data/modes/solve.json",
  "assets/sprites/dog_dance_96.png",
  "assets/sprites/dog_idle.png",
  "assets/sprites/dog_munch.png",
  "assets/sprites/dog_stunned.png",
  "assets/sprites/dog_walk_down.png",
  "assets/sprites/dog_walk_left.png",
  "assets/sprites/dog_walk_right.png",
  "assets/sprites/dog_walk_up.png",
  "assets/sprites/enemy_cat.png",
  "assets/sprites/enemy_mole.png",
  "assets/sprites/enemy_mower.png",
  "assets/sprites/enemy_squirrel.png",
  "assets/tiles/dirt_dark.png",
  "assets/tiles/dirt_light.png",
  "assets/tiles/fence.png",
  "assets/tiles/grass_dark.png",
  "assets/tiles/grass_light.png",
  "assets/icons/apple-touch-icon.png",
  "assets/icons/favicon-32.png",
  "assets/icons/icon-192.png",
  "assets/icons/icon-512.png",
  "assets/icons/icon-maskable-512.png"
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Serve from the cache straight away, and refresh the cache in the background.
// Google Fonts are cached the same way, so headings and numbers keep their fonts offline.
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const ours = url.origin === self.location.origin;
  const fonts = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!ours && !fonts) return;
  event.respondWith(
    caches.open(VERSION).then(async cache => {
      const cached = await cache.match(req, { ignoreSearch: ours });
      const fresh = fetch(req)
        .then(res => { if (res.ok || res.type === 'opaque') cache.put(req, res.clone()); return res; })
        .catch(() => cached);
      return cached || fresh;
    }),
  );
});
