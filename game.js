'use strict';

const G = {
  state: null,
  player: { x: 0, y: 0, dirX: 0, dirY: 1, attackCd: 0, hurtFlash: 0 },
  keys: {},
  entities: [],
  monsters: [],
  fires: [],
  particles: [],
  floaters: [],
  cam: { x: 0, y: 0 },
  view: { w: 1024, h: 768 },
  world: { w: 2600, h: 1800 },
  running: false,
  lastTime: null,
  time: 0,
  dark: 0,
  ground: null,
  lightCanvas: null,
  toast: null,
  whisperTimer: 10,
  muted: false,
  dom: {},
};

const Sound = {
  ctx: null,
  init() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch (e) {
      this.ctx = null;
    }
  },
  play(freq, duration, type, volume, slideTo) {
    if (!this.ctx || G.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type || 'square';
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + duration);
    gain.gain.setValueAtTime(volume || 0.08, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + duration);
  },
  chop() { this.play(180, 0.09, 'square', 0.07, 90); },
  hit() { this.play(120, 0.12, 'sawtooth', 0.09, 60); },
  craft() { this.play(440, 0.08, 'triangle', 0.08); setTimeout(() => this.play(660, 0.12, 'triangle', 0.08), 90); },
  eat() { this.play(300, 0.1, 'sine', 0.08, 420); },
  hurt() { this.play(90, 0.25, 'sawtooth', 0.12, 40); },
  kill() { this.play(200, 0.3, 'triangle', 0.1, 50); },
  night() { this.play(220, 0.6, 'sine', 0.07, 110); },
  dawn() { this.play(330, 0.4, 'sine', 0.07, 660); },
  death() { this.play(160, 1.2, 'sawtooth', 0.12, 30); },
  win() { this.play(523, 0.2, 'triangle', 0.09); setTimeout(() => this.play(659, 0.2, 'triangle', 0.09), 200); setTimeout(() => this.play(784, 0.5, 'triangle', 0.09), 400); },
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function init() {
  const dom = G.dom;
  dom.canvas = document.getElementById('game');
  dom.ctx = dom.canvas.getContext('2d');
  dom.bars = {
    health: document.getElementById('bar-health'),
    hunger: document.getElementById('bar-hunger'),
    sanity: document.getElementById('bar-sanity'),
  };
  dom.values = {
    health: document.getElementById('val-health'),
    hunger: document.getElementById('val-hunger'),
    sanity: document.getElementById('val-sanity'),
  };
  dom.clock = document.getElementById('clock');
  dom.phaseBar = document.getElementById('phase-bar');
  dom.inventory = document.getElementById('inventory');
  dom.craftButtons = document.getElementById('craft-buttons');
  dom.toast = document.getElementById('toast');
  dom.overlay = document.getElementById('overlay');
  dom.overlayTitle = document.getElementById('overlay-title');
  dom.overlayText = document.getElementById('overlay-text');
  dom.overlayButton = document.getElementById('overlay-button');
  dom.lightCanvas = document.createElement('canvas');

  buildCraftButtons();
  bindEvents();
  resize();
  window.addEventListener('resize', resize);
  Sound.init();
  newGame();
  showStartOverlay();
  requestAnimationFrame(frame);
}

function buildCraftButtons() {
  const container = G.dom.craftButtons;
  container.innerHTML = '';
  for (const recipe of Engine.RECIPES) {
    const btn = document.createElement('button');
    btn.className = 'craft-btn';
    btn.dataset.recipe = recipe.id;
    btn.title = recipe.desc;
    const cost = Object.entries(recipe.cost)
      .map(([res, n]) => n + ' ' + Engine.RESOURCE_LABELS[res])
      .join(' + ');
    btn.innerHTML = '<span class="craft-name">' + recipe.name + '</span><span class="craft-cost">' + cost + '</span>';
    btn.addEventListener('click', () => craftAction(recipe.id));
    container.appendChild(btn);
  }
  const actions = [
    { id: 'eat', label: 'Manger (F)', handler: eatAction },
    { id: 'torch', label: 'Torche (T)', handler: torchAction },
    { id: 'campfire', label: 'Poser feu (C)', handler: campfireAction },
  ];
  for (const action of actions) {
    const btn = document.createElement('button');
    btn.className = 'action-btn';
    btn.id = 'action-' + action.id;
    btn.textContent = action.label;
    btn.addEventListener('click', action.handler);
    container.appendChild(btn);
  }
}

