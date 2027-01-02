// Game state, rules of play and drawing the board.
import { COLS, ROWS, CELLS, MAX_LEVEL, buildLevel, cellLines, digCell, swapCell, dirOf, pickOne } from './rules.js';
import { getHi, setHi, setBeaten } from './leaderboard.js';
import { TYPES, spawnableTypes, maxEnemies, stepMs, WARN_MS, LOOK_MS, FIRST_SPAWN_MS, spawnGapMs, onBoard, leave } from './enemies.js';

const START_LIVES = 3;
const MAX_LIVES = 5;
const POINTS_PER_MUNCH = 10;   // × difficulty step
// Points rise once per difficulty step (every 4 levels), in line with the questions: ×1 on levels 1–4 … ×5 on 17–20.
const LEVELS_PER_STEP = 4;
export const stepOf = level => Math.ceil(level / LEVELS_PER_STEP);
// Extra lives at these scores: about one every 3–4 levels for a typical player. After the list, every 5,000.
const LIFE_AT = [900, 2500, 4800, 7800, 11500];
const LIFE_AFTER_LIST = 5000;
// Speed bonus: time since the level started or the last munch → bonus × level and the word shown with it.
const SPEED_TIERS = [
  { under: 2000, bonus: 10, word: 'Lightning!' },
  { under: 4000, bonus: 6, word: 'Quick!' },
  { under: 7000, bonus: 3, word: 'Nice!' },
  { under: 10000, bonus: 1, word: 'Good!' },
];
const speedTier = ms => SPEED_TIERS.find(t => ms < t.under) ?? null;
const MOVE_MS = 140;
const SAFE_MS = 3000;     // invulnerable after a mistake or hit
const STUN_MS = 1000;   // after a wrong munch or a hit, Pup is stunned and can't move or munch
const MUNCH_MS = 260;

const POSES = {
  idle: 'dog_idle', right: 'dog_walk_right', left: 'dog_walk_left',
  down: 'dog_walk_down', up: 'dog_walk_up', munch: 'dog_munch', stunned: 'dog_stunned',
};
const spriteUrl = name => `assets/sprites/${name}.png`;

// The lawn changes colour every 5 levels: [light cell, dark cell]. Numbers keep 6:1 contrast or better on all of them.
const LAWNS = [
  ['#96ce68', '#86c25c'], // green, levels 1–5
  ['#9cc9ec', '#89bce4'], // blue, 6–10
  ['#c6aee8', '#b89fdf'], // purple, 11–15
  ['#f4a59a', '#ee9488'], // red, 16–20
];
const LEVELS_PER_LAWN = 5;
export const lawnFor = level => LAWNS[Math.min(Math.floor((level - 1) / LEVELS_PER_LAWN), LAWNS.length - 1)];

// Reads maths the way a person would say it.
export const speak = text => String(text)
  .replace(/\(−(\d+)\)/g, ' negative $1').replace(/(^|[^\d)])−/g, '$1 negative ')   // a sign, not a subtraction
  .replace(/−/g, ' minus ').replace(/×/g, ' times ').replace(/÷/g, ' divided by ')
  .replace(/(\d)\/(\d)/g, '$1 over $2').replace(/%/g, ' percent')
  .replace(/\+/g, ' plus ').replace(/=/g, ' equals ').replace(/\s+/g, ' ').trim();
// preload, so a change of picture shows at once
for (const name of [...Object.values(POSES), ...Object.values(TYPES).flatMap(T => Object.values(T.sprites))]) new Image().src = spriteUrl(name);

