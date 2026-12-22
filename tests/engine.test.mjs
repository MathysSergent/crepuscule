import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const code = fs.readFileSync(new URL('../engine.js', import.meta.url), 'utf8');
const moduleObj = { exports: {} };
new Function('module', 'exports', code)(moduleObj, moduleObj.exports);
const Engine = moduleObj.exports;
const C = Engine.CONFIG;

test('createState part avec des valeurs saines', () => {
  const s = Engine.createState();
  assert.equal(s.health, 100);
  assert.equal(s.hunger, 100);
  assert.equal(s.sanity, 100);
  assert.equal(s.day, 1);
  assert.equal(s.phase, 'day');
  assert.equal(s.status, 'playing');
  assert.equal(s.inventory.berries, 2);
});

test('craft consomme les ressources et active l’outil', () => {
  const s = Engine.createState();
  s.inventory.wood = 5;
  s.inventory.grass = 3;
  assert.equal(Engine.canCraft(s, 'axe'), true);
  const r = Engine.craft(s, 'axe');
  assert.equal(r.ok, true);
  assert.equal(s.tools.axe, true);
  assert.equal(s.inventory.wood, 3);
  assert.equal(s.inventory.grass, 1);
  assert.equal(Engine.canCraft(s, 'axe'), false);
});

test('craft impossible sans ressources', () => {
  const s = Engine.createState();
  assert.equal(Engine.canCraft(s, 'spear'), false);
  assert.equal(Engine.craft(s, 'spear').ok, false);
  assert.equal(s.tools.spear, false);
});

test('la torche ne se forge qu’une fois', () => {
  const s = Engine.createState();
  s.inventory.wood = 10;
  s.inventory.grass = 10;
  assert.equal(Engine.craft(s, 'torch').ok, true);
  assert.equal(s.torchOwned, true);
  assert.equal(Engine.canCraft(s, 'torch'), false);
  assert.equal(Engine.toggleTorch(s), true);
  assert.equal(s.torchLit, true);
  assert.equal(Engine.toggleTorch(s), false);
});

test('un feu de camp se pose et se consomme', () => {
  const s = Engine.createState();
  s.inventory.wood = 5;
  s.inventory.stone = 5;
  Engine.craft(s, 'campfire');
  assert.equal(s.campfires, 1);
  assert.equal(Engine.placeCampfire(s), true);
  assert.equal(s.campfires, 0);
  assert.equal(Engine.placeCampfire(s), false);
});

test('manger des baies restaure la faim sans dépasser le max', () => {
  const s = Engine.createState();
  s.hunger = 90;
  const r = Engine.eatBerries(s);
  assert.equal(r.ok, true);
  assert.equal(s.hunger, 100);
  assert.equal(s.inventory.berries, 1);
  s.hunger = 100;
  assert.equal(Engine.eatBerries(s).reason, 'full');
  s.inventory.berries = 0;
  s.hunger = 50;
  assert.equal(Engine.eatBerries(s).reason, 'empty');
});

test('les outils changent les coups nécessaires', () => {
  const s = Engine.createState();
  assert.equal(Engine.gatherHits(s, 'tree'), 4);
  assert.equal(Engine.gatherHits(s, 'rock'), 4);
  s.tools.axe = true;
  s.tools.pick = true;
  assert.equal(Engine.gatherHits(s, 'tree'), 2);
  assert.equal(Engine.gatherHits(s, 'rock'), 1);
  assert.deepEqual(Engine.gatherYield('bush'), { berries: 3 });
});

test('la lance double presque les dégâts', () => {
  const s = Engine.createState();
  assert.equal(Engine.attackDamage(s), C.FISTS_DAMAGE);
  s.tools.spear = true;
  assert.equal(Engine.attackDamage(s), C.SPEAR_DAMAGE);
});

