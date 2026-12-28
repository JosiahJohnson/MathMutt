// Startup, screen switching and pop-ups.
import { loadIndex, loadMode, MAX_LEVEL, dirOf } from './rules.js';
import { Game } from './game.js';
import { attachInput, onSwipe } from './input.js';
import * as lb from './leaderboard.js';
import { load, save } from './storage.js';
import * as music from './music.js';

const $ = id => document.getElementById(id);
const screens = [...document.querySelectorAll('.screen')];
const OVERLAYS = ['ovPause', 'ovClear', 'ovOver', 'ovBoard'];
let screen = 'menu';
let overlay = null;           // id of the open pop-up, if any
let history = [];             // [{ screen, overlay, focus }] to go Back to
let modeIndex = null;
let currentMode = null;
let pendingMode = null;
let newEntryId = null;
let updateReady = false;      // a newer version of the game has taken over this page

// ---------- screens and pop-ups ----------
// Every screen and pop-up change goes through here, and the music follows from them:
// gameplay music in a game (quieter while paused), game-over music on the game-over pop-up and the board view
// it opens, menu music everywhere else.
function setOverlay(ov) {
  overlay = ov;
  OVERLAYS.forEach(o => { $(o).hidden = o !== ov; });
  music.setTrack(screen !== 'game' ? 'menu' : ov === 'ovOver' || ov === 'ovBoard' ? 'over' : 'game');
  music.setDucked(ov === 'ovPause');
}
function show(id, ov = null) {
  screens.forEach(s => { s.hidden = s.id !== id; });
  screen = id;
  setOverlay(ov);
  if (id === 'leaders') drawLeaders();
  if (id === 'modes' && modeIndex) drawModes();
  // move focus to the new screen's heading so screen readers announce it
  const heading = $(id).querySelector('h1, h2');
  if (heading && !ov) heading.focus({ preventScroll: true });
}