function bindEvents() {
  window.addEventListener('keydown', (e) => {
    G.keys[e.code] = true;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (!G.running || !G.state || G.state.status !== 'playing') return;
    if (e.code === 'KeyF') eatAction();
    if (e.code === 'KeyT') torchAction();
    if (e.code === 'KeyC') campfireAction();
    if (e.code === 'KeyM') toggleMute();
  });
  window.addEventListener('keyup', (e) => {
    G.keys[e.code] = false;
  });
  G.dom.canvas.addEventListener('mousedown', (e) => {
    if (!G.running || !G.state || G.state.status !== 'playing') return;
    const rect = G.dom.canvas.getBoundingClientRect();
    doAttack(e.clientX - rect.left + G.cam.x, e.clientY - rect.top + G.cam.y);
  });
  G.dom.overlayButton.addEventListener('click', () => {
    if (G.state && G.state.status !== 'playing') {
      newGame();
    }
    startGame();
  });
  const muteBtn = document.getElementById('mute-button');
  if (muteBtn) muteBtn.addEventListener('click', toggleMute);
}

function toggleMute() {
  G.muted = !G.muted;
  const btn = document.getElementById('mute-button');
  if (btn) btn.textContent = G.muted ? '🔇' : '🔊';
}

function resize() {
  G.view.w = window.innerWidth;
  G.view.h = window.innerHeight;
  G.dom.canvas.width = G.view.w;
  G.dom.canvas.height = G.view.h;
  G.dom.lightCanvas.width = G.view.w;
  G.dom.lightCanvas.height = G.view.h;
}

function newGame() {
  G.state = Engine.createState();
  G.player = { x: G.world.w / 2, y: G.world.h / 2, dirX: 0, dirY: 1, attackCd: 0, hurtFlash: 0 };
  G.entities = [];
  G.monsters = [];
  G.fires = [];
  G.particles = [];
  G.floaters = [];
  G.keys = {};
  G.time = 0;
  G.dark = 0;
  G.toast = null;
  G.whisperTimer = 10;
  G.running = false;
  G.lastTime = null;
  generateWorld();
  makeGround();
  updateCamera(1);
  updateHud();
}

function generateWorld() {
  const rand = mulberry32(Math.floor(Math.random() * 1e9));
  const counts = { tree: 170, rock: 80, bush: 55, grass: 140 };
  const placed = [];
  const farEnough = (x, y, min) => placed.every((p) => Math.hypot(p.x - x, p.y - y) >= min);
  const tryPlace = (kind, x, y) => {
    const e = { kind, x, y, variant: rand(), hp: 1, alive: true, respawn: 0 };
    e.hp = Engine.gatherHits(G.state, kind);
    G.entities.push(e);
    placed.push(e);
  };
  for (const [kind, count] of Object.entries(counts)) {
    let attempts = 0;
    let done = 0;
    while (done < count && attempts < count * 40) {
      attempts += 1;
      const x = 60 + rand() * (G.world.w - 120);
      const y = 60 + rand() * (G.world.h - 120);
      if (Math.hypot(x - G.world.w / 2, y - G.world.h / 2) < 220) continue;
      if (!farEnough(x, y, 62)) continue;
      tryPlace(kind, x, y);
      done += 1;
    }
  }
  const starters = [
    ['tree', 160], ['tree', 230], ['tree', 300], ['rock', 170], ['rock', 260],
    ['bush', 130], ['bush', 200], ['bush', 280], ['bush', 330],
    ['grass', 110], ['grass', 190], ['grass', 250], ['grass', 310],
  ];
  for (const [kind, radius] of starters) {
    const angle = rand() * Math.PI * 2;
    tryPlace(kind, G.world.w / 2 + Math.cos(angle) * radius, G.world.h / 2 + Math.sin(angle) * radius);
  }
}

function makeGround() {
  const ground = document.createElement('canvas');
  ground.width = G.world.w;
  ground.height = G.world.h;
  const g = ground.getContext('2d');
  const rand = mulberry32(1234);
  g.fillStyle = '#31402c';
  g.fillRect(0, 0, ground.width, ground.height);
  for (let i = 0; i < 900; i++) {
    const x = rand() * ground.width;
    const y = rand() * ground.height;
    const r = 30 + rand() * 90;
    g.fillStyle = rand() > 0.5 ? 'rgba(62,82,50,0.35)' : 'rgba(38,52,36,0.35)';
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 9000; i++) {
    const x = rand() * ground.width;
    const y = rand() * ground.height;
    g.fillStyle = rand() > 0.5 ? 'rgba(90,110,70,0.25)' : 'rgba(25,35,25,0.25)';
    g.fillRect(x, y, 2, 2);
  }
  G.ground = ground;
}

