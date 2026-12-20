// Service worker: lets Math Mutt run offline once it has been opened.
// Bump VERSION whenever you publish changed files, so players get the new ones.
const VERSION = 'mutt-1.10.0';
const FILES = [
  "./",
  "index.html",
  "assets/icons/apple-touch-icon.png",
  "assets/icons/favicon-32.png",
  "assets/icons/icon-192.png",
  "assets/icons/icon-512.png",
  "assets/icons/icon-maskable-512.png",
  "assets/sprites/dog_dance_96.png",
  "assets/sprites/dog_idle.png",
  "assets/sprites/dog_munch.png",
  "assets/sprites/dog_stunned.png",
  "assets/sprites/dog_walk_down.png",
  "assets/sprites/dog_walk_left.png",
  "assets/sprites/dog_walk_right.png",
  "assets/sprites/dog_walk_up.png",
  "assets/sprites/enemy_sasquatch_dig1.png",
  "assets/sprites/enemy_sasquatch_down.png",
  "assets/sprites/enemy_sasquatch_left.png",
  "assets/sprites/enemy_sasquatch_right.png",
  "assets/sprites/enemy_sasquatch_up.png",
  "assets/sprites/enemy_goblin_down.png",
  "assets/sprites/enemy_goblin_left.png",
  "assets/sprites/enemy_goblin_right.png",
  "assets/sprites/enemy_goblin_swap.png",
  "assets/sprites/enemy_goblin_up.png",
  "assets/sprites/enemy_robot_down.png",
  "assets/sprites/enemy_robot_left.png",
  "assets/sprites/enemy_robot_right.png",
  "assets/sprites/enemy_robot_up.png",
  "assets/sprites/enemy_wolf_down.png",
  "assets/sprites/enemy_wolf_left.png",
  "assets/sprites/enemy_wolf_right.png",
  "assets/sprites/enemy_wolf_up.png",
  "assets/tiles/dirt.png",
  "assets/tiles/fence.png",
  "assets/tiles/tufts_a.png",
  "assets/tiles/tufts_b.png",
  "data/modes/decimals.json",
  "data/modes/degree.json",
  "data/modes/equals.json",
  "data/modes/equivalent.json",
  "data/modes/evaluate.json",
  "data/modes/factors.json",
  "data/modes/fractions.json",
  "data/modes/index.json",
  "data/modes/inequality.json",
  "data/modes/multiples.json",
  "data/modes/primes.json",
  "data/modes/roots.json",
  "data/modes/solve.json",
  "manifest.webmanifest",
  "src/enemies.js",
  "src/game.js",
  "src/input.js",
  "src/leaderboard.js",
  "src/main.js",
  "src/music.js",
  "src/rules.js",
  "src/storage.js",
  "styles/game.css"
];
// Music is large and optional: cached as well, but a failed download doesn't stop the game working offline.
const MUSIC = ["assets/audio/MathMuttMenu.ogg", "assets/audio/MathMuttTheme.ogg", "assets/audio/MathMuttGameOver.ogg"];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION)
    .then(cache => cache.addAll(FILES).then(() => cache.addAll(MUSIC).catch(() => {})))
    .then(() => self.skipWaiting()));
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
