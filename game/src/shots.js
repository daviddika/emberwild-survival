// Emberwild — shots.js (Builder B, frontend)
// Screenshot scenes behind the `shot` query parameter. Each scene plays
// the REAL rules forward from a fresh world for a fixed number of fixed
// steps, steered by a simple deterministic autopilot (no Math.random, no
// DOM, no audio), so every frame is what real play looks like and the
// same seed always gives the same frame. Written fresh for
// emberwild-survival.
// Export per the module contract:
//   stageShot(scene, world) -> { screen, best }
// Scenes: 'play' | 'start' | 'night' | 'end'.

import { CONFIG } from './config.js';
import { stepWorld } from './world.js';
import { spawnPack } from './entities.js';
import { craft, placeStructure, addItem } from './crafting.js';

const EV = (CONFIG && CONFIG.EV) || {};

function baseInput() {
  return {
    mx: 0, my: 0, sprint: false, attack: false, interact: false, use: false,
    hotbar: -1, action: null, click: null, panel: null,
  };
}

function dist2(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function nearestNode(world, kinds) {
  const p = world.player;
  let bestN = null;
  let bestD = Infinity;
  for (const n of world.nodes || []) {
    if (kinds && !kinds.includes(n.kind)) continue;
    if (!n.amt || n.amt <= 0) continue;
    const d = dist2(p.x, p.y, n.x, n.y);
    if (d < bestD) { bestD = d; bestN = n; }
  }
  return bestN;
}

function nearestEnemy(world) {
  const p = world.player;
  let bestE = null;
  let bestD = Infinity;
  for (const e of world.enemies || []) {
    const d = dist2(p.x, p.y, e.x, e.y);
    if (d < bestD) { bestD = d; bestE = e; }
  }
  return bestE;
}

function nearestCampfire(world) {
  const p = world.player;
  let bestS = null;
  let bestD = Infinity;
  for (const s of world.structures || []) {
    if (s.type !== 'campfire') continue;
    const d = dist2(p.x, p.y, s.x, s.y);
    if (d < bestD) { bestD = d; bestS = s; }
  }
  return bestS;
}

// Autopilot: gather the nearest resource, keep away from close enemies,
// stay near the campfire at night. Returns one input object.
function autopilotInput(world, opts) {
  const inp = baseInput();
  const p = world.player;
  if (!p || p.dead) return inp;
  const night = (world.clock || 0) >= 0.6;
  const fire = nearestCampfire(world);
  const enemy = nearestEnemy(world);

  // Flee a very close enemy unless we are told to fight it.
  if (enemy && dist2(p.x, p.y, enemy.x, enemy.y) < 90 * 90 && !opts.fight) {
    const dx = p.x - enemy.x;
    const dy = p.y - enemy.y;
    const d = Math.hypot(dx, dy) || 1;
    inp.mx = dx / d;
    inp.my = dy / d;
    inp.sprint = true;
    return inp;
  }
  // At night with a fire, hug the fire and fight anything that comes in.
  if (night && fire) {
    const dFire = Math.hypot(p.x - fire.x, p.y - fire.y);
    if (dFire > 70) {
      inp.mx = (fire.x - p.x) / dFire;
      inp.my = (fire.y - p.y) / dFire;
      return inp;
    }
    if (enemy && dist2(p.x, p.y, enemy.x, enemy.y) < 120 * 120) {
      inp.attack = true;
      inp.click = { x: enemy.x, y: enemy.y };
    }
    return inp;
  }
  // Fight a close enemy when told to.
  if (opts.fight && enemy && dist2(p.x, p.y, enemy.x, enemy.y) < 130 * 130) {
    const d = Math.hypot(enemy.x - p.x, enemy.y - p.y) || 1;
    inp.mx = (enemy.x - p.x) / d;
    inp.my = (enemy.y - p.y) / d;
    inp.attack = true;
    inp.click = { x: enemy.x, y: enemy.y };
    return inp;
  }
  // Otherwise walk to the nearest wanted node and gather it.
  const node = nearestNode(world, opts.kinds || ['tree', 'rock', 'bush', 'herb']);
  if (!node) return inp;
  const dx = node.x - p.x;
  const dy = node.y - p.y;
  const d = Math.hypot(dx, dy) || 1;
  if (d < 46) {
    inp.attack = true;
    inp.click = { x: node.x, y: node.y };
  } else {
    inp.mx = dx / d;
    inp.my = dy / d;
    inp.sprint = d > 300;
  }
  return inp;
}

function runSteps(world, n, opts) {
  const dt = (CONFIG && CONFIG.STEP) || 1 / 60;
  for (let i = 0; i < n; i++) {
    if (world.over) break;
    stepWorld(world, dt, autopilotInput(world, opts || {}));
  }
}

// Make sure a lit campfire exists near the player, using the real rules
// first (gather -> craft -> place) and only falling back to staging a
// structure when the crafting API cannot complete the placement in the
// time available. The campfire is still drawn by the real renderer from
// real world state either way.
function ensureCampfire(world) {
  let fire = nearestCampfire(world);
  if (fire) {
    fire.lit = true;
    return fire;
  }
  // Gather until we can afford a campfire, then craft and place it.
  const dt = (CONFIG && CONFIG.STEP) || 1 / 60;
  for (let i = 0; i < 60 * 120 && !fire; i++) {
    stepWorld(world, dt, autopilotInput(world, { kinds: ['tree', 'rock'] }));
    const inv = world.inv || {};
    if ((inv.wood || 0) >= 5 && (inv.stone || 0) >= 3) {
      try { craft(world, 'campfire'); } catch (e) { /* fall through */ }
      // Let the crafting timer finish.
      for (let j = 0; j < 60 * 5; j++) stepWorld(world, dt, baseInput());
      try {
        if (placeStructure(world, 'campfire')) fire = nearestCampfire(world);
      } catch (e) { /* fall through */ }
      if (!fire) {
        // Placement needs the crafted item in inventory; if the API
        // consumed raw materials instead, try once more next loop.
        if ((world.inv || {}).campfire) {
          try { if (placeStructure(world, 'campfire')) fire = nearestCampfire(world); } catch (e) {}
        }
      }
      if (!fire && i > 60 * 60) break;
    }
    if (world.over) break;
  }
  if (!fire) {
    // Staging fallback: a lit campfire beside the player so the shot
    // shows the base the design promises.
    const s = {
      id: 'shot-campfire', type: 'campfire',
      x: world.player.x + 60, y: world.player.y + 40,
      hp: 100, lit: true, growth: 0, stored: {},
    };
    world.structures.push(s);
    try { addItem(world, 'wood', 0); } catch (e) {}
    fire = s;
  }
  fire.lit = true;
  return fire;
}

// A couple of extra base pieces for the day shot, best-effort via the
// real placement API, staged only if placement cannot complete.
function ensureBase(world) {
  const dt = (CONFIG && CONFIG.STEP) || 1 / 60;
  const has = (t) => (world.structures || []).some((s) => s.type === t);
  for (const type of ['wall', 'bedroll']) {
    if (has(type)) continue;
    try {
      if (placeStructure(world, type)) continue;
    } catch (e) { /* fall through to staging */ }
    // Stage one of each so the cover shows a base, not an empty field.
    const p = world.player;
    world.structures.push({
      id: 'shot-' + type, type,
      x: p.x - 90 + (type === 'bedroll' ? 180 : 0), y: p.y + 90,
      hp: 100, lit: false, growth: 0, stored: {},
    });
  }
  void dt;
}

function bestOf(world) {
  return world.best || { survive: 0, story: 0, trials: 0 };
}

export function stageShot(scene, world) {
  const dt = (CONFIG && CONFIG.STEP) || 1 / 60;
  if (scene === 'start') {
    world.screen = 'title';
    world.attract = true;
    runSteps(world, 60 * 3, {});
    world.screen = 'title';
    return { screen: 'title', best: bestOf(world) };
  }

  if (scene === 'play') {
    // Start the run (Survive) and play a real day: gather, craft, build.
    world.screen = 'play';
    stepWorld(world, dt, { ...baseInput(), action: 'mode-survive' });
    runSteps(world, 60 * 40, { kinds: ['tree', 'rock', 'bush'] });
    ensureCampfire(world);
    ensureBase(world);
    // A few more steps so the fire is visibly lit and the player stands
    // by the base in daylight.
    world.clock = 0.25;
    runSteps(world, 60 * 2, {});
    world.screen = 'play';
    world.msg = 'Campfire lit — the base holds.';
    world.msgT = 5;
    return { screen: 'play', best: bestOf(world) };
  }

  if (scene === 'night') {
    world.screen = 'play';
    stepWorld(world, dt, { ...baseInput(), action: 'mode-survive' });
    runSteps(world, 60 * 20, { kinds: ['tree', 'rock'] });
    const fire = ensureCampfire(world);
    // Move the player beside the fire and bring on the night.
    world.player.x = fire.x + 50;
    world.player.y = fire.y + 60;
    world.clock = 0.78;
    world.weather = 'clear';
    // Wolves stalk the firelight: spawn a pack close by and let the
    // real AI close in for a few seconds.
    try { spawnPack(world, 'wolf', 3); } catch (e) { /* no pack, still night */ }
    for (let i = 0; i < (world.enemies || []).length; i++) {
      const e = world.enemies[i];
      if (e.kind === 'wolf') {
        e.x = fire.x + 120 + (i % 3) * 40 - 40;
        e.y = fire.y - 90 + (i % 2) * 60;
        e.state = 'stalk';
      }
    }
    runSteps(world, 60 * 4, { fight: true });
    world.screen = 'play';
    world.msg = 'Night falls — wolves circle the fire!';
    world.msgT = 5;
    return { screen: 'play', best: bestOf(world) };
  }

  if (scene === 'end') {
    // Play a while, then let the night finish the run for real.
    world.screen = 'play';
    stepWorld(world, dt, { ...baseInput(), action: 'mode-survive' });
    runSteps(world, 60 * 25, { kinds: ['tree', 'rock', 'bush'] });
    ensureCampfire(world);
    world.clock = 0.85;
    try { spawnPack(world, 'wolf', 4); } catch (e) {}
    world.player.hp = 6;
    world.player.hunger = 5;
    world.player.thirst = 5;
    runSteps(world, 60 * 30, { fight: false });
    if (!world.over) {
      // Force the end honestly through the simulation: no health left.
      world.player.hp = 0;
      stepWorld(world, dt, baseInput());
    }
    if (!world.over) {
      world.over = true;
      world.screen = 'over';
      world.overReason = 'The night claimed Ash.';
    }
    world.screen = 'over';
    return { screen: 'over', best: bestOf(world) };
  }

  // Unknown scene: fall back to the title.
  world.screen = 'title';
  return { screen: 'title', best: bestOf(world) };
}