function showStartOverlay() {
  G.dom.overlay.classList.remove('hidden');
  G.dom.overlayTitle.textContent = 'CRÉPUSCULE';
  G.dom.overlayText.innerHTML =
    '<p class="story">Tu t\'éveilles dans une contrée hostile. Survivre <strong>7 jours</strong>, c\'est déjà beaucoup.<br>' +
    'La nuit, les ombres sortent… et ta sanity avec elles.</p>' +
    '<div class="controls-grid">' +
    '<div><kbd>ZQSD</kbd> / <kbd>WASD</kbd> / flèches — se déplacer</div>' +
    '<div><kbd>Clic</kbd> — frapper / récolter</div>' +
    '<div><kbd>F</kbd> — manger des baies</div>' +
    '<div><kbd>T</kbd> — allumer/éteindre la torche</div>' +
    '<div><kbd>C</kbd> — poser un feu de camp</div>' +
    '<div><kbd>M</kbd> — couper le son</div>' +
    '</div>' +
    '<p class="hint">Récolte bois, pierre, herbe et baies. Forge des outils. Tiens bon jusqu\'au dernier lever de soleil.</p>';
  G.dom.overlayButton.textContent = 'Commencer';
}

function startGame() {
  G.dom.overlay.classList.add('hidden');
  G.running = true;
  G.lastTime = null;
  if (Sound.ctx && Sound.ctx.state === 'suspended') Sound.ctx.resume();
  toast('Jour 1 — Récolte, forge, survives !');
}

function frame(t) {
  if (G.lastTime === null) G.lastTime = t;
  const dt = Math.min((t - G.lastTime) / 1000, 0.1);
  G.lastTime = t;
  if (G.running && G.state && G.state.status === 'playing') update(dt);
  else updateAmbient(dt);
  render();
  requestAnimationFrame(frame);
}

function updateAmbient(dt) {
  G.time += dt;
  updateParticles(dt);
}

function update(dt) {
  const state = G.state;
  G.time += dt;
  updatePlayer(dt);
  updateCamera(dt);

  const event = Engine.advanceClock(state, dt);
  if (event) handleClockEvent(event);
  if (state.status !== 'playing') return finishIfOver();

  updateEntities(dt);
  updateMonsters(dt);

  const fx = computeFx();
  Engine.updateVitals(state, dt, fx);
  if (state.status !== 'playing') return finishIfOver();

  const targetDark = state.phase === 'night' ? 0.82 : 0;
  G.dark += (targetDark - G.dark) * Math.min(dt * 1.5, 1);

  if (state.sanity < 40) {
    G.whisperTimer -= dt;
    if (G.whisperTimer <= 0) {
      G.whisperTimer = 6 + Math.random() * 8;
      const whispers = ['…tu devrais partir…', '…elles te voient…', '…la nuit ne finit jamais…', '…reste… reste…', '…tu es seul…'];
      addFloater(G.player.x + (Math.random() - 0.5) * 120, G.player.y - 60, whispers[Math.floor(Math.random() * whispers.length)], '#b39ddb');
    }
  }

  updateParticles(dt);
  updateHud();
}

function finishIfOver() {
  G.running = false;
  const state = G.state;
  G.dom.overlay.classList.remove('hidden');
  if (state.status === 'victory') {
    G.dom.overlayTitle.textContent = 'TU AS SURVÉCU !';
    G.dom.overlayText.innerHTML = '<p class="story">Sept nuits. Sept levers de soleil.<br>La contrée te laisse enfin tranquile… pour l\'instant.</p>';
    G.dom.overlayButton.textContent = 'Rejouer';
    Sound.win();
  } else {
    G.dom.overlayTitle.textContent = 'TU ES MORT…';
    G.dom.overlayText.innerHTML =
      '<p class="story">Les ombres ont eu raison de toi au jour ' + state.day + '.</p>' +
      '<p class="hint">Astuce : une torche et un feu de camp la nuit changent tout. Mange avant que la faim ne soit à zéro.</p>';
    G.dom.overlayButton.textContent = 'Réessayer';
    Sound.death();
  }
  updateHud();
}

function handleClockEvent(event) {
  if (event.type === 'nightfall') {
    toast('La nuit tombe sur le jour ' + event.day + '…');
    Sound.night();
    spawnMonsters(Math.min(2 + event.day, 7));
  } else if (event.type === 'dawn') {
    toast('Le jour se lève — Jour ' + event.day + ' / ' + Engine.CONFIG.TOTAL_DAYS);
    Sound.dawn();
    for (const m of G.monsters) burst(m.x, m.y, '#4a3060', 10);
    G.monsters = [];
  } else if (event.type === 'victory') {
    finishIfOver();
  }
}

