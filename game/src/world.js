// Emberwild — world.js (Builder A, core simulation)
// World generation (seeded island, biomes, pond and river, resource nodes,
// ruin circle), the world state object, and the fixed-step simulation:
// movement, gathering, combat resolution, vitals, day/night clock, weather,
// spawning, structure effects, quest checks, and event flags.
// Pure simulation: no DOM, canvas, audio, or network. All randomness goes
// through world.rng, so the same seed plus the same inputs replays the
// same world.

import { CONFIG } from './config.js';
import { createRng, rngInt, rngPick, rngRange } from './random.js';
import {
  updateAnimals, updateEnemies, spawnPack, spawnBoss,
  attackEnemies, shootArrow,
} from './entities.js';
import {
  canCraft, craft, updateCrafting, placeStructure, cookAtFire,
  eatItem, useHotbar, addItem, gainXp, applyUpgrade,
  speedMult, gatherMult, hungerMult, warmthLossMult, damageTakenMult,
  dayLenMult, weaponDmg,
} from './crafting.js';
import { checkQuests, checkWinLose } from './quests.js';
import { RELICS as CONTENT_RELICS } from './content.js';

const FALLBACK_RELIC_IDS = ['heart', 'charm', 'boots', 'fang', 'lantern', 'cloak', 'horn', 'seed'];

function relicIds() {
  if (CONTENT_RELICS && CONTENT_RELICS.length) return CONTENT_RELICS.map((r) => r.id);
  return FALLBACK_RELIC_IDS.slice();
}

// Deterministic 0..1 hash of (seed, index) — used for biome blob jitter so
// biomeAt() needs no stored state beyond world.seed.
function hash01(seed, i) {
  let s = (seed >>> 0) ^ Math.imul(i + 1, 0x9e3779b1);
  s = Math.imul(s ^ (s >>> 15), s | 1);
  s ^= s + Math.imul(s ^ (s >>> 7), s | 61);
  return ((s ^ (s >>> 14)) >>> 0) / 4294967296;
}

const CX = CONFIG.WORLD_W / 2;
const CY = CONFIG.WORLD_H / 2;

function blobCenters(seed) {
  return {
    sunplain: { x: CONFIG.WORLD_W * 0.30 + (hash01(seed, 1) - 0.5) * 120, y: CONFIG.WORLD_H * 0.68 + (hash01(seed, 2) - 0.5) * 120, r: 430 },
    cragrock: { x: CONFIG.WORLD_W * 0.80 + (hash01(seed, 3) - 0.5) * 120, y: CONFIG.WORLD_H * 0.28 + (hash01(seed, 4) - 0.5) * 120, r: 390 },
    frostmere: { x: CONFIG.WORLD_W * 0.82 + (hash01(seed, 5) - 0.5) * 120, y: CONFIG.WORLD_H * 0.82 + (hash01(seed, 6) - 0.5) * 120, r: 370 },
  };
}

export function biomeAt(world, x, y) {
  const dc = Math.hypot(x - CX, y - CY);
  if (dc < 210) return 'ruins';
  const blobs = blobCenters(world.seed);
  if (Math.hypot(x - blobs.frostmere.x, y - blobs.frostmere.y) < blobs.frostmere.r) return 'frostmere';
  if (Math.hypot(x - blobs.cragrock.x, y - blobs.cragrock.y) < blobs.cragrock.r) return 'cragrock';
  if (Math.hypot(x - blobs.sunplain.x, y - blobs.sunplain.y) < blobs.sunplain.r) return 'sunplain';
  return 'greenwood';
}

export function isNight(world) {
  return world.clock >= CONFIG.DAY_FRAC;
}

function pondCenters(seed) {
  return [
    { x: CONFIG.WORLD_W * 0.45 + (hash01(seed, 11) - 0.5) * 160, y: CONFIG.WORLD_H * 0.55 + (hash01(seed, 12) - 0.5) * 160 },
    { x: CONFIG.WORLD_W * 0.25 + (hash01(seed, 13) - 0.5) * 160, y: CONFIG.WORLD_H * 0.30 + (hash01(seed, 14) - 0.5) * 160 },
    { x: CONFIG.WORLD_W * 0.65 + (hash01(seed, 15) - 0.5) * 160, y: CONFIG.WORLD_H * 0.78 + (hash01(seed, 16) - 0.5) * 160 },
  ];
}

function riverXAt(seed, y) {
  // A winding river running roughly north-south through the island.
  return CONFIG.WORLD_W * 0.55 + Math.sin(y * 0.002 + hash01(seed, 21) * 6) * 90;
}