test('la nuit dans le noir draine la sanity, la lumière non', () => {
  const dark = Engine.createState();
  const lit = Engine.createState();
  for (let i = 0; i < 100; i++) {
    Engine.updateVitals(dark, 0.1, { isNight: true, hasLight: false, nearFire: false, monstersNear: 0 });
    Engine.updateVitals(lit, 0.1, { isNight: true, hasLight: true, nearFire: false, monstersNear: 0 });
  }
  assert.ok(dark.sanity < lit.sanity, 'le noir doit coûter plus de sanity que la lumière');
  assert.ok(lit.sanity < 100, 'même avec lumière, la nuit use la sanity');
});

test('près d’un feu de camp, la sanity se régénère la nuit', () => {
  const s = Engine.createState();
  s.sanity = 50;
  for (let i = 0; i < 100; i++) {
    Engine.updateVitals(s, 0.1, { isNight: true, hasLight: true, nearFire: true, monstersNear: 2 });
  }
  assert.ok(s.sanity > 50);
});

test('la faim à zéro tue, une sanity à zéro aussi', () => {
  const starving = Engine.createState();
  starving.hunger = 0;
  for (let i = 0; i < 100; i++) Engine.updateVitals(starving, 0.1, { isNight: false, hasLight: true, nearFire: false, monstersNear: 0 });
  assert.ok(starving.health < 100);

  const insane = Engine.createState();
  insane.sanity = 0;
  insane.hunger = 100;
  for (let i = 0; i < 200; i++) Engine.updateVitals(insane, 0.1, { isNight: true, hasLight: false, nearFire: false, monstersNear: 0 });
  assert.ok(insane.health < 100);
  assert.equal(insane.sanity, 0);
});

test('un joueur reposé régénère ses PV', () => {
  const s = Engine.createState();
  s.health = 50;
  Engine.updateVitals(s, 1, { isNight: false, hasLight: true, nearFire: false, monstersNear: 0 });
  assert.ok(s.health > 50);
});

test('l’horloge enchaîne jour, nuit, et vainc après le 7e nuit', () => {
  const s = Engine.createState();
  let event = Engine.advanceClock(s, C.DAY_DURATION + 0.01);
  assert.equal(event.type, 'nightfall');
  event = Engine.advanceClock(s, C.NIGHT_DURATION + 0.01);
  assert.equal(event.type, 'dawn');
  assert.equal(s.day, 2);
  while (s.status === 'playing') Engine.advanceClock(s, 1);
  assert.equal(s.status, 'victory');
  assert.equal(s.day, C.TOTAL_DAYS);
});

function simulate(competent) {
  const s = Engine.createState();
  const dt = 0.1;
  let fires = 0;
  let guard = 0;
  const craftPriority = ['torch', 'campfire', 'spear', 'axe', 'pick'];
  const grantDayResources = () => {
    if (!competent) return;
    s.inventory.wood += 8;
    s.inventory.stone += 6;
    s.inventory.grass += 6;
    s.inventory.berries += 8;
  };
  grantDayResources();
  while (s.status === 'playing' && guard < 100000) {
    guard += 1;
    const isNight = s.phase === 'night';
    if (competent) {
      if (s.hunger < 55 && s.inventory.berries > 0) Engine.eatBerries(s);
      if (!isNight) {
        for (const id of craftPriority) {
          if (Engine.canCraft(s, id)) {
            Engine.craft(s, id);
            if (id === 'campfire') fires += 1;
          }
        }
        s.torchLit = false;
      } else if (s.torchOwned) {
        s.torchLit = true;
      }
    }
    const fx = {
      isNight,
      hasLight: s.torchLit || (isNight && fires > 0),
      nearFire: isNight && fires > 0,
      monstersNear: isNight && fires === 0 ? 1 : 0,
    };
    Engine.updateVitals(s, dt, fx);
    const event = Engine.advanceClock(s, dt);
    if (event && event.type === 'dawn') grantDayResources();
  }
  return s;
}

test('équilibrage : un joueur qui récolte et forge survit 7 jours', () => {
  const s = simulate(true);
  assert.equal(s.status, 'victory');
  assert.ok(s.health > 0);
});

test('équilibrage : ne rien faire meurt avant le jour 3', () => {
  const s = simulate(false);
  assert.equal(s.status, 'dead');
  assert.ok(s.day <= 3, 'mort trop tardive : jour ' + s.day);
});