function spawnMonsters(n) {
  for (let i = 0; i < n; i++) {
    const angle = Math.random() * Math.PI * 2;
    const d = 420 + Math.random() * 320;
    const x = Engine.clamp(G.player.x + Math.cos(angle) * d, 40, G.world.w - 40);
    const y = Engine.clamp(G.player.y + Math.sin(angle) * d, 40, G.world.h - 40);
    G.monsters.push({ x, y, hp: Engine.CONFIG.MONSTER_HP, attackCd: 0, wobble: Math.random() * 6, speed: 78 + G.state.day * 4 });
    burst(x, y, '#2a1a3a', 8);
  }
}

function updatePlayer(dt) {
  const p = G.player;
  p.attackCd = Math.max(0, p.attackCd - dt);
  p.hurtFlash = Math.max(0, p.hurtFlash - dt * 2);
  let dx = 0;
  let dy = 0;
  const k = G.keys;
  if (k.KeyW || k.KeyZ || k.ArrowUp) dy -= 1;
  if (k.KeyS || k.ArrowDown) dy += 1;
  if (k.KeyA || k.KeyQ || k.ArrowLeft) dx -= 1;
  if (k.KeyD || k.ArrowRight) dx += 1;
  if (dx !== 0 || dy !== 0) {
    const len = Math.hypot(dx, dy);
    dx /= len;
    dy /= len;
    p.dirX = dx;
    p.dirY = dy;
    p.x = Engine.clamp(p.x + dx * Engine.CONFIG.PLAYER_SPEED * dt, 20, G.world.w - 20);
    p.y = Engine.clamp(p.y + dy * Engine.CONFIG.PLAYER_SPEED * dt, 20, G.world.h - 20);
    if (Math.random() < dt * 6) {
      G.particles.push({ x: p.x, y: p.y + 12, vx: (Math.random() - 0.5) * 20, vy: -10, life: 0.5, maxLife: 0.5, color: 'rgba(120,110,90,0.5)', size: 3 });
    }
  }
}

function updateCamera(dt) {
  const targetX = Engine.clamp(G.player.x - G.view.w / 2, 0, Math.max(0, G.world.w - G.view.w));
  const targetY = Engine.clamp(G.player.y - G.view.h / 2, 0, Math.max(0, G.world.h - G.view.h));
  G.cam.x += (targetX - G.cam.x) * Math.min(dt * 6, 1);
  G.cam.y += (targetY - G.cam.y) * Math.min(dt * 6, 1);
}

function updateEntities(dt) {
  for (const e of G.entities) {
    if (!e.alive) {
      e.respawn -= dt;
      if (e.respawn <= 0) {
        e.alive = true;
        e.hp = Engine.gatherHits(G.state, e.kind);
      }
    }
  }
}

function updateMonsters(dt) {
  const p = G.player;
  for (const m of G.monsters) {
    m.wobble += dt * 4;
    m.attackCd = Math.max(0, m.attackCd - dt);
    const d = dist(m, p);
    if (d > 30) {
      const speed = d < 700 ? m.speed : m.speed * 0.4;
      m.x += ((p.x - m.x) / d) * speed * dt;
      m.y += ((p.y - m.y) / d) * speed * dt;
    } else if (m.attackCd <= 0) {
      m.attackCd = Engine.CONFIG.MONSTER_ATTACK_COOLDOWN;
      G.state.health -= Engine.CONFIG.MONSTER_DAMAGE;
      p.hurtFlash = 1;
      Sound.hurt();
      addFloater(p.x, p.y - 30, '-' + Engine.CONFIG.MONSTER_DAMAGE, '#ff5252');
      burst(p.x, p.y, '#c62828', 6);
      if (G.state.health <= 0) {
        G.state.health = 0;
        G.state.status = 'dead';
        finishIfOver();
        return;
      }
    }
  }
}

function computeFx() {
  const state = G.state;
  const p = G.player;
  let nearFire = false;
  let hasLight = state.torchLit;
  for (const f of G.fires) {
    if (dist(f, p) < Engine.CONFIG.NEAR_FIRE_RADIUS) nearFire = true;
    if (dist(f, p) < Engine.CONFIG.FIRE_RADIUS) hasLight = true;
  }
  let monstersNear = 0;
  for (const m of G.monsters) {
    if (dist(m, p) < Engine.CONFIG.MONSTER_SENSE_RADIUS) monstersNear += 1;
  }
  return { isNight: state.phase === 'night', hasLight, nearFire, monstersNear };
}