// keep Tab inside an open pop-up
document.addEventListener('keydown', e => {
  if (e.key !== 'Tab' || !overlay) return;
  const ov = $(overlay);
  const items = [...ov.querySelectorAll('button, input, select, a[href]')].filter(el => !el.disabled && el.offsetParent);
  if (!items.length) return;
  const first = items[0], last = items[items.length - 1];
  if (e.shiftKey && (document.activeElement === first || !ov.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && (document.activeElement === last || !ov.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
});
// focus: what to focus when Back returns to a pop-up (Safari doesn't focus a clicked button by itself)
function go(id, focus = document.activeElement) { history.push({ screen, overlay, focus }); show(id); }
function back() {
  const prev = history.pop() ?? { screen: 'menu' };
  show(prev.screen, prev.overlay);
  if (prev.overlay) prev.focus?.focus();   // e.g. back on the game-over pop-up's leaderboard button
}
document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => go(b.dataset.go)));
document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', back));

// ---------- the game ----------
const game = new Game({
  play: $('play'), board: $('board'), tiles: $('tiles'), texts: $('texts'), pup: $('pup'), toast: $('toast'),
  score: $('sScore'), hi: $('sHi'), level: $('sLevel'), lives: $('lives'), livesM: $('livesM'), rule: $('ruleText'), sr: $('sr'),
}, {
  onLevelClear: showClear,
  onGameOver: showOver,
});

attachInput($('play'), {
  move(dx, dy) { if (screen === 'game' && !overlay) game.move(dx, dy); },
  munch() {
    if (screen !== 'game') return;
    if (overlay === 'ovClear') continueLevel();
    else if (overlay === 'ovBoard') hideBoard();
    else if (!overlay) game.munch();
  },
  pause() {
    if (screen !== 'game') return;
    if (overlay === 'ovPause') resume();
    else if (overlay === 'ovBoard') hideBoard();
    else if (!overlay) pauseGame();
  },
  music: () => toggleMusic(),
});

async function startGame(entry) {
  if (updateReady) {
    // pick up the new version first, then start this mode straight away
    sessionStorage.setItem('startMode', entry.id);
    location.reload();
    return;
  }
  currentMode = entry;
  let data;
  try {
    data = await loadMode(entry, modeIndex.modes);
  } catch (err) {
    alertBox(err.message);
    return;
  }
  $('modeChip').textContent = entry.group === entry.name ? entry.name : `${entry.group} · ${entry.name}`;
  $('ruleMode').textContent = entry.name;
  history = [{ screen: 'menu' }, { screen: 'modes' }];
  document.activeElement?.blur();
  show('game');
  game.start(entry, data, debugOn ? debugLevel : 1);
}

function pickMode(entry) {
  if (!load('seenHowTo', false)) {
    pendingMode = entry;
    go('howto');
    return;
  }
  startGame(entry);
}

$('howtoGo').addEventListener('click', () => {
  save('seenHowTo', true);
  if (pendingMode) { const m = pendingMode; pendingMode = null; startGame(m); }
  else back();
});

// ---------- pause ----------
function pauseGame() {
  if (!game.canPause) return;
  game.pause();
  setOverlay('ovPause');
  $('pResume').focus();
}
function resume() { setOverlay(null); document.activeElement?.blur(); game.resume(); game.announce('Resumed.'); }
document.querySelectorAll('[data-pause]').forEach(b => b.addEventListener('click', pauseGame));
$('pResume').addEventListener('click', resume);
$('pRestart').addEventListener('click', () => startGame(currentMode));
document.addEventListener('visibilitychange', () => {
  if (document.hidden && screen === 'game' && !overlay) pauseGame();
});

// leave the game (from pause or game over) for the main menu, or for mode select with Back going to the main menu
function leaveGame(to) {
  game.stop();
  history = to === 'modes' ? [{ screen: 'menu' }] : [];
  show(to);
}
for (const id of ['pMenu', 'oMenu']) $(id).addEventListener('click', () => leaveGame('menu'));
for (const id of ['pModes', 'oModes']) $(id).addEventListener('click', () => leaveGame('modes'));

// ---------- music on/off ----------
// the same switch sits on the main menu and in the pause pop-up; M toggles it anywhere
function drawMusic() {
  const on = music.isEnabled();
  for (const b of [$('musicBtn'), $('pMusic')]) {
    b.textContent = `Music: ${on ? 'On' : 'Off'}`;
    b.setAttribute('aria-pressed', String(on));
  }
}
function toggleMusic() {
  music.setEnabled(!music.isEnabled());
  drawMusic();
  game.announce(music.isEnabled() ? 'Music on.' : 'Music off.');
}
$('musicBtn').addEventListener('click', toggleMusic);
$('pMusic').addEventListener('click', toggleMusic);
drawMusic();

// ---------- level clear ----------
function showClear({ level, bonus, perfect, extra, nextRule }) {
  $('cTitle').textContent = `Level ${level} complete!`;
  $('cBonus').textContent = `+${bonus.toLocaleString()} bonus`;
  $('cPerfect').hidden = !perfect;
  $('cPerfect').textContent = perfect ? `Perfect! +${perfect.toLocaleString()}` : '';
  $('cExtra').hidden = !extra;
  $('cNext').textContent = nextRule.replace(/ = /g, '\u00a0=\u00a0');
  // dance sprite: largest whole-number scale that fits half the screen width (and keeps the card on screen)
  const s = Math.max(1, Math.min(Math.floor(innerWidth / 2 / 96), Math.floor((innerHeight * 0.4) / 96)));
  $('danceImg').style.setProperty('--ds', s);
  setOverlay('ovClear');
  $('cGo').focus();
}
function continueLevel() {
  setOverlay(null);
  document.activeElement?.blur();
  game.nextLevel();
}
$('cGo').addEventListener('click', continueLevel);

// ---------- game over ----------
function showOver({ won, score, level }) {
  $('oTitle').textContent = won ? 'YOU WIN!' : 'GAME OVER';
  $('oTitle').classList.toggle('win', won);
  $('oScore').textContent = score.toLocaleString();
  $('oLevel').textContent = won ? `You cleared all ${MAX_LEVEL} levels.` : `You reached level ${level}.`;
  // scores go on the local leaderboard automatically, with the date; no name needed
  // games started past level 1 from the debug menu are practice: not saved
  const counts = game.startLevel === 1;
  newEntryId = counts && lb.qualifies(currentMode.id, score) ? lb.addScore(currentMode.id, { score, level }) : null;
  const rank = newEntryId ? lb.getBoard(currentMode.id).findIndex(e => e.id === newEntryId) + 1 : 0;
  $('oMsg').textContent = !counts ? `Debug start at level ${game.startLevel}: score not saved` : rank === 1 ? 'New best score!' : rank ? `#${rank} on the leaderboard` : '';
  $('oSee').hidden = !game.missed.length;    // nothing to show after a win
  setOverlay('ovOver');
  $('oAgain').focus();
}
// the board with the missed answers highlighted, and back to the game-over pop-up
function seeBoard() {
  $('game').classList.add('reviewing');
  setOverlay('ovBoard');
  game.review(true);
  $('bBack').focus();
}
function hideBoard() {
  $('game').classList.remove('reviewing');
  game.review(false);
  setOverlay('ovOver');
  $('oSee').focus();
}
$('oSee').addEventListener('click', seeBoard);
$('ovBoard').addEventListener('click', hideBoard);   // a click anywhere, the button included
$('oAgain').addEventListener('click', () => startGame(currentMode));
// Back from the leaderboard returns to this pop-up (history keeps it)
$('oBoard').addEventListener('click', () => {
  $('lbMode').value = currentMode.id;
  go('leaders', $('oBoard'));
});

// ---------- leaderboard screen ----------
function drawLeaders() {
  const sel = $('lbMode');
  const id = sel.value || currentMode?.id || sel.options[0]?.value;
  sel.value = id;
  const rows = lb.getBoard(id);
  $('lbEmpty').hidden = rows.length > 0;
  $('lbList').hidden = rows.length === 0;
  $('lbList').replaceChildren(...rows.map((r, i) => {
    const li = document.createElement('li');
    if (r.id === newEntryId) li.className = 'new';
    const parts = [['rank', `${i + 1}.`], ['pts', r.score.toLocaleString()], ['when', `${r.date} · level ${r.level}`]];
    for (const [cls, text] of parts) {
      const span = document.createElement('span');
      span.className = cls;
      span.textContent = text;
      li.append(span);
    }
    return li;
  }));
}
$('lbMode').addEventListener('change', drawLeaders);

// ---------- mode select ----------
function drawModes() {
  const groups = new Map();
  for (const m of modeIndex.modes) {
    if (!groups.has(m.group)) groups.set(m.group, []);
    groups.get(m.group).push(m);
  }
  $('modeList').replaceChildren(...[...groups].map(([group, modes]) => {
    const sec = document.createElement('section');
    sec.className = 'mode-group';
    const h = document.createElement('h3');
    h.textContent = group;
    const grid = document.createElement('div');
    grid.className = 'mode-grid';
    for (const m of modes) {
      const b = document.createElement('button');
      b.className = 'btn mode-btn';
      const ready = Boolean(m.file || m.mixed);
      b.disabled = !ready;
      const name = document.createElement('span');
      name.textContent = m.name;
      const beaten = ready && lb.isBeaten(m.id);
      if (beaten) {
        const star = document.createElement('img');
        star.className = 'star';
        star.src = 'assets/icons/star.svg';
        star.alt = '';               // the button's label says it
        name.append(star);
      }
      const note = document.createElement('small');
      const hi = ready ? lb.getHi(m.id) : 0;
      note.textContent = ready ? `Best: ${hi.toLocaleString()}` : 'Coming soon';
      b.append(name, note);
      b.setAttribute('aria-label', ready ? `${m.name}, ${beaten ? `all ${MAX_LEVEL} levels beaten, ` : ''}best score ${hi}` : `${m.name}, coming soon`);
      b.addEventListener('click', () => pickMode(m));
      grid.append(b);
    }
    sec.append(h, grid);
    return sec;
  }));
  $('lbMode').replaceChildren(...modeIndex.modes.filter(m => m.file || m.mixed).map(m => new Option(m.name, m.id)));
}

function alertBox(text) {
  $('loading').hidden = false;
  $('loading').textContent = text;
}

// ---------- install as an app (PWA) ----------
// Works when the game is served from a normal web host (e.g. GitHub Pages); some viewers block it.
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => { /* not allowed here: play online as usual */ });
  // A new version took over: this page still runs the old code but would now load the new data files,
  // which may not match. Reload now, or before the next game if one is being played.
  if (navigator.serviceWorker.controller) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      updateReady = true;
      if (screen !== 'game') location.reload();
    });
  }
}
let installPrompt = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installPrompt = e;
  $('installBtn').hidden = false;
});
$('installBtn').addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => null);
  installPrompt = null;
  $('installBtn').hidden = true;
});
window.addEventListener('appinstalled', () => { $('installBtn').hidden = true; });