export function inWater(world, x, y) {
  for (const pc of pondCenters(world.seed)) {
    if (Math.hypot(x - pc.x, y - pc.y) < 70) return true;
  }
  return Math.abs(x - riverXAt(world.seed, y)) < 26;
}

function suitableBiome(kind, biome) {
  switch (kind) {
    case 'tree': return biome === 'greenwood' || biome === 'sunplain';
    case 'rock': return biome === 'cragrock' || biome === 'greenwood';
    case 'bush': return biome === 'greenwood' || biome === 'sunplain';
    case 'herb': return biome === 'sunplain' || biome === 'greenwood';
    case 'ore': return biome === 'cragrock';
    case 'icebush': return biome === 'frostmere';
    case 'relic': return biome === 'ruins';
    case 'pond': return true;
    default: return true;
  }
}

function scatterNodes(world, rng, kind, count, amt) {
  const nodes = [];
  let placed = 0;
  let tries = 0;
  const ponds = pondCenters(world.seed);
  while (placed < count && tries < count * 40) {
    tries++;
    let x;
    let y;
    if (kind === 'pond') {
      const pc = ponds[placed % ponds.length];
      x = pc.x + rngRange(rng, -30, 30);
      y = pc.y + rngRange(rng, -30, 30);
    } else if (kind === 'relic') {
      const a = rng.next() * Math.PI * 2;
      const d = 70 + rng.next() * 120;
      x = CX + Math.cos(a) * d;
      y = CY + Math.sin(a) * d;
    } else {
      x = rngRange(rng, 60, CONFIG.WORLD_W - 60);
      y = rngRange(rng, 60, CONFIG.WORLD_H - 60);
    }
    const dc = Math.hypot(x - CX, y - CY);
    if (kind !== 'relic' && kind !== 'pond' && dc < 170) continue; // keep the spawn clearing open
    const biome = biomeAt(world, x, y);
    if (!suitableBiome(kind, biome)) continue;
    if (kind === 'pond' && !inWater(world, x, y)) continue;
    nodes.push({ id: world.nodes.length + nodes.length + 1, kind, x: Math.round(x), y: Math.round(y), amt, max: amt, respawn: 0, prog: 0 });
    placed++;
  }
  return nodes;
}

// ---------------------------------------------------------------- creation
export function createWorld(rng, mode, seed) {
  const safeMode = mode === 'story' || mode === 'trials' ? mode : 'survive';
  const world = {
    seed,
    mode: safeMode,
    trial: null,
    rng,
    t: 0,
    day: 1,
    clock: 0.2,
    weather: 'clear',
    weatherT: 30,
    player: {
      x: CX, y: CY + 150,
      hp: CONFIG.PLAYER_MAX_HP, maxHp: CONFIG.PLAYER_MAX_HP,
      hunger: 90, thirst: 90, warmth: 85, stamina: 100,
      xp: 0, level: 1, xpNext: CONFIG.LEVEL.xpNextBase,
      facing: 1, moving: false, sprinting: false,
      attackCd: 0, invuln: 0, swingT: 0, tool: 'hands', dead: false,
    },
    inv: { wood: 3, stone: 2, fiber: 2, berry: 3 },
    hotbar: ['axe', 'torch', 'stew', 'bandage', 'spear'],
    sel: 0,
    nodes: [],
    animals: [],
    enemies: [],
    structures: [],
    parts: [],
    floats: [],
    relics: [],
    upgrades: [],
    quests: { idx: 0, done: [], flags: {} },
    stats: { gathered: 0, crafted: 0, kills: 0, quests: 0, bosses: 0, cooked: 0, built: 0 },
    events: 0,
    screen: 'title',
    paused: false,
    over: false,
    victory: false,
    overReason: '',
    bossNight: false,
    bossSpawned: false,
    msg: 'Welcome to Emberwild. Survive the long night.',
    msgT: 5,
    tip: 'Chop trees, gather berries, and build a campfire before dark.',
    attract: false,
    best: { survive: 0, story: 0, trials: 0 },
    // Extra state the contract's step function needs (panel + crafting are
    // set by crafting.js / stepWorld; levelChoices by gainXp).
    panel: null,
    crafting: null,
    levelChoices: null,
    spawnT: 0,
    animalT: 0,
  };

  // Scatter resource nodes by kind.
  for (const [kind, def] of Object.entries(CONFIG.NODES)) {
    world.nodes.push(...scatterNodes(world, rng, kind, def.count, def.amt));
  }

  // Starting animals so the world feels alive from the first minute.
  for (let i = 0; i < 4; i++) {
    world.animals.push(makeAnimal(world, rng, 'rabbit'));
  }
  for (let i = 0; i < 2; i++) {
    world.animals.push(makeAnimal(world, rng, 'deer'));
  }
  return world;
}