function doAttack(wx, wy) {
  const p = G.player;
  if (p.attackCd > 0) return;
  p.attackCd = Engine.CONFIG.ATTACK_COOLDOWN;
  const aimLen = Math.hypot(wx - p.x, wy - p.y) || 1;
  p.dirX = (wx - p.x) / aimLen;
  p.dirY = (wy - p.y) / aimLen;

  let target = null;
  let targetDist = Infinity;
  let targetType = null;
  for (const m of G.monsters) {
    const d = Math.hypot(m.x - wx, m.y - wy);
    if (d < 46 && dist(m, p) < 90 && d < targetDist) {
      target = m;
      targetDist = d;
      targetType = 'monster';
    }
  }
  for (const e of G.entities) {
    if (!e.alive) continue;
    const d = Math.hypot(e.x - wx, e.y - wy);
    if (d < 42 && dist(e, p) < 80 && d < targetDist) {
      target = e;
      targetDist = d;
      targetType = 'entity';
    }
  }

  if (!target) {
    burst(p.x + p.dirX * 40, p.y + p.dirY * 40, 'rgba(200,200,180,0.4)', 3);
    return;
  }
  if (targetType === 'monster') hitMonster(target);
  else hitEntity(target);
}

function hitEntity(e) {
  e.hp -= 1;
  Sound.chop();
  const colors = { tree: '#6d4c41', rock: '#9e9e9e', bush: '#c62828', grass: '#7cb342' };
  burst(e.x, e.y, colors[e.kind] || '#888', 5);
  if (e.hp > 0) return;
  e.alive = false;
  e.respawn = Engine.respawnDelay(e.kind);
  const yields = Engine.gatherYield(e.kind);
  const parts = [];
  for (const [res, n] of Object.entries(yields)) {
    G.state.inventory[res] += n;
    parts.push('+' + n + ' ' + Engine.RESOURCE_LABELS[res]);
  }
  addFloater(e.x, e.y - 20, parts.join(' '), '#ffe082');
  updateHud();
}

function hitMonster(m) {
  const dmg = Engine.attackDamage(G.state);
  m.hp -= dmg;
  Sound.hit();
  addFloater(m.x, m.y - 24, '-' + dmg, '#ff8a80');
  burst(m.x, m.y, '#7e57c2', 6);
  if (m.hp <= 0) {
    G.monsters = G.monsters.filter((x) => x !== m);
    G.state.sanity = Engine.clamp(G.state.sanity + Engine.CONFIG.SANITY_KILL_BONUS, 0, Engine.CONFIG.MAX_SANITY);
    addFloater(m.x, m.y - 40, 'Ombre dissipée +' + Engine.CONFIG.SANITY_KILL_BONUS + ' sanity', '#b39ddb');
    burst(m.x, m.y, '#2a1a3a', 16);
    Sound.kill();
  }
}

function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 30 + Math.random() * 90;
    G.particles.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 30,
      life: 0.4 + Math.random() * 0.5,
      maxLife: 0.9,
      color,
      size: 2 + Math.random() * 3,
    });
  }
}

function addFloater(x, y, text, color) {
  G.floaters.push({ x, y, text, color, life: 1.6 });
}

function updateParticles(dt) {
  for (const p of G.particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 120 * dt;
    p.life -= dt;
  }
  G.particles = G.particles.filter((p) => p.life > 0);
  for (const f of G.floaters) {
    f.y -= 24 * dt;
    f.life -= dt;
  }
  G.floaters = G.floaters.filter((f) => f.life > 0);
  if (G.toast) {
    G.toast.timer -= dt;
    if (G.toast.timer <= 0) G.toast = null;
  }
}

function toast(message) {
  G.toast = { message, timer: 3 };
}

function craftAction(id) {
  if (!G.running || !G.state || G.state.status !== 'playing') return;
  const result = Engine.craft(G.state, id);
  if (result.ok) {
    toast(result.recipe.name + ' forge !');
    Sound.craft();
  } else {
    toast('Ressources insuffisantes…');
  }
  updateHud();
}

function eatAction() {
  if (!G.running || !G.state || G.state.status !== 'playing') return;
  const result = Engine.eatBerries(G.state);
  if (result.ok) {
    Sound.eat();
    addFloater(G.player.x, G.player.y - 30, '+' + Engine.CONFIG.BERRY_HUNGER + ' faim', '#ffb74d');
  } else if (result.reason === 'empty') toast('Plus de baies… trouve des buissons !');
  else if (result.reason === 'full') toast('Tu n\'as pas faim.');
  updateHud();
}