// ---------- boot ----------
setOverlay(null);   // the main menu wants the menu music from the first tap
try {
  modeIndex = await loadIndex();
  drawModes();
  $('loading').hidden = true;
  const resume = sessionStorage.getItem('startMode');
  sessionStorage.removeItem('startMode');
  const entry = resume && modeIndex.modes.find(m => m.id === resume);
  if (entry) { history = [{ screen: 'menu' }]; show('modes'); startGame(entry); }
} catch (err) {
  alertBox(`${err.message}. Try reloading the page.`);
}

// test hook: open the page with ?debug to reach the game object from the console
if (new URLSearchParams(location.search).has('debug')) window.pupGame = game;

// ---------- debug menu ----------
// Hidden on the main menu until the player swipes up, up, down, down, left, right, left, right on the dog and title
// (or presses those arrow keys). It picks the starting level; such games don't save scores.
const CODE = ['u', 'u', 'd', 'd', 'l', 'r', 'l', 'r'];
let debugOn = load('debug', false);
let debugLevel = 1;
let entered = [];
function drawDebug() {
  $('debugPanel').hidden = !debugOn;
  $('menu').classList.toggle('code-watch', !debugOn);
  $('dbgLevel').textContent = debugLevel;
  $('dbgDown').disabled = debugLevel <= 1;
  $('dbgUp').disabled = debugLevel >= MAX_LEVEL;
}
function codeStep(d) {
  if (screen !== 'menu' || debugOn) return;
  entered = [...entered, d].slice(-CODE.length);
  if (entered.join() === CODE.join()) {
    debugOn = true; save('debug', true); entered = [];
    drawDebug();
    game.announce('Debug menu unlocked.');
    $('dbgLevel').focus?.();
  }
}
const ARROWS = { ArrowUp: 'u', ArrowDown: 'd', ArrowLeft: 'l', ArrowRight: 'r' };
window.addEventListener('keydown', e => { if (ARROWS[e.key]) codeStep(ARROWS[e.key]); });
onSwipe($('codeArea'), { swipe: (dx, dy) => codeStep(dirOf(dx, dy)[0]) });   // 'up' → 'u' and so on
$('dbgDown').addEventListener('click', () => { debugLevel = Math.max(1, debugLevel - 1); drawDebug(); });
$('dbgUp').addEventListener('click', () => { debugLevel = Math.min(MAX_LEVEL, debugLevel + 1); drawDebug(); });
$('dbgHide').addEventListener('click', () => { debugOn = false; debugLevel = 1; save('debug', false); drawDebug(); });
drawDebug();
