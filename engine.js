'use strict';

// Moteur de règles pur du jeu « Crépuscule ».
// Aucune dépendance au DOM : ce fichier est testable sous Node.

const CONFIG = {
  TOTAL_DAYS: 7,
  DAY_DURATION: 100,
  NIGHT_DURATION: 70,
  MAX_HEALTH: 100,
  MAX_HUNGER: 100,
  MAX_SANITY: 100,
  HUNGER_DRAIN: 0.32,
  STARVATION_DPS: 2.5,
  HEALTH_REGEN: 0.6,
  HEALTH_REGEN_CONDITIONS: { hunger: 70, sanity: 40 },
  SANITY_DAY_REGEN: 0.9,
  SANITY_NIGHT_DRAIN: 0.45,
  SANITY_DARKNESS_DPS: 1.1,
  SANITY_MONSTER_DPS: 1.6,
  SANITY_FIRE_REGEN: 2.2,
  SANITY_ZERO_DPS: 1.5,
  SANITY_KILL_BONUS: 8,
  BERRY_HUNGER: 22,
  BERRY_SANITY: 6,
  MONSTER_HP: 34,
  MONSTER_DAMAGE: 7,
  MONSTER_ATTACK_COOLDOWN: 1.4,
  FISTS_DAMAGE: 8,
  SPEAR_DAMAGE: 22,
  ATTACK_COOLDOWN: 0.45,
  PLAYER_SPEED: 165,
  LIGHT_RADIUS: 150,
  TORCH_RADIUS: 300,
  FIRE_RADIUS: 260,
  NEAR_FIRE_RADIUS: 180,
  MONSTER_SENSE_RADIUS: 260,
};

const RECIPES = [
  { id: 'axe', name: 'Hache', cost: { wood: 2, grass: 2 }, desc: 'Coupe les arbres deux fois plus vite.' },
  { id: 'pick', name: 'Pic', cost: { wood: 2, stone: 3 }, desc: 'Brise les rochers en un seul coup.' },
  { id: 'spear', name: 'Lance', cost: { wood: 3, stone: 1 }, desc: 'Frappe beaucoup plus fort.' },
  { id: 'torch', name: 'Torche', cost: { wood: 1, grass: 1 }, desc: 'Équipable (T) : de la lumière la nuit.' },
  { id: 'campfire', name: 'Feu de camp', cost: { wood: 3, stone: 3 }, desc: 'Plaçable (C) : lumière et réconfort.' },
];

const RESOURCE_LABELS = { wood: 'Bois', stone: 'Pierre', grass: 'Herbe', berries: 'Baies' };

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function createState() {
  return {
    health: CONFIG.MAX_HEALTH,
    hunger: CONFIG.MAX_HUNGER,
    sanity: CONFIG.MAX_SANITY,
    day: 1,
    phase: 'day',
    phaseTimer: CONFIG.DAY_DURATION,
    inventory: { wood: 0, stone: 0, grass: 0, berries: 2 },
    tools: { axe: false, pick: false, spear: false },
    torchOwned: false,
    torchLit: false,
    campfires: 0,
    status: 'playing',
  };
}

function getRecipe(id) {
  return RECIPES.find((r) => r.id === id) || null;
}

function canCraft(state, id) {
  const recipe = getRecipe(id);
  if (!recipe || state.status !== 'playing') return false;
  if (id === 'torch' && state.torchOwned) return false;
  return Object.entries(recipe.cost).every(([res, n]) => state.inventory[res] >= n);
}

function craft(state, id) {
  if (!canCraft(state, id)) return { ok: false, reason: 'resources' };
  const recipe = getRecipe(id);
  for (const [res, n] of Object.entries(recipe.cost)) state.inventory[res] -= n;
  if (id === 'axe' || id === 'pick' || id === 'spear') state.tools[id] = true;
  if (id === 'torch') state.torchOwned = true;
  if (id === 'campfire') state.campfires += 1;
  return { ok: true, recipe };
}

function toggleTorch(state) {
  if (!state.torchOwned || state.status !== 'playing') return false;
  state.torchLit = !state.torchLit;
  return state.torchLit;
}

function placeCampfire(state) {
  if (state.campfires <= 0 || state.status !== 'playing') return false;
  state.campfires -= 1;
  return true;
}