let animalId = 1;
function makeAnimal(world, rng, kind) {
  // Spawn in a suitable biome, away from the player start.
  let x = CX;
  let y = CY;
  for (let tries = 0; tries < 30; tries++) {
    x = rngRange(rng, 80, CONFIG.WORLD_W - 80);
    y = rngRange(rng, 80, CONFIG.WORLD_H - 80);
    if (Math.hypot(x - CX, y - CY) < 220) continue;
    const b = biomeAt(world, x, y);
    if (kind === 'rabbit' && (b === 'sunplain' || b === 'greenwood')) break;
    if (kind === 'deer' && (b === 'greenwood' || b === 'sunplain')) break;
  }
  return {
    id: animalId++, kind, x: Math.round(x), y: Math.round(y),
    hp: kind === 'deer' ? 20 : 8, state: 'wander', tx: x, ty: y, t: 1,
  };
}

export function resetWorld(world) {
  const best = world.best;
  const fresh = createWorld(createRng(world.seed), world.mode, world.seed);
  fresh.best = best || fresh.best;
  fresh.trial = world.trial;
  for (const key of Object.keys(fresh)) world[key] = fresh[key];
  // Remove any keys the fresh world does not carry.
  for (const key of Object.keys(world)) {
    if (!(key in fresh)) delete world[key];
  }
  return world;
}

// ---------------------------------------------------------------- helpers
function addFloat(world, x, y, text, color) {
  world.floats.push({ x, y, text, color: color || '#ffffff', life: 1.2 });
  if (world.floats.length > 40) world.floats.splice(0, world.floats.length - 40);
}

function addParts(world, x, y, n, color) {
  for (let i = 0; i < n; i++) {
    const a = world.rng.next() * Math.PI * 2;
    const sp = 40 + world.rng.next() * 120;
    world.parts.push({
      x, y,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40,
      life: 0.5 + world.rng.next() * 0.4, maxLife: 0.9,
      color, size: 2 + world.rng.next() * 3,
    });
  }
  if (world.parts.length > 220) world.parts.splice(0, world.parts.length - 220);
}

function nearLitFire(world, radius) {
  for (const s of world.structures) {
    if (s.type === 'campfire' && s.lit && s.hp > 0) {
      if (Math.hypot(s.x - world.player.x, s.y - world.player.y) < radius) return s;
    }
  }
  return null;
}

function nearestStructure(world, type, radius) {
  let bestS = null;
  let bestD = Infinity;
  for (const s of world.structures) {
    if (type && s.type !== type) continue;
    if (s.hp <= 0) continue;
    const d = Math.hypot(s.x - world.player.x, s.y - world.player.y);
    if (d < radius && d < bestD) { bestD = d; bestS = s; }
  }
  return bestS;
}

function gainRelic(world) {
  const owned = new Set(world.relics);
  const avail = relicIds().filter((id) => !owned.has(id));
  if (avail.length === 0) return null;
  const id = rngPick(world.rng, avail);
  world.relics.push(id);
  world.quests.flags.relic = true;
  if (id === 'heart') {
    world.player.maxHp += 20;
    world.player.hp = Math.min(world.player.maxHp, world.player.hp + 20);
  }
  const names = {
    heart: 'Ember Heart', charm: 'Hunger Charm', boots: 'Wind Boots',
    fang: 'Wolf Fang', lantern: 'Ruin Lantern', cloak: 'Frost Cloak',
    horn: 'Wolf Horn', seed: 'Ever Seed',
  };
  world.msg = 'Relic found: ' + (names[id] || id) + '!';
  world.msgT = 4;
  addFloat(world, world.player.x, world.player.y - 28, 'Relic: ' + (names[id] || id), '#c9a0ff');
  return id;
}

function gatherNode(world, node, dt) {
  const p = world.player;
  const def = CONFIG.GATHER[node.kind];
  if (!def) return false;
  const tool = p.tool;
  let mult = def.handMult;
  if (def.tool && tool === def.tool) mult = def.toolMult;
  node.prog = (node.prog || 0) + mult * gatherMult(world) * dt * 2.2;
  p.stamina = Math.max(0, p.stamina - CONFIG.DRAIN.staminaChop * dt * 2);
  if (node.prog < def.work) return true; // still working on it
  node.prog = 0;
  node.amt -= 1;
  if (node.kind === 'relic') {
    gainRelic(world);
    node.amt = 0;
  } else if (node.kind === 'pond') {
    addItem(world, 'rawfish', 1);
    addFloat(world, node.x, node.y - 18, '+1 rawfish', '#b8e8a0');
  } else {
    addItem(world, def.yield, 1);
    addFloat(world, node.x, node.y - 18, '+1 ' + def.yield, '#b8e8a0');
    if (def.yield === 'wood') {
      world.quests.flags.woodGathered = (world.quests.flags.woodGathered || 0) + 1;
    }
  }
  world.stats.gathered += 1;
  world.events |= CONFIG.EV.GATHER;
  world.quests.flags.pendingXp = (world.quests.flags.pendingXp || 0) + CONFIG.COMBAT.xpPerGather;
  addParts(world, node.x, node.y, 5, node.kind === 'tree' ? '#8a5a2b' : '#c8c8c8');
  if (node.amt <= 0 && node.kind !== 'pond') {
    node.respawn = CONFIG.REGROW_TIME;
  }
  return true;
}

