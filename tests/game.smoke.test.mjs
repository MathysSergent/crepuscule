import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');

const gameDir = new URL('../', import.meta.url);
const html = fs.readFileSync(new URL('index.html', gameDir), 'utf8');
const engineCode = fs.readFileSync(new URL('engine.js', gameDir), 'utf8');
const gameCode = fs.readFileSync(new URL('game.js', gameDir), 'utf8');

const gradient = { addColorStop() {} };
function makeCtx() {
  return new Proxy(
    {},
    {
      get(target, prop) {
        if (prop === 'createRadialGradient' || prop === 'createLinearGradient') return () => gradient;
        if (prop === 'measureText') return () => ({ width: 10 });
        if (!(prop in target)) target[prop] = () => {};
        return target[prop];
      },
      set(target, prop, value) {
        target[prop] = value;
        return true;
      },
    },
  );
}

async function launch() {
  const dom = new JSDOM(html, {
    url: 'http://localhost/game/index.html',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const { window } = dom;
  window.HTMLCanvasElement.prototype.getContext = function () {
    if (!this.__ctx) this.__ctx = makeCtx();
    return this.__ctx;
  };
  window.requestAnimationFrame = () => 0;
  const context = dom.getInternalVMContext();
  vm.runInContext(engineCode, context);
  vm.runInContext(gameCode, context);
  await new Promise((resolve) => setTimeout(resolve, 10));
  vm.runInContext('if (!G.state) init()', context);
  return { dom, window, context };
}

const run = (context, code) => vm.runInContext(code, context);

test('le jeu démarre, se lance et avance sans erreur', async () => {
  const { window, context } = await launch();
  assert.ok(run(context, 'G.state !== null'), 'état initialisé');
  assert.ok(run(context, 'G.entities.length > 300'), 'monde peuplé');

  window.document.getElementById('overlay-button').click();
  assert.equal(run(context, 'G.running'), true);
  assert.ok(window.document.getElementById('overlay').classList.contains('hidden'));

  run(context, 'for (let i = 0; i < 200; i++) update(0.05)');
  assert.ok(run(context, 'G.state.hunger < 100'), 'la faim baisse avec le temps');
  assert.ok(run(context, 'G.time > 9'), 'le temps avance');
  run(context, 'render()');
});

test('les déplacements au clavier et la caméra suivent', async () => {
  const { window, context } = await launch();
  window.document.getElementById('overlay-button').click();
  const x0 = run(context, 'G.player.x');
  run(context, 'G.keys.KeyD = true; for (let i = 0; i < 40; i++) update(0.05); G.keys.KeyD = false;');
  assert.ok(run(context, 'G.player.x') > x0 + 100, 'le joueur s’est déplacé vers la droite');
  assert.ok(run(context, 'G.cam.x >= 0'));
});

test('récolter un arbre donne du bois', async () => {
  const { window, context } = await launch();
  window.document.getElementById('overlay-button').click();
  run(context, `
    const tree = G.entities.find(e => e.kind === 'tree' && e.alive);
    G.player.x = tree.x - 40; G.player.y = tree.y;
    for (let i = 0; i < 4; i++) { G.player.attackCd = 0; doAttack(tree.x, tree.y); }
  `);
  assert.equal(run(context, 'G.state.inventory.wood'), 2);
  assert.equal(run(context, 'G.entities.find(e => e.kind === "tree" && !e.alive) !== undefined'), true);
});

test('la nuit spawn des monstres qui attaquent et usent la sanity', async () => {
  const { window, context } = await launch();
  window.document.getElementById('overlay-button').click();
  run(context, `
    G.state.phase = 'night'; G.state.phaseTimer = 60;
    handleClockEvent({ type: 'nightfall', day: 1 });
    for (let i = 0; i < 500; i++) update(0.05);
  `);
  assert.ok(run(context, 'G.monsters.length > 0 || G.state.health < 100'), 'des ombres sont là');
  assert.ok(run(context, 'G.state.sanity < 100'), 'la sanity a baissé dans la nuit');
  assert.ok(run(context, 'G.state.health < 100'), 'les monstres ont frappé');
});

test('la lance inflige plus de dégâts qu’aux poings', async () => {
  const { window, context } = await launch();
  window.document.getElementById('overlay-button').click();
  const hpFists = await (async () => {
    run(context, `
      G.spawnTest = () => { G.monsters = [{ x: G.player.x + 40, y: G.player.y, hp: 34, attackCd: 99, wobble: 0, speed: 0 }]; };
      G.spawnTest();
      G.player.attackCd = 0; doAttack(G.player.x + 40, G.player.y);
    `);
    return run(context, 'G.monsters[0].hp');
  })();
  assert.equal(hpFists, 34 - 8);
  run(context, `
    G.state.tools.spear = true;
    G.spawnTest();
    G.player.attackCd = 0; doAttack(G.player.x + 40, G.player.y);
  `);
  assert.equal(run(context, 'G.monsters[0].hp'), 34 - 22);
});

test('forger via le bouton de l’UI équipe la torche', async () => {
  const { window, context } = await launch();
  window.document.getElementById('overlay-button').click();
  run(context, 'G.state.inventory.wood = 5; G.state.inventory.grass = 5; updateHud();');
  const btn = window.document.querySelector('[data-recipe="torch"]');
  assert.equal(btn.disabled, false);
  btn.click();
  assert.equal(run(context, 'G.state.torchOwned'), true);
  assert.equal(run(context, 'G.state.inventory.wood'), 4);
});

test('manger via F restaure la faim', async () => {
  const { window, context } = await launch();
  window.document.getElementById('overlay-button').click();
  run(context, 'G.state.hunger = 40; G.state.inventory.berries = 3;');
  window.dispatchEvent(new window.KeyboardEvent('keydown', { code: 'KeyF' }));
  assert.equal(run(context, 'G.state.inventory.berries'), 2);
  assert.ok(run(context, 'G.state.hunger') > 40);
});

test('poser un feu de camp crée une source de lumière', async () => {
  const { window, context } = await launch();
  window.document.getElementById('overlay-button').click();
  run(context, 'G.state.campfires = 1;');
  window.dispatchEvent(new window.KeyboardEvent('keydown', { code: 'KeyC' }));
  assert.equal(run(context, 'G.fires.length'), 1);
  assert.equal(run(context, 'G.state.campfires'), 0);
  const fx = run(context, 'computeFx()');
  assert.equal(fx.nearFire, true);
  assert.equal(fx.hasLight, true);
});

test('la mort affiche l’écran de fin et permet de rejouer', async () => {
  const { window, context } = await launch();
  window.document.getElementById('overlay-button').click();
  run(context, 'G.state.hunger = 0; G.state.health = 0.01; update(0.05);');
  assert.equal(run(context, 'G.state.status'), 'dead');
  assert.equal(run(context, 'G.running'), false);
  assert.ok(!window.document.getElementById('overlay').classList.contains('hidden'));
  assert.match(window.document.getElementById('overlay-title').textContent, /MORT/);
  window.document.getElementById('overlay-button').click();
  assert.equal(run(context, 'G.state.status'), 'playing');
  assert.equal(run(context, 'G.running'), true);
});

test('survivre le 7e nuit déclenche la victoire', async () => {
  const { window, context } = await launch();
  window.document.getElementById('overlay-button').click();
  run(context, `
    G.state.day = 7; G.state.phase = 'night'; G.state.phaseTimer = 0.01;
    update(0.05);
  `);
  assert.equal(run(context, 'G.state.status'), 'victory');
  assert.match(window.document.getElementById('overlay-title').textContent, /SURV/);
});

test('une partie complète simulée tourne sans exception', async () => {
  const { window, context } = await launch();
  window.document.getElementById('overlay-button').click();
  run(context, `
    G.keys.KeyD = true;
    for (let i = 0; i < 4000; i++) {
      if (i % 200 === 0) G.keys.KeyD = !G.keys.KeyD;
      if (i % 400 === 0) G.keys.KeyS = !G.keys.KeyS;
      update(0.05);
      render();
      if (G.state.status !== 'playing') break;
    }
  `);
  const status = run(context, 'G.state.status');
  assert.ok(['playing', 'dead', 'victory'].includes(status));
  assert.ok(run(context, 'G.state.day >= 1'));
});