function eatBerries(state) {
  if (state.status !== 'playing') return { ok: false, reason: 'dead' };
  if (state.inventory.berries <= 0) return { ok: false, reason: 'empty' };
  if (state.hunger >= CONFIG.MAX_HUNGER) return { ok: false, reason: 'full' };
  state.inventory.berries -= 1;
  state.hunger = clamp(state.hunger + CONFIG.BERRY_HUNGER, 0, CONFIG.MAX_HUNGER);
  state.sanity = clamp(state.sanity + CONFIG.BERRY_SANITY, 0, CONFIG.MAX_SANITY);
  return { ok: true };
}

function attackDamage(state) {
  return state.tools.spear ? CONFIG.SPEAR_DAMAGE : CONFIG.FISTS_DAMAGE;
}

function gatherHits(state, kind) {
  if (kind === 'tree') return state.tools.axe ? 2 : 4;
  if (kind === 'rock') return state.tools.pick ? 1 : 4;
  return 1;
}

function gatherYield(kind) {
  if (kind === 'tree') return { wood: 2 };
  if (kind === 'rock') return { stone: 2 };
  if (kind === 'bush') return { berries: 3 };
  if (kind === 'grass') return { grass: 2 };
  return {};
}

function respawnDelay(kind) {
  if (kind === 'tree' || kind === 'rock') return 120;
  if (kind === 'bush') return 45;
  return 60;
}

// fx : { isNight, hasLight, nearFire, monstersNear }
function updateVitals(state, dt, fx) {
  if (state.status !== 'playing') return state;
  const c = CONFIG;

  state.hunger = clamp(state.hunger - c.HUNGER_DRAIN * dt, 0, c.MAX_HUNGER);
  if (state.hunger <= 0) state.health -= c.STARVATION_DPS * dt;

  let sanityDelta;
  const menace = Math.min(fx.monstersNear || 0, 2) * c.SANITY_MONSTER_DPS;
  if (fx.nearFire) {
    sanityDelta = c.SANITY_FIRE_REGEN;
  } else if (fx.isNight) {
    sanityDelta = -c.SANITY_NIGHT_DRAIN - (fx.hasLight ? 0 : c.SANITY_DARKNESS_DPS) - menace;
  } else {
    sanityDelta = c.SANITY_DAY_REGEN - menace;
  }
  state.sanity = clamp(state.sanity + sanityDelta * dt, 0, c.MAX_SANITY);
  if (state.sanity <= 0) state.health -= c.SANITY_ZERO_DPS * dt;

  if (
    state.hunger >= c.HEALTH_REGEN_CONDITIONS.hunger &&
    state.sanity >= c.HEALTH_REGEN_CONDITIONS.sanity &&
    state.health < c.MAX_HEALTH
  ) {
    state.health = clamp(state.health + c.HEALTH_REGEN * dt, 0, c.MAX_HEALTH);
  }

  state.health = Math.min(state.health, c.MAX_HEALTH);
  if (state.health <= 0) {
    state.health = 0;
    state.status = 'dead';
  }
  return state;
}

// Fait avancer l'horloge. Retourne un événement { type } ou null.
function advanceClock(state, dt) {
  if (state.status !== 'playing') return null;
  state.phaseTimer -= dt;
  if (state.phaseTimer > 0) return null;

  if (state.phase === 'day') {
    state.phase = 'night';
    state.phaseTimer += CONFIG.NIGHT_DURATION;
    return { type: 'nightfall', day: state.day };
  }

  if (state.day >= CONFIG.TOTAL_DAYS) {
    state.status = 'victory';
    return { type: 'victory', day: state.day };
  }

  state.day += 1;
  state.phase = 'day';
  state.phaseTimer += CONFIG.DAY_DURATION;
  return { type: 'dawn', day: state.day };
}

const Engine = {
  CONFIG,
  RECIPES,
  RESOURCE_LABELS,
  clamp,
  createState,
  getRecipe,
  canCraft,
  craft,
  toggleTorch,
  placeCampfire,
  eatBerries,
  attackDamage,
  gatherHits,
  gatherYield,
  respawnDelay,
  updateVitals,
  advanceClock,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = Engine;
}