function nearestNode(world, range) {
  const p = world.player;
  let bestN = null;
  let bestD = Infinity;
  for (const n of world.nodes) {
    if (n.amt <= 0 && n.kind !== 'pond') continue;
    const d = Math.hypot(n.x - p.x, n.y - p.y);
    if (d < range && d < bestD) { bestD = d; bestN = n; }
  }
  return bestN;
}

function pickWeather(world) {
  const w = CONFIG.WEATHER_WEIGHTS;
  const total = Object.values(w).reduce((a, b) => a + b, 0);
  let roll = world.rng.next() * total;
  for (const [id, weight] of Object.entries(w)) {
    roll -= weight;
    if (roll <= 0) return id;
  }
  return 'clear';
}

function startMode(world, mode) {
  world.mode = mode;
  world.trial = null;
  world.screen = 'play';
  world.panel = null;
  world.msg = mode === 'story'
    ? 'Seven days to rekindle the Great Ember. Make each one count.'
    : mode === 'trials'
      ? 'Choose a trial.'
      : 'Survive as many days as you can.';
  world.msgT = 4;
}

function startTrial(world, idx) {
  world.mode = 'trials';
  world.trial = idx;
  world.screen = 'play';
  world.panel = null;
  world.quests.flags = {};
  if (idx === 0) {
    world.msg = 'Trial: gather 20 wood before nightfall!';
  } else if (idx === 1) {
    world.msg = 'Trial: survive the storm night. No fire allowed.';
    world.inv.campfire = 0;
    delete world.inv.campfire;
  } else {
    world.msg = 'Trial: defeat the wolf pack with only a spear!';
    world.inv.spear = 1;
    world.inv.bow = 0; delete world.inv.bow;
    world.inv.axe = 0; delete world.inv.axe;
    world.hotbar = ['spear', 'bandage', 'stew', 'torch', 'spear'];
    world.sel = 0;
    spawnPack(world, 'wolf', 3);
    world.quests.flags.packSize = 3;
  }
  world.msgT = 4;
}