function torchAction() {
  if (!G.running || !G.state || G.state.status !== 'playing') return;
  if (!G.state.torchOwned) return toast(' Forge d\'abord une torche (1 bois + 1 herbe).');
  const lit = Engine.toggleTorch(G.state);
  toast(lit ? 'Torche allumée.' : 'Torche éteinte.');
  updateHud();
}

function campfireAction() {
  if (!G.running || !G.state || G.state.status !== 'playing') return;
  if (!Engine.placeCampfire(G.state)) return toast('Aucun feu de camp à poser.');
  G.fires.push({ x: G.player.x, y: G.player.y });
  toast('Feu de camp planté. Sa chaleur apaise la sanity.');
  Sound.craft();
  updateHud();
}

function updateHud() {
  const state = G.state;
  if (!state || !G.dom.bars.health) return;
  const c = Engine.CONFIG;
  setBar('health', state.health, c.MAX_HEALTH);
  setBar('hunger', state.hunger, c.MAX_HUNGER);
  setBar('sanity', state.sanity, c.MAX_SANITY);
  const phaseLabel = state.phase === 'day' ? '☀ Jour' : '🌙 Nuit';
  G.dom.clock.textContent = 'Jour ' + state.day + ' / ' + c.TOTAL_DAYS + ' — ' + phaseLabel;
  const total = state.phase === 'day' ? c.DAY_DURATION : c.NIGHT_DURATION;
  G.dom.phaseBar.style.width = Engine.clamp((state.phaseTimer / total) * 100, 0, 100) + '%';

  const inv = state.inventory;
  G.dom.inventory.innerHTML =
    '<span title="Bois">🪵 ' + inv.wood + '</span>' +
    '<span title="Pierre">🪨 ' + inv.stone + '</span>' +
    '<span title="Herbe">🌿 ' + inv.grass + '</span>' +
    '<span title="Baies">🫐 ' + inv.berries + '</span>';

  for (const btn of G.dom.craftButtons.querySelectorAll('.craft-btn')) {
    btn.disabled = !Engine.canCraft(state, btn.dataset.recipe);
  }
  const eatBtn = document.getElementById('action-eat');
  if (eatBtn) eatBtn.disabled = inv.berries <= 0;
  const torchBtn = document.getElementById('action-torch');
  if (torchBtn) {
    torchBtn.disabled = !state.torchOwned;
    torchBtn.textContent = state.torchLit ? '💡 Torche allumée (T)' : '🕯 Torche (T)';
  }
  const fireBtn = document.getElementById('action-campfire');
  if (fireBtn) {
    fireBtn.disabled = state.campfires <= 0;
    fireBtn.textContent = '🔥 Poser feu (' + state.campfires + ') (C)';
  }
  if (G.dom.toast) {
    if (G.toast) {
      G.dom.toast.textContent = G.toast.message;
      G.dom.toast.classList.remove('hidden');
    } else {
      G.dom.toast.classList.add('hidden');
    }
  }
}

function setBar(name, value, max) {
  G.dom.bars[name].style.width = Engine.clamp((value / max) * 100, 0, 100) + '%';
  G.dom.values[name].textContent = Math.ceil(value);
}