export class Game {
  constructor(dom, hooks) {
    this.dom = dom;        // { play, board, tiles, texts, pup, toast, score, hi, level, lives, rule }
    this.hooks = hooks;    // { onLevelClear(info), onGameOver(info) }
    this.timers = new Set();
    this.cell = 60;
    this.frame = 8;        // fence width in px; fit() sets both
    this.tileEls = [];
    this.textEls = [];
    for (let i = 0; i < CELLS; i++) {
      const t = document.createElement('div');
      t.className = 'tile ' + ((i % COLS + Math.floor(i / COLS)) % 2 ? 'd' : 'l');
      dom.tiles.append(t);
      this.tileEls.push(t);
      const s = document.createElement('span');
      s.className = 'txt';
      dom.texts.append(s);
      this.textEls.push(s);
    }
    this.t = 0;            // game clock in ms: only runs while play is active
    this.enemies = [];
    new ResizeObserver(() => this.fit()).observe(dom.play);
    // re-measure cell text once the web fonts have arrived
    document.fonts?.ready.then(() => this.fit());
    document.fonts?.addEventListener?.('loadingdone', () => this.fit());
  }

  // Runs the game clock each frame while play is active, and stops by itself when it isn't
  // (menus, pop-ups, game over), so the page can idle. Call after anything that makes play active again.
  run() {
    if (this.looping) return;
    this.looping = true;
    let last = performance.now();
    const loop = now => {
      if (!this.active) { this.looping = false; return; }
      this.t += Math.min(100, now - last);
      last = now;
      this.tick();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  // ---------- run control ----------
  // startLevel > 1 comes from the debug menu; such games don't save scores
  start(mode, data, startLevel = 1) {
    this.clearTimers();
    Object.assign(this, {
      mode, data, level: startLevel, startLevel, score: 0, lives: START_LIVES,
      usedRules: {}, pos: { c: 2, r: 2 }, busy: false, queued: null,
      running: true, paused: false, locked: false, safeUntil: 0,
      livesEarned: 0, nextLifeAt: LIFE_AT[0],
    });
    this.hi = getHi(mode.id);
    this.loadLevel(buildLevel(data, startLevel, this.usedRules));
    this.setPose('idle');
    this.dom.pup.classList.remove('safe');
    this.placePup(true);
    this.drawStats();
    this.run();
  }

  stop() { this.running = false; this.clearTimers(); this.clearEnemies(); }
  pause() { if (this.running) this.paused = true; }
  resume() { this.paused = false; this.run(); }
  get active() { return this.running && !this.paused && !this.locked; }
  get canPause() { return this.running && !this.locked; }

  loadLevel(lv) {
    this.clearEnemies();
    this.rule = lv.rule;
    this.pool = lv.pool;
    this.lastMunchAt = this.t;     // speed-bonus clock restarts each level
    this.stunnedUntil = 0;
    this.levelSlip = false;        // any wrong munch or enemy hit this level rules out the perfect bonus
    const [a, b] = lawnFor(this.level);
    this.dom.board.style.setProperty('--lawn-a', a);
    this.dom.board.style.setProperty('--lawn-b', b);
    this.cells = lv.cells.map(c => ({ ...c, state: 'full' }));   // full | eaten | gone
    // keep "x = 1" together when the rule wraps onto two lines
    this.dom.rule.textContent = this.rule.replace(/ = /g, '\u00a0=\u00a0');
    this.drawBoard();
    this.announce(`Level ${this.level}. Rule: ${speak(this.rule)}. ${this.cellReport()}`);
  }

  nextLevel() {
    this.level += 1;
    this.loadLevel(this.pending);
    this.pending = null;
    this.locked = false;
    this.drawStats();
    this.run();
  }

  // ---------- actions ----------
  move(dx, dy) {
    if (!this.active || this.stunnedUntil) return;
    if (this.busy) { this.queued = () => this.move(dx, dy); return; }
    const c = Math.min(COLS - 1, Math.max(0, this.pos.c + dx));
    const r = Math.min(ROWS - 1, Math.max(0, this.pos.r + dy));
    if (c === this.pos.c && r === this.pos.r) return;
    this.pos = { c, r };
    this.setPose(dirOf(dx, dy));
    this.busy = true;
    this.placePup();
    this.checkHit();
    this.later(MOVE_MS, () => {
      this.busy = false;
      this.setPose(this.stunnedUntil ? 'stunned' : 'idle');
      this.drawHot();
      if (!this.queued) this.announce(this.cellReport());
      this.runQueued();
    });
  }

  munch() {
    if (!this.active || this.stunnedUntil) return;
    if (this.busy) { this.queued = () => this.munch(); return; }
    const i = this.pos.r * COLS + this.pos.c;
    const cell = this.cells[i];
    if (cell.state !== 'full') return;

    const elapsed = this.t - this.lastMunchAt;
    this.lastMunchAt = this.t;     // any munch, right or wrong, restarts the speed clock

    if (cell.correct) {
      cell.state = 'eaten';
      const step = stepOf(this.level);
      const base = POINTS_PER_MUNCH * step;
      const tier = speedTier(elapsed);
      const bonus = tier ? tier.bonus * step : 0;
      const gained = this.addPoints(base + bonus);
      this.popup(i, `+${base + bonus}${tier?.word ? ` ${tier.word}` : ''}`);
      this.flashPose('munch', MUNCH_MS);
      this.drawCell(i);
      this.drawStats();
      this.announce(`Yum, ${speak(cell.text)} fits. Plus ${base + bonus}${bonus ? `, including ${bonus} speed bonus` : ''}. Score ${this.score}.${gained ? ' Extra life!' : ''}`);
      if (this.cells.every(c => !c.correct || c.state !== 'full')) this.levelClear();
      return;
    }

    // wrong munch: remove the value, explain why, lose a life
    cell.state = 'gone';
    this.drawCell(i);
    this.loseLife(cell.why, `Wrong. ${speak(cell.why)}.`);
  }

  // after a wrong munch or an enemy hit: no perfect bonus this level, stunned, then safe for a while
  loseLife(toastText, spokenText) {
    this.levelSlip = true;
    this.lives -= 1;
    this.drawStats();
    this.toast(toastText);
    this.announce(`${spokenText} ${this.livesReport()}`);
    this.stun();
    this.makeSafe();
    if (this.lives <= 0) {
      this.locked = true;
      this.later(STUN_MS, () => this.end(false));
    }
  }

  levelClear() {
    this.locked = true;
    // clear bonus 50 × step, plus 50 × step more for a perfect level (no wrong munches, no hits)
    const bonus = 50 * stepOf(this.level);
    const perfect = this.levelSlip ? 0 : bonus;
    const extra = this.addPoints(bonus + perfect);
    this.drawStats();
    if (this.level >= MAX_LEVEL) { this.later(700, () => this.end(true)); return; }
    this.pending = buildLevel(this.data, this.level + 1, this.usedRules);
    this.later(450, () => this.hooks.onLevelClear({ level: this.level, bonus, perfect, extra, nextRule: this.pending.rule }));
  }

  end(won) {
    this.running = false;
    this.locked = true;
    if (this.startLevel === 1) {
      setHi(this.mode.id, this.score);
      if (won) setBeaten(this.mode.id);
    }
    this.hooks.onGameOver({ won, score: this.score, level: this.level });
  }

  // ---------- board review after game over ----------
  // right answers still on the board
  get missed() { return this.cells.filter(c => c.correct && c.state === 'full'); }

  // on: takes the enemies away and highlights the answers the player missed; off: puts the board back to normal
  review(on) {
    this.reviewing = on;
    if (on) this.clearEnemies();
    this.dom.board.classList.toggle('review', on);
    this.drawBoard();
    if (on) this.announce(`${this.missed.length} left to find for ${speak(this.rule)}: ${this.missed.map(c => speak(c.text)).join(', ')}.`);
  }

  // ---------- enemies ----------
  tick() {
    if (this.safeUntil && this.t >= this.safeUntil) { this.safeUntil = 0; this.dom.pup.classList.remove('safe'); }
    if (this.stunnedUntil && this.t >= this.stunnedUntil) {
      this.stunnedUntil = 0;
      if (!this.busy) this.setPose('idle');
      if (this.safeUntil > this.t) this.dom.pup.classList.add('safe');   // flashing starts after the stun
    }
    // spawn
    if (this.enemies.length < maxEnemies(this.level) && this.t >= this.nextSpawnAt) {
      if (this.spawn()) this.nextSpawnAt = this.t + spawnGapMs();
    }
    // move
    let moved = false;
    for (const e of this.enemies) this.animateAction(e);
    for (const e of [...this.enemies]) {
      if (e.actStart != null) continue;   // still digging or swapping: wait for the picture to finish
      const T = TYPES[e.type];
      if (T.looks && !e.warn && !e.plan && this.t >= e.nextStep - LOOK_MS) {
        // choose the next step early and turn that way, so the player can see where the enemy is going
        e.plan = this.planStep(e);
        this.faceEnemy(e);
      }
      if (this.t < e.nextStep) continue;
      const ms = stepMs(this.level) * T.pace;
      if (e.warn) {
        // warning over: show the enemy just outside the fence, then roll in shortly after
        e.warn.remove(); e.warn = null; e.el.hidden = false;
        e.nextStep = this.t + Math.min(ms * 0.4, 300);
        continue;
      }
      e.nextStep += ms;
      Object.assign(e, e.plan ?? this.planStep(e));
      e.plan = null;
      this.placeEnemy(e);
      moved = true;
      if (onBoard(e)) {
        e.entered = true;
        // stop to dig or swap here? the effect lands partway through the action's frames (see animateAction)
        const A = T.action, here = e.r * COLS + e.c;
        if (A && this.pool && A.wants(this.cells[here]) && (e.acts ?? 0) < A.max && Math.random() < A.chance) {
          e.acts = (e.acts ?? 0) + 1;
          e.actStart = this.t; e.actCell = here;
          e.nextStep = Math.max(e.nextStep, this.t + A.total + (T.looks ? LOOK_MS : 0));
        }
      } else if (e.entered) { this.removeEnemy(e, Math.min(ms, 400)); continue; }
    }
    if (moved) { this.drawHot(); this.checkHit(); }
  }

  // the enemy's next cell { c, r }; also points e.dx, e.dy that way
  planStep(e) {
    return TYPES[e.type].step(e, this.pos, (c, r) => this.cells[r * COLS + c].state === 'full');
  }

  // adds one enemy of a type the level's limits allow; returns false if none can join right now
  spawn(forceType) {
    const types = spawnableTypes(this.level, this.enemies.map(e => e.type));
    if (!forceType && !types.length) return false;
    const type = forceType ?? pickOne(types);
    // don't come in at the same spot as an enemy already on its way in
    let entry = TYPES[type].spawn();
    for (let tries = 0; tries < 8 && this.enemies.some(o => !o.entered && o.c === entry.c && o.r === entry.r); tries++) {
      entry = TYPES[type].spawn();
    }
    const e = { type, ...entry, nextStep: this.t + WARN_MS, entered: false };
    e.el = document.createElement('div');
    e.el.className = 'enemy';
    e.el.hidden = true;
    e.warn = document.createElement('div');
    e.warn.className = 'warn';
    this.dom.board.append(e.el, e.warn);
    this.enemies.push(e);
    this.placeEnemy(e, true);    // also sets its picture for the way it's heading
    const lane = e.side === 'left' || e.side === 'right' ? `row ${e.r + 1}` : `column ${e.c + 1}`;
    this.announce(`${TYPES[type].name} coming from the ${e.side}, ${lane}.`);
    return true;
  }

  // show the picture for the direction of travel (kept while digging or swapping)
  faceEnemy(e) {
    const T = TYPES[e.type];
    const dir = dirOf(e.dx, e.dy);
    if (e.dir === dir || e.actStart != null) return;
    e.dir = dir;
    e.el.style.backgroundImage = `url("${spriteUrl(T.sprites[dir])}")`;
    const big = !!T.big;
    e.el.classList.toggle('big', big);
    e.el.classList.toggle('wide', !big && (dir === 'left' || dir === 'right'));   // side views are 1.5 cells wide
    e.el.classList.toggle('tall', !big && (T.tall ?? []).includes(dir));
  }

  placeEnemy(e, instant = false) {
    const { cell, frame } = this;
    this.faceEnemy(e);
    const T = TYPES[e.type], ms = stepMs(this.level) * T.pace;
    // types that look first finish sliding before they turn, even on the fastest levels
    const glide = Math.min(ms * 0.6, 400, T.looks ? ms - LOOK_MS : Infinity);
    e.el.style.transition = instant ? 'none' : `transform ${glide}ms linear`;
    e.el.style.transform = `translate(${e.c * cell}px, ${e.r * cell}px)`;
    if (e.warn) {
      // red bar flashes on the fence segment where the enemy will enter
      const thick = Math.max(frame + 4, Math.round(cell * 0.14));
      const w = this.dom.board.clientWidth, h = this.dom.board.clientHeight;
      const along = { left: frame + e.r * cell, right: frame + e.r * cell, top: frame + e.c * cell, bottom: frame + e.c * cell }[e.side];
      const box = {
        left: [0, along, thick, cell],
        right: [w - thick, along, thick, cell],
        top: [along, 0, cell, thick],
        bottom: [along, h - thick, cell, thick],
      }[e.side];
      const [x, y, bw, bh] = box;
      Object.assign(e.warn.style, { left: `${x}px`, top: `${y}px`, width: `${bw}px`, height: `${bh}px` });
    }
  }

  // the sasquatch fills an empty cell (eaten or removed) with a new value from the rule's pool
  dig(i) {
    if (this.cells[i].state === 'full' || !this.pool) return false;
    this.cells[i] = { ...digCell(this.pool), state: 'full' };
    this.drawCell(i);
    return true;
  }

  // plays a dig or swap's frames, applies it `at` ms in, then returns to the walking picture
  animateAction(e) {
    const A = TYPES[e.type].action;
    if (!A || e.actStart == null) return;
    const elapsed = this.t - e.actStart;
    if (e.actCell != null && elapsed >= A.at) { this[A.apply](e.actCell); e.actCell = null; this.drawHot(); }
    if (elapsed < A.total) {
      let at = elapsed, frame = null;
      for (const [name, ms] of A.frames) { if (at < ms) { frame = name; break; } at -= ms; }
      // a null frame keeps the walking picture (the pause before the action)
      if (frame && e.frame !== frame) {
        e.frame = frame; e.el.style.backgroundImage = `url("${spriteUrl(frame)}")`;
        if (A.frameClass) e.el.classList.add(A.frameClass);
      }
      return;
    }
    e.actStart = null; e.frame = null; e.dir = null;
    e.el.classList.remove('digging');
    this.placeEnemy(e);        // puts the walking picture back
  }

  // the goblin swaps the value in a full cell for a different one of the same kind (right for right, wrong for wrong)
  swap(i) {
    const old = this.cells[i];
    if (old.state !== 'full' || !this.pool) return false;
    const next = swapCell(this.pool, old);
    if (!next) return false;
    this.cells[i] = { ...next, state: 'full' };
    this.drawCell(i);
    const t = this.textEls[i];
    t.classList.remove('swap');
    void t.offsetWidth;
    t.classList.add('swap');
    return true;
  }

  removeEnemy(e, delay = 0) {
    this.enemies = this.enemies.filter(x => x !== e);
    e.warn?.remove();
    setTimeout(() => e.el.remove(), delay);
  }

  clearEnemies() {
    for (const e of this.enemies) { e.el.remove(); e.warn?.remove(); }
    this.enemies = [];
    this.nextSpawnAt = this.t + FIRST_SPAWN_MS;
    this.drawHot();
  }

  checkHit() {
    if (!this.active || this.safeUntil) return;
    const e = this.enemies.find(x => !x.warn && onBoard(x) && x.c === this.pos.c && x.r === this.pos.r);
    if (!e) return;
    const T = TYPES[e.type];
    if (T.leavesAfterHit) {
      leave(e);
      e.plan = null;      // forget the step it had chosen, and turn towards the exit first
      e.nextStep = Math.max(e.nextStep, this.t + LOOK_MS);
    }
    this.loseLife(T.hitText, T.hitText);
  }

  // ---------- speed bonus ----------
  // floating "+40 Quick!" over a munched cell
  popup(i, text) {
    const { frame } = this;
    const el = document.createElement('div');
    el.className = 'pop';
    el.textContent = text;
    el.style.left = `${frame + (i % COLS + 0.5) * this.cell}px`;
    el.style.top = `${frame + (Math.floor(i / COLS) + 0.2) * this.cell}px`;
    el.style.fontSize = `${Math.max(12, Math.round(this.cell * 0.26))}px`;
    this.dom.board.append(el);
    // keep the whole pop-up inside the board
    const half = el.offsetWidth / 2, boardW = this.dom.board.clientWidth;
    const x = Math.min(Math.max(parseFloat(el.style.left), frame + half), boardW - frame - half);
    el.style.left = `${x}px`;
    setTimeout(() => el.remove(), 950);
  }

  // ---------- points and extra lives ----------
  // Adds points; awards an extra life for each threshold passed. Returns true if a life was gained.
  addPoints(points) {
    this.score += points;
    let gained = false;
    while (this.score >= this.nextLifeAt) {
      this.livesEarned += 1;
      this.nextLifeAt = LIFE_AT[this.livesEarned] ?? this.nextLifeAt + LIFE_AFTER_LIST;
      if (this.lives < MAX_LIVES) { this.lives += 1; gained = true; }
    }
    if (gained && !this.locked) { this.toast('Extra life!'); }
    return gained;
  }

  // ---------- screen-reader text ----------
  cellReport() {
    const cell = this.cells[this.pos.r * COLS + this.pos.c];
    const what = cell.state === 'full' ? speak(cell.text) : 'empty';
    return `${what}. Row ${this.pos.r + 1}, column ${this.pos.c + 1}.`;
  }

  livesReport() {
    return this.lives === 1 ? '1 life left.' : `${this.lives} lives left.`;
  }

  announce(text) {
    const sr = this.dom.sr;
    if (!sr) return;
    sr.textContent = '';
    clearTimeout(this.srTimer);
    this.srTimer = setTimeout(() => { sr.textContent = text; }, 30);
  }

  // ---------- helpers ----------
  // stunned pose for STUN_MS of game time; input is ignored (and anything queued is dropped) until it ends
  stun() {
    this.stunnedUntil = this.t + STUN_MS;
    this.queued = null;
    this.setPose('stunned');
  }

  // Safe from enemies through the stun, then flashing for SAFE_MS once Pup can move again.
  makeSafe() {
    this.safeUntil = Math.max(this.t, this.stunnedUntil || 0) + SAFE_MS;
    if (!this.stunnedUntil) this.dom.pup.classList.add('safe');
  }


  flashPose(pose, ms) {
    this.setPose(pose);
    this.later(ms, () => { if (!this.busy && !this.stunnedUntil) this.setPose('idle'); });
  }

  // side views are 1.5 cells wide and up/down views 1.5 cells tall, all at the idle pose's scale
  setPose(pose) {
    const pup = this.dom.pup;
    pup.style.backgroundImage = `url("${spriteUrl(POSES[pose])}")`;
    pup.classList.toggle('wide', pose === 'left' || pose === 'right');
    pup.classList.toggle('tall', pose === 'up' || pose === 'down');
  }

  runQueued() {
    const q = this.queued;
    this.queued = null;
    if (q) q();
  }

  later(ms, fn) {
    const id = setTimeout(() => { this.timers.delete(id); fn(); }, ms);
    this.timers.add(id);
  }

  clearTimers() {
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear();
  }

  toast(text) {
    const t = this.dom.toast;
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
  }

  // ---------- drawing ----------
  fit() {
    const box = this.dom.play.getBoundingClientRect();
    const hint = this.dom.play.querySelector('.hint');
    const phone = !!(hint && hint.offsetParent);
    // on phones keep the hint plus a strip of free space below the board for thumbs
    const below = phone ? hint.offsetHeight + 18 + 56 : 8;
    const w = box.width, h = box.height - below;
    const frame = Math.round(Math.max(5, Math.min(14, w * 0.014)));
    const cell = Math.max(24, Math.floor(Math.min((w - frame * 2) / COLS, (h - frame * 2) / ROWS)));
    this.cell = cell;
    this.frame = frame;
    this.dom.board.style.setProperty('--cell', `${cell}px`);
    this.dom.board.style.setProperty('--frame', `${frame}px`);
    this.dom.play.style.setProperty('--board-h', `${cell * ROWS + frame * 2}px`);
    this.measurer(true);     // fonts may have changed since last time
    this.textEls.forEach((s, i) => this.sizeText(s, this.cells?.[i]?.text ?? ''));
    this.placePup(true);
    for (const e of this.enemies) this.placeEnemy(e, true);
  }

  // canvas set to the cells' font at 100px, for measuring text; every cell uses the same font
  measurer(refresh = false) {
    if (!this.ctx) this.ctx = document.createElement('canvas').getContext('2d');
    if (refresh || !this.fontSet) {
      this.ctx.font = `700 100px ${getComputedStyle(this.textEls[0]).fontFamily || 'sans-serif'}`;
      this.fontSet = true;
    }
    return this.ctx;
  }

  // largest size (up to 40% of the cell) at which the text fits the cell, measured in the real font
  sizeText(el, text) {
    const per100 = Math.max(1, ...cellLines(text || '0').map(line => this.measurer().measureText(line).width));
    const size = Math.min(this.cell * 0.4, (this.cell * 0.86 * 100) / per100);
    el.style.fontSize = `${Math.floor(size)}px`;
  }

  placePup(instant = false) {
    const pup = this.dom.pup;
    if (instant) pup.style.transition = 'none';
    pup.style.transform = `translate(${this.pos?.c * this.cell || 0}px, ${this.pos?.r * this.cell || 0}px)`;
    if (instant) { void pup.offsetWidth; pup.style.transition = ''; }
  }

  drawBoard() {
    for (let i = 0; i < CELLS; i++) this.drawCell(i);
    this.drawHot();
  }

  drawCell(i) {
    const cell = this.cells[i];
    this.tileEls[i].classList.toggle('eaten', cell.state === 'eaten');
    const s = this.textEls[i];
    const missed = Boolean(this.reviewing && cell.correct && cell.state === 'full');
    this.tileEls[i].classList.toggle('missed', missed);
    s.classList.toggle('missed', missed);
    s.textContent = cell.state === 'full' ? cellLines(cell.text).join('\n') : '';
    this.sizeText(s, cell.text);
  }

  // cells with Pup or an enemy on them draw their number in yellow with an outline
  drawHot() {
    if (!this.pos) return;
    const hot = new Set([this.pos.r * COLS + this.pos.c]);
    for (const e of this.enemies) if (!e.warn && onBoard(e)) hot.add(e.r * COLS + e.c);
    this.textEls.forEach((s, i) => s.classList.toggle('hot', hot.has(i)));
  }

  drawStats() {
    const d = this.dom;
    if (this.score > this.hi) this.hi = this.score;
    d.score.textContent = this.score.toLocaleString();
    d.hi.textContent = this.hi.toLocaleString();
    d.level.textContent = this.level;
    const slots = Math.max(START_LIVES, this.lives);
    // the icons only change when lives do
    if (this.drawnLives === this.lives && this.drawnSlots === slots) return;
    this.drawnLives = this.lives;
    this.drawnSlots = slots;
    const icons = () => Array.from({ length: slots }, (_, i) => {
      const img = document.createElement('img');
      img.src = spriteUrl('dog_idle');
      img.alt = '';
      if (i >= this.lives) img.className = 'lost';
      return img;
    });
    d.lives.replaceChildren(...icons());
    d.livesM?.replaceChildren(...icons());   // compact copy in the phone score bar
    d.lives.setAttribute('aria-label', `${this.lives} lives`);
  }
}