// ---------------------------------------------------------------- the step
export function stepWorld(world, dt, input) {
  const step = Math.min(dt || CONFIG.STEP, 0.1);
  const inp = input || {};
  let events = 0;
  world.events = 0;

  // --- menus and meta screens (simulation does not advance here) ---
  if (world.screen === 'title') {
    const a = inp.action;
    if (a === 'mode-survive') startMode(world, 'survive');
    else if (a === 'mode-story') startMode(world, 'story');
    else if (a === 'mode-trials') {
      world.mode = 'trials';
      world.trial = null;
      world.quests.flags.trialPick = true;
      world.msg = 'Choose a trial: Timber, Storm Night, or Pack Hunt.';
      world.msgT = 4;
    } else if (a === 'trial-0') startTrial(world, 0);
    else if (a === 'trial-1') startTrial(world, 1);
    else if (a === 'trial-2') startTrial(world, 2);
    world.events = events;
    return events;
  }

  if (world.screen === 'over') {
    if (inp.action === 'restart') {
      resetWorld(world);
      world.screen = 'title';
    }
    world.events = events;
    return events;
  }

  if (world.screen === 'levelup') {
    if (inp.action === 'confirm' || (inp.click && typeof inp.click.choice === 'number')) {
      const idx = typeof inp.click?.choice === 'number' ? inp.click.choice
        : (typeof inp.choice === 'number' ? inp.choice : 0);
      const choice = (world.levelChoices || [])[idx] || (world.levelChoices || [])[0];
      if (choice) applyUpgrade(world, choice);
    }
    world.events = events;
    return events;
  }

  if (inp.action === 'pause') {
    world.paused = !world.paused;
    world.screen = world.paused ? 'paused' : 'play';
    world.panel = null;
    world.events = events;
    return events;
  }
  if (world.paused || world.screen === 'paused') {
    world.events = events;
    return events;
  }
  if (world.screen !== 'play') {
    world.events = events;
    return events;
  }

  const p = world.player;
  if (p.dead) {
    world.events = events;
    return events;
  }

  // --- panel toggles ---
  if (inp.action === 'craft') world.panel = world.panel === 'craft' ? null : 'craft';
  else if (inp.action === 'journal') world.panel = world.panel === 'journal' ? null : 'journal';
  else if (inp.action === 'map') world.panel = world.panel === 'map' ? null : 'map';
  else if (inp.action === 'help') world.panel = world.panel === 'help' ? null : 'help';
  if (inp.panel) world.panel = inp.panel;
  // A crafting action from the panel: input.craftId names the recipe.
  if (inp.craftId) {
    craft(world, inp.craftId); // EV_CRAFT fires on completion
  }

  // --- attract-mode autopilot (used for attract / demo play) ---
  let mx = inp.mx || 0;
  let my = inp.my || 0;
  let sprint = !!inp.sprint;
  let attack = !!inp.attack;
  let interact = !!inp.interact;
  let attractNode = null;
  if (world.attract) {
    // Prefer the nearest node, but stop fishing once the creel is full.
    let nodeD = Infinity;
    for (const n of world.nodes) {
      if (n.amt <= 0 && n.kind !== 'pond') continue;
      if (n.kind === 'pond' && (world.inv.rawfish || 0) >= 3) continue;
      const d = Math.hypot(n.x - p.x, n.y - p.y);
      if (d < nodeD) { nodeD = d; attractNode = n; }
    }
    if (attractNode) {
      const dx = attractNode.x - p.x;
      const dy = attractNode.y - p.y;
      const d = Math.max(1, Math.hypot(dx, dy));
      if (d > 60) { mx = dx / d; my = dy / d; }
      else { mx = 0; my = 0; attack = true; }
    }
    // Flee from the single nearest enemy, if one is close.
    let nearestE = null;
    let nearestD = 130;
    for (const e of world.enemies) {
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d < nearestD) { nearestD = d; nearestE = e; }
    }
    if (nearestE) {
      const dx = p.x - nearestE.x;
      const dy = p.y - nearestE.y;
      const d = Math.max(1, Math.hypot(dx, dy));
      mx = dx / d;
      my = dy / d;
      sprint = true;
    }
  }

  // --- movement ---
  const mag = Math.hypot(mx, my);
  if (mag > 1) { mx /= mag; my /= mag; }
  p.moving = mag > 0.05;
  p.sprinting = sprint && p.moving && p.stamina > 1;
  const speed = CONFIG.PLAYER_SPEED * speedMult(world) * (p.sprinting ? CONFIG.SPRINT_MULT : 1);
  if (p.moving) {
    p.x += mx * speed * step;
    p.y += my * speed * step;
    if (Math.abs(mx) > 0.05) p.facing = mx >= 0 ? 1 : -1;
    if (p.sprinting) p.stamina = Math.max(0, p.stamina - CONFIG.DRAIN.staminaSprint * step);
  }
  // World bounds + wall collision.
  p.x = Math.max(CONFIG.PLAYER_R, Math.min(CONFIG.WORLD_W - CONFIG.PLAYER_R, p.x));
  p.y = Math.max(CONFIG.PLAYER_R, Math.min(CONFIG.WORLD_H - CONFIG.PLAYER_R, p.y));
  for (const s of world.structures) {
    if (s.type !== 'wall' || s.hp <= 0) continue;
    const d = Math.hypot(p.x - s.x, p.y - s.y);
    const min = CONFIG.STRUCT.wall.radius + CONFIG.PLAYER_R;
    if (d < min && d > 0.001) {
      p.x -= (s.x - p.x) * ((min - d) / d);
      p.y -= (s.y - p.y) * ((min - d) / d);
    }
  }
  if (!p.sprinting) p.stamina = Math.min(100, p.stamina + CONFIG.DRAIN.staminaRegen * step);

  // Tool follows the selected hotbar item.
  const selItem = (world.hotbar || [])[world.sel || 0];
  p.tool = selItem === 'axe' ? 'axe' : selItem === 'pickaxe' ? 'pickaxe' : selItem === 'rod' ? 'rod' : 'hands';

  if (typeof inp.hotbar === 'number' && inp.hotbar >= 0 && inp.hotbar <= 4) {
    world.sel = inp.hotbar;
  }
  if (inp.use) useHotbar(world);

  // --- click: face the click point and attack toward it ---
  if (inp.click && typeof inp.click.x === 'number') {
    const dx = inp.click.x - p.x;
    if (Math.abs(dx) > 4) p.facing = dx >= 0 ? 1 : -1;
    attack = true;
  }

  // --- attack / gather ---
  if (p.attackCd > 0) p.attackCd -= step;
  if (p.invuln > 0) p.invuln -= step;
  if (p.swingT > 0) p.swingT -= step;
  if (attack && p.attackCd <= 0) {
    p.attackCd = CONFIG.ATTACK_CD;
    p.swingT = 0.3;
    const node = (world.attract && attractNode
      && Math.hypot(attractNode.x - p.x, attractNode.y - p.y) < CONFIG.GATHER_RANGE)
      ? attractNode
      : nearestNode(world, CONFIG.GATHER_RANGE);
    if (selItem === 'bow' && (world.inv.arrow || 0) > 0) {
      const dx = inp.click ? inp.click.x - p.x : p.facing * 100;
      const dy = inp.click ? inp.click.y - p.y : 0;
      shootArrow(world, dx, dy);
    } else if (node) {
      gatherNode(world, node, step * 8); // one swing = a chunk of work
    } else {
      attackEnemies(world, CONFIG.ATTACK_RANGE, weaponDmg(world));
    }
  }

  // --- interact (E) ---
  if (interact) {
    const fire = nearLitFire(world, CONFIG.INTERACT_RANGE + 60);
    const farm = nearestStructure(world, 'farm', CONFIG.INTERACT_RANGE);
    const bed = nearestStructure(world, 'bedroll', CONFIG.INTERACT_RANGE);
    const chest = nearestStructure(world, 'chest', CONFIG.INTERACT_RANGE);
    const dc = Math.hypot(p.x - CX, p.y - CY);
    if (world.mode === 'story' && world.quests.flags.emberfiendDead && dc < CONFIG.RUIN_RADIUS) {
      if ((world.inv.charcoal || 0) >= CONFIG.EMBER_CHARCOAL_COST) {
        for (let i = 0; i < CONFIG.EMBER_CHARCOAL_COST; i++) {
          world.inv.charcoal -= 1;
        }
        if (world.inv.charcoal <= 0) delete world.inv.charcoal;
        world.quests.flags.emberRekindled = true;
        world.msg = 'The Great Ember roars back to life!';
        world.msgT = 5;
        addParts(world, CX, CY, 30, '#ff9a2e');
      } else {
        world.msg = 'The Ember needs ' + CONFIG.EMBER_CHARCOAL_COST + ' charcoal. The storm drops it.';
        world.msgT = 3;
      }
    } else if (farm && farm.growth >= 1) {
      farm.growth = 0;
      addItem(world, 'berry', 3);
      world.quests.flags.farmHarvested = true;
      world.msg = 'Harvested 3 berries from the farm plot.';
      world.msgT = 2.5;
      addFloat(world, farm.x, farm.y - 18, '+3 berry', '#b8e8a0');
    } else if (bed) {
      p.stamina = Math.min(100, p.stamina + 40);
      p.hp = Math.min(p.maxHp, p.hp + 10);
      world.msg = 'You rest on the bedroll. Stamina and health recover.';
      world.msgT = 2.5;
    } else if (chest) {
      if (Object.keys(chest.stored).length === 0) {
        // Deposit surplus wood/stone so the pack stays light.
        let moved = 0;
        for (const id of ['wood', 'stone']) {
          const surplus = (world.inv[id] || 0) - 10;
          if (surplus > 0) {
            chest.stored[id] = surplus;
            world.inv[id] -= surplus;
            moved += surplus;
          }
        }
        world.msg = moved > 0 ? 'Stored ' + moved + ' surplus supplies in the chest.' : 'Chest is empty. Carry more than 10 wood or stone to store some.';
        world.msgT = 2.5;
      } else {
        for (const [id, n] of Object.entries(chest.stored)) addItem(world, id, n);
        chest.stored = {};
        world.msg = 'Took everything back out of the chest.';
        world.msgT = 2.5;
      }
    } else if (fire) {
      cookAtFire(world);
    } else {
      const node = nearestNode(world, CONFIG.INTERACT_RANGE);
      if (node && (node.kind === 'bush' || node.kind === 'herb' || node.kind === 'icebush' || node.kind === 'relic')) {
        gatherNode(world, node, step * 8);
      }
    }
  }

  // --- building from the hotbar / panel: input.build names a structure ---
  if (inp.build) placeStructure(world, inp.build);

  // --- clock, day/night ---
  const prevClock = world.clock;
  const dayLen = CONFIG.DAY_LEN * dayLenMult(world);
  world.clock += step / dayLen;
  world.t += step;
  if (world.clock >= 1) {
    world.clock -= 1;
    world.day += 1;
    events |= CONFIG.EV.DAY;
    world.bossSpawned = false;
    // Night creatures retreat at dawn (bosses stay until slain).
    world.enemies = world.enemies.filter(
      (e) => e.kind === 'boar' || e.kind === 'gloomfang' || e.kind === 'emberfiend',
    );
    world.msg = 'Day ' + world.day + ' dawns over Emberwild.';
    world.msgT = 3;
    if (world.mode === 'trials' && world.trial === 0 && (world.quests.flags.woodGathered || 0) < 20) {
      world.quests.flags.trialFailedAtDawn = true;
    }
  }
  if (prevClock < CONFIG.DAY_FRAC && world.clock >= CONFIG.DAY_FRAC) {
    events |= CONFIG.EV.NIGHT;
    world.msg = 'Night falls. The wilds grow hungry.';
    world.msgT = 3;
    // Night packs grow with each night.
    const packN = Math.min(
      CONFIG.SPAWN.wolfPackMax,
      CONFIG.SPAWN.wolfPackBase + Math.floor(world.day / 2),
    );
    spawnPack(world, 'wolf', packN);
    if (world.day === 3 || world.day === 6) {
      spawnBoss(world, 'gloomfang');
      events |= CONFIG.EV.BOSS;
    } else if (world.mode === 'story' && world.day === CONFIG.STORY_FINAL_NIGHT) {
      spawnBoss(world, 'emberfiend');
      events |= CONFIG.EV.BOSS;
    }
    if (world.mode === 'trials' && world.trial === 1) {
      world.weather = 'storm';
      world.weatherT = 60;
    }
  }

  // --- weather ---
  world.weatherT -= step;
  if (world.weatherT <= 0) {
    const next = pickWeather(world);
    if (next !== world.weather) {
      world.weather = next;
      events |= CONFIG.EV.WEATHER;
      const names = { clear: 'The sky clears.', rain: 'Rain begins to fall.', fog: 'Fog rolls in.', storm: 'A storm breaks!', cold: 'A cold snap bites!' };
      world.msg = names[next] || 'The weather changes.';
      world.msgT = 3;
    }
    world.weatherT = CONFIG.WEATHER_HOLD + rngInt(world.rng, 0, 30);
  }
  if (world.weather === 'storm' && isNight(world) && world.rng.next() < step * 0.02) {
    // Lightning can drop charcoal.
    if (world.rng.next() < 0.5) {
      addItem(world, 'charcoal', 1);
      world.msg = 'Lightning strikes! Charcoal left behind.';
      world.msgT = 2.5;
    } else {
      world.msg = 'Lightning splits the sky.';
      world.msgT = 2;
    }
    addParts(world, p.x + rngRange(world.rng, -160, 160), p.y + rngRange(world.rng, -120, 120), 8, '#ffe08a');
  }
  const sheltered = !!nearestStructure(world, 'shelter', CONFIG.STRUCT.shelter.radius);
  if (world.weather === 'rain' && !sheltered) {
    p.thirst = Math.min(100, p.thirst + 3 * step);
  }

  // --- vitals ---
  const night = isNight(world);
  const biome = biomeAt(world, p.x, p.y);
  const fire = nearLitFire(world, CONFIG.STRUCT.campfire.radius);
  const cold = night || biome === 'frostmere' || world.weather === 'cold' || world.weather === 'storm';
  p.hunger = Math.max(0, p.hunger - CONFIG.DRAIN.hunger * hungerMult(world) * step);
  p.thirst = Math.max(0, p.thirst - CONFIG.DRAIN.thirst * step);
  if (fire) {
    p.warmth = Math.min(100, p.warmth + CONFIG.DRAIN.warmthNearFire * step);
  } else if (cold && !sheltered) {
    let rate = CONFIG.DRAIN.warmthNight;
    if (biome === 'frostmere') rate = CONFIG.DRAIN.warmthColdBiome;
    if (world.weather === 'cold') rate = CONFIG.DRAIN.warmthColdBiome * 1.2;
    if (world.weather === 'storm') rate = CONFIG.DRAIN.warmthStorm;
    p.warmth = Math.max(0, p.warmth - rate * warmthLossMult(world) * step);
  } else if (!night && biome !== 'frostmere') {
    p.warmth = Math.min(100, p.warmth + 4 * step);
  }
  if (p.hunger <= 0 || p.thirst <= 0) {
    p.hp -= CONFIG.DRAIN.hpStarve * step;
    if (p.hp <= 0) {
      p.hp = 0;
      p.dead = true;
      world.over = true;
      world.screen = 'over';
      world.overReason = p.hunger <= 0 ? 'Starved in the wilds.' : 'Died of thirst.';
      events |= CONFIG.EV.OVER;
    }
  } else if (p.hunger > 50 && p.thirst > 50 && p.warmth > 50 && p.hp < p.maxHp) {
    p.hp = Math.min(p.maxHp, p.hp + CONFIG.DRAIN.hpRegenFed * step);
  }
  // Resting near a bedroll restores stamina and a little health.
  if (nearestStructure(world, 'bedroll', 90) && !p.moving) {
    p.stamina = Math.min(100, p.stamina + 30 * step);
    p.hp = Math.min(p.maxHp, p.hp + 2 * step);
  }
  // Trial 1 rule: any lit fire during the storm night fails the trial.
  if (world.mode === 'trials' && world.trial === 1 && night && world.weather === 'storm' && fire) {
    world.quests.flags.litFireDuringStorm = true;
  }

  // --- nodes regrow ---
  for (const n of world.nodes) {
    if (n.amt <= 0 && n.kind !== 'pond' && n.respawn > 0) {
      n.respawn -= step;
      if (n.respawn <= 0) {
        n.amt = n.max;
        n.respawn = 0;
      }
    }
  }

  // --- structures: farm growth, chest decay-free, fire upkeep ---
  for (const s of world.structures) {
    if (s.type === 'farm' && s.growth < 1) {
      let rate = step / CONFIG.STRUCT.farm.growTime;
      if (world.relics.includes('seed')) rate *= 2;
      s.growth = Math.min(1, s.growth + rate);
    }
  }
  // Remove destroyed structures.
  for (let i = world.structures.length - 1; i >= 0; i--) {
    if (world.structures[i].hp <= 0) {
      addParts(world, world.structures[i].x, world.structures[i].y, 8, '#8a8a7a');
      world.structures.splice(i, 1);
    }
  }

  // --- spawning ---
  world.spawnT -= step;
  world.animalT -= step;
  if (world.animalT <= 0) {
    world.animalT = CONFIG.SPAWN.animalSpawnInterval;
    const rabbits = world.animals.filter((a) => a.kind === 'rabbit').length;
    const deer = world.animals.filter((a) => a.kind === 'deer').length;
    if (!night && rabbits < CONFIG.SPAWN.rabbitCap) world.animals.push(makeAnimal(world, world.rng, 'rabbit'));
    if (!night && deer < CONFIG.SPAWN.deerCap && world.rng.next() < 0.5) world.animals.push(makeAnimal(world, world.rng, 'deer'));
    const boars = world.enemies.filter((e) => e.kind === 'boar').length;
    if (boars < CONFIG.SPAWN.boarCap && world.rng.next() < 0.4) {
      const b = spawnPack(world, 'boar', 1);
      void b;
    }
    if (night) {
      const wisps = world.enemies.filter((e) => e.kind === 'wisp').length;
      if (wisps < CONFIG.SPAWN.wispCap && world.rng.next() < 0.5) spawnPack(world, 'wisp', 1);
    }
  }
  if (night && world.spawnT <= 0) {
    world.spawnT = CONFIG.SPAWN.wolfSpawnInterval;
    if (world.rng.next() < 0.6) {
      spawnPack(world, 'wolf', rngInt(world.rng, 1, 2));
    }
  }

  // --- creatures ---
  updateAnimals(world, step);
  updateEnemies(world, step);
  updateCrafting(world, step);

  // --- pending XP (queued by kills, gathers, crafts, quests) ---
  const pending = world.quests.flags.pendingXp || 0;
  if (pending > 0) {
    world.quests.flags.pendingXp = 0;
    gainXp(world, pending);
  }

  // --- particles / floating text ---
  for (let i = world.parts.length - 1; i >= 0; i--) {
    const pt = world.parts[i];
    pt.life -= step;
    pt.x += pt.vx * step;
    pt.y += pt.vy * step;
    pt.vy += 160 * step;
    if (pt.life <= 0) world.parts.splice(i, 1);
  }
  for (let i = world.floats.length - 1; i >= 0; i--) {
    const f = world.floats[i];
    f.life -= step;
    f.y -= 24 * step;
    if (f.life <= 0) world.floats.splice(i, 1);
  }
  if (world.msgT > 0) world.msgT -= step;

  // --- quests and win/lose ---
  events |= checkQuests(world);
  // checkQuests may queue more XP; apply it next step (keeps ordering stable).
  events |= checkWinLose(world);
  if (world.victory) events |= CONFIG.EV.VICTORY;
  if (world.over) events |= CONFIG.EV.OVER;

  // --- best tracking (main.js persists it to localStorage) ---
  if (world.mode === 'survive') world.best.survive = Math.max(world.best.survive, world.day);
  if (world.mode === 'story') world.best.story = Math.max(world.best.story, world.day);
  if (world.mode === 'trials' && world.victory) world.best.trials = Math.max(world.best.trials, 1);

  // Damage taken through entities sets EV_HIT directly on world.events;
  // fold it into the returned mask.
  events |= world.events;
  world.events = events;
  return events;
}