function render() {
  const ctx = G.dom.ctx;
  if (!ctx || !G.ground) return;
  const { w, h } = G.view;
  ctx.save();
  ctx.translate(-Math.round(G.cam.x), -Math.round(G.cam.y));
  ctx.drawImage(G.ground, 0, 0);

  for (const e of G.entities) drawEntity(ctx, e);
  for (const f of G.fires) drawFire(ctx, f);
  for (const m of G.monsters) drawMonster(ctx, m);
  drawPlayer(ctx);
  for (const p of G.particles) {
    ctx.globalAlpha = Engine.clamp(p.life / p.maxLife, 0, 1);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  ctx.font = 'bold 15px system-ui, sans-serif';
  for (const f of G.floaters) {
    ctx.globalAlpha = Engine.clamp(f.life, 0, 1);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  if (G.dark > 0.01) drawLighting(ctx);
  drawSanityVignette(ctx);
  if (G.player.hurtFlash > 0) {
    ctx.fillStyle = 'rgba(198,40,40,' + G.player.hurtFlash * 0.25 + ')';
    ctx.fillRect(0, 0, w, h);
  }
}

function inView(x, y, margin) {
  return x > G.cam.x - margin && x < G.cam.x + G.view.w + margin && y > G.cam.y - margin && y < G.cam.y + G.view.h + margin;
}

function drawEntity(ctx, e) {
  if (!inView(e.x, e.y, 80)) return;
  if (!e.alive) {
    if (e.kind === 'tree') {
      ctx.fillStyle = '#4e342e';
      ctx.fillRect(e.x - 7, e.y - 6, 14, 12);
    } else if (e.kind === 'rock') {
      ctx.fillStyle = '#6d6d6d';
      ctx.beginPath();
      ctx.arc(e.x, e.y, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }
  if (e.kind === 'tree') {
    const sway = Math.sin(G.time * 1.5 + e.variant * 10) * 2;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(e.x, e.y + 16, 20, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5d4037';
    ctx.fillRect(e.x - 6, e.y - 4, 12, 24);
    const greens = ['#2e7d32', '#388e3c', '#1b5e20', '#43a047'];
    ctx.fillStyle = greens[Math.floor(e.variant * greens.length)];
    ctx.beginPath();
    ctx.arc(e.x + sway, e.y - 22, 24, 0, Math.PI * 2);
    ctx.arc(e.x - 14 + sway, e.y - 10, 16, 0, Math.PI * 2);
    ctx.arc(e.x + 14 + sway, e.y - 10, 16, 0, Math.PI * 2);
    ctx.fill();
    if (e.hp < Engine.gatherHits(G.state, 'tree')) {
      ctx.strokeStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath();
      ctx.moveTo(e.x - 4, e.y);
      ctx.lineTo(e.x + 3, e.y + 8);
      ctx.stroke();
    }
  } else if (e.kind === 'rock') {
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(e.x, e.y + 10, 18, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#757575';
    ctx.beginPath();
    ctx.moveTo(e.x - 16, e.y + 8);
    ctx.lineTo(e.x - 10, e.y - 12);
    ctx.lineTo(e.x + 6, e.y - 16);
    ctx.lineTo(e.x + 16, e.y + 2);
    ctx.lineTo(e.x + 10, e.y + 10);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#9e9e9e';
    ctx.beginPath();
    ctx.moveTo(e.x - 8, e.y - 8);
    ctx.lineTo(e.x + 5, e.y - 12);
    ctx.lineTo(e.x + 8, e.y - 2);
    ctx.closePath();
    ctx.fill();
  } else if (e.kind === 'bush') {
    ctx.fillStyle = '#33691e';
    ctx.beginPath();
    ctx.arc(e.x, e.y, 15, 0, Math.PI * 2);
    ctx.arc(e.x - 10, e.y + 5, 10, 0, Math.PI * 2);
    ctx.arc(e.x + 10, e.y + 5, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d32f2f';
    for (let i = 0; i < 4; i++) {
      const a = e.variant * 6 + i * 1.7;
      ctx.beginPath();
      ctx.arc(e.x + Math.cos(a) * 9, e.y + Math.sin(a) * 7, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (e.kind === 'grass') {
    ctx.strokeStyle = '#7cb342';
    ctx.lineWidth = 2;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(e.x + i * 4, e.y + 6);
      ctx.quadraticCurveTo(e.x + i * 5 + Math.sin(G.time + i) * 2, e.y - 4, e.x + i * 6, e.y - 10 - Math.abs(i) * -2);
      ctx.stroke();
    }
  }
}

function drawFire(ctx, f) {
  if (!inView(f.x, f.y, 60)) return;
  ctx.fillStyle = '#4e342e';
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.rotate(0.5);
  ctx.fillRect(-14, -3, 28, 6);
  ctx.rotate(-1);
  ctx.fillRect(-14, -3, 28, 6);
  ctx.restore();
  const flicker = 1 + Math.sin(G.time * 12) * 0.15 + Math.random() * 0.1;
  const grad = ctx.createRadialGradient(f.x, f.y - 8, 2, f.x, f.y - 8, 20 * flicker);
  grad.addColorStop(0, '#fff59d');
  grad.addColorStop(0.5, '#ff9800');
  grad.addColorStop(1, 'rgba(230,81,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(f.x, f.y - 8, 20 * flicker, 0, Math.PI * 2);
  ctx.fill();
  if (Math.random() < 0.3) {
    G.particles.push({ x: f.x + (Math.random() - 0.5) * 10, y: f.y - 14, vx: (Math.random() - 0.5) * 20, vy: -40, life: 0.8, maxLife: 0.8, color: '#ffb74d', size: 2 });
  }
}

function drawMonster(ctx, m) {
  if (!inView(m.x, m.y, 60)) return;
  const wob = Math.sin(m.wobble) * 3;
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(m.x, m.y + 16, 18, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1c1230';
  ctx.beginPath();
  ctx.arc(m.x, m.y + wob * 0.3, 17 + wob * 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ff5252';
  ctx.beginPath();
  ctx.arc(m.x - 6, m.y - 4 + wob * 0.3, 3, 0, Math.PI * 2);
  ctx.arc(m.x + 6, m.y - 4 + wob * 0.3, 3, 0, Math.PI * 2);
  ctx.fill();
  if (m.hp < Engine.CONFIG.MONSTER_HP) {
    ctx.fillStyle = '#330000';
    ctx.fillRect(m.x - 18, m.y - 32, 36, 5);
    ctx.fillStyle = '#ff5252';
    ctx.fillRect(m.x - 18, m.y - 32, 36 * (m.hp / Engine.CONFIG.MONSTER_HP), 5);
  }
}

function drawPlayer(ctx) {
  const p = G.player;
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(p.x, p.y + 16, 13, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#8d6e63';
  ctx.beginPath();
  ctx.arc(p.x, p.y + 4, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f1c27d';
  ctx.beginPath();
  ctx.arc(p.x, p.y - 10, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#263238';
  const ex = p.dirX * 3;
  const ey = p.dirY * 2;
  ctx.beginPath();
  ctx.arc(p.x - 3 + ex, p.y - 11 + ey, 1.6, 0, Math.PI * 2);
  ctx.arc(p.x + 3 + ex, p.y - 11 + ey, 1.6, 0, Math.PI * 2);
  ctx.fill();
  if (G.state.tools.spear) {
    ctx.strokeStyle = '#a1887f';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(p.x - p.dirX * 10, p.y - p.dirY * 10);
    ctx.lineTo(p.x + p.dirX * 30, p.y + p.dirY * 30);
    ctx.stroke();
    ctx.fillStyle = '#b0bec5';
    ctx.beginPath();
    ctx.arc(p.x + p.dirX * 32, p.y + p.dirY * 32, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  if (G.state.torchLit) {
    const hx = p.x - p.dirY * 16;
    const hy = p.y + p.dirX * 16 - 4;
    const flicker = 1 + Math.sin(G.time * 14) * 0.2;
    const grad = ctx.createRadialGradient(hx, hy, 1, hx, hy, 12 * flicker);
    grad.addColorStop(0, '#fff59d');
    grad.addColorStop(1, 'rgba(255,152,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(hx, hy, 12 * flicker, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawLighting(ctx) {
  const lc = G.dom.lightCanvas;
  const lctx = lc.getContext('2d');
  lctx.globalCompositeOperation = 'source-over';
  lctx.clearRect(0, 0, lc.width, lc.height);
  lctx.fillStyle = 'rgba(4,6,24,' + G.dark + ')';
  lctx.fillRect(0, 0, lc.width, lc.height);
  lctx.globalCompositeOperation = 'destination-out';
  const punch = (x, y, radius, strength) => {
    const sx = x - G.cam.x;
    const sy = y - G.cam.y;
    const grad = lctx.createRadialGradient(sx, sy, radius * 0.25, sx, sy, radius);
    grad.addColorStop(0, 'rgba(0,0,0,' + strength + ')');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    lctx.fillStyle = grad;
    lctx.beginPath();
    lctx.arc(sx, sy, radius, 0, Math.PI * 2);
    lctx.fill();
  };
  const p = G.player;
  punch(p.x, p.y, G.state.torchLit ? Engine.CONFIG.TORCH_RADIUS : Engine.CONFIG.LIGHT_RADIUS, 0.95);
  for (const f of G.fires) punch(f.x, f.y, Engine.CONFIG.FIRE_RADIUS, 1);
  lctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(lc, 0, 0);
}

function drawSanityVignette(ctx) {
  const sanity = G.state.sanity;
  if (sanity >= 40) return;
  const intensity = (40 - sanity) / 40;
  const pulse = 0.75 + Math.sin(G.time * 3) * 0.25;
  const grad = ctx.createRadialGradient(G.view.w / 2, G.view.h / 2, Math.min(G.view.w, G.view.h) * 0.3, G.view.w / 2, G.view.h / 2, Math.max(G.view.w, G.view.h) * 0.75);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(24,0,38,' + intensity * 0.75 * pulse + ')');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, G.view.w, G.view.h);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { G, Sound, init, newGame, startGame, update, render, updateHud, doAttack, spawnMonsters, computeFx, craftAction, eatAction, torchAction, campfireAction, handleClockEvent, frame };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
}
