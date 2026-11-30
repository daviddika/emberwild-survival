// Emberwild — crafting.js (Builder A, core simulation)
// Inventory, hotbar, recipes, timed crafts, building placement, cooking,
// eating, XP and level-up upgrades. Pure simulation: no DOM, canvas, audio,
// or network. All randomness goes through world.rng.

import { CONFIG } from './config.js';
import { RECIPES as CONTENT_RECIPES, ITEMS as CONTENT_ITEMS } from './content.js';
import { rngShuffle } from './random.js';

// Fallback recipe table (contract shapes) used only when content.js does
// not provide a recipe for an id, so the simulation still plays.
const FALLBACK_RECIPES = [
  { id: 'axe', name: 'Stone Axe', out: 'axe', qty: 1, cost: { wood: 2, stone: 2 }, time: 2, needs: null, desc: 'Chops trees much faster than bare hands.' },
  { id: 'pickaxe', name: 'Stone Pickaxe', out: 'pickaxe', qty: 1, cost: { wood: 2, stone: 3 }, time: 2, needs: null, desc: 'Mines rock and ore much faster.' },
  { id: 'torch', name: 'Torch', out: 'torch', qty: 1, cost: { wood: 1, fiber: 1, charcoal: 1 }, time: 1, needs: null, desc: 'A hand light for the dark. Use it to light a campfire.' },
  { id: 'campfire', name: 'Campfire', out: 'campfire', qty: 1, cost: { wood: 3, stone: 2 }, time: 2.5, needs: null, desc: 'Warmth, light, and a place to cook.' },
  { id: 'bedroll', name: 'Bedroll', out: 'bedroll', qty: 1, cost: { fiber: 3, hide: 1 }, time: 2, needs: null, desc: 'Rest near it to recover stamina and health.' },
  { id: 'spear', name: 'Wooden Spear', out: 'spear', qty: 1, cost: { wood: 3, bone: 1 }, time: 2, needs: null, desc: 'A thrusting weapon. Stronger than bare hands.' },
  { id: 'bow', name: 'Bow', out: 'bow', qty: 1, cost: { wood: 3, fiber: 2 }, time: 2.5, needs: null, desc: 'Shoot arrows from a distance.' },
  { id: 'arrow', name: 'Arrows', out: 'arrow', qty: 5, cost: { wood: 1, bone: 1 }, time: 1.5, needs: null, desc: 'Five arrows for your bow.' },
  { id: 'stew', name: 'Cooked Stew', out: 'stew', qty: 1, cost: { meat: 1, berry: 1 }, time: 2, needs: 'fire', desc: 'A hot meal. Restores a lot of hunger and some health.' },
  { id: 'bandage', name: 'Bandage', out: 'bandage', qty: 1, cost: { fiber: 2, herb: 1 }, time: 1.5, needs: null, desc: 'Stops bleeding. Restores 25 health when used.' },
  { id: 'wall', name: 'Wooden Wall', out: 'wall', qty: 1, cost: { wood: 4 }, time: 2, needs: null, desc: 'Blocks enemies. Place it to guard your camp.' },
  { id: 'spikes', name: 'Spike Trap', out: 'spikes', qty: 1, cost: { wood: 3, stone: 1 }, time: 2, needs: null, desc: 'Wounds enemies that cross it.' },
  { id: 'chest', name: 'Storage Chest', out: 'chest', qty: 1, cost: { wood: 4 }, time: 2, needs: null, desc: 'Stores extra supplies at your camp.' },
  { id: 'farm', name: 'Farm Plot', out: 'farm', qty: 1, cost: { wood: 2, fiber: 2 }, time: 2, needs: null, desc: 'Grows berries over two days.' },
  { id: 'rod', name: 'Fishing Rod', out: 'rod', qty: 1, cost: { wood: 2, fiber: 1 }, time: 2, needs: null, desc: 'Fish at ponds much faster.' },
  { id: 'cloak', name: 'Warm Cloak', out: 'cloak', qty: 1, cost: { hide: 2, fiber: 2 }, time: 2.5, needs: null, desc: 'Slows warmth loss in the cold.' },
  { id: 'cookedfish', name: 'Cooked Fish', out: 'cookedfish', qty: 1, cost: { rawfish: 1 }, time: 1.5, needs: 'fire', desc: 'Fish cooked over a fire. Filling and safe.' },
];

// Fallback food values used only when content.js has no eat table for an item.
const FALLBACK_EAT = {
  berry: { hunger: 8, thirst: 2, hp: 0 },
  iceberry: { hunger: 10, thirst: 4, hp: 2 },
  herb: { hunger: 2, thirst: 0, hp: 4 },
  meat: { hunger: 10, thirst: 0, hp: -2 },
  rawfish: { hunger: 8, thirst: 0, hp: -2 },
  cookedfish: { hunger: 22, thirst: 0, hp: 4 },
  stew: { hunger: 38, thirst: 5, hp: 14 },
};

const FALLBACK_WEAPON_DMG = { spear: 15, axe: 11, bow: 18 };

// Structure build costs when placing directly (without a crafted item).
const STRUCT_COST = {
  campfire: { wood: 3, stone: 2 },
  wall: { wood: 4 },
  spikes: { wood: 3, stone: 1 },
  chest: { wood: 4 },
  farm: { wood: 2, fiber: 2 },
  bedroll: { fiber: 3, hide: 1 },
  shelter: { wood: 6, fiber: 4 },
};

export const UPGRADES = [
  { id: 'vitality', name: 'Vitality', desc: '+20 max HP and heal 20 now' },
  { id: 'swift', name: 'Swift Feet', desc: '+12% movement speed' },
  { id: 'strong', name: 'Strong Arms', desc: '+25% melee and bow damage' },
  { id: 'gatherer', name: 'Gatherer', desc: '+50% gathering speed' },
  { id: 'pack', name: 'Big Pack', desc: '+10 inventory slots' },
  { id: 'longday', name: 'Long Days', desc: 'Day length +20%' },
  { id: 'ironstomach', name: 'Iron Stomach', desc: 'Hunger drains 25% slower' },
  { id: 'thickskin', name: 'Thick Skin', desc: 'Take 15% less damage' },
];

function allRecipes() {
  const list = (CONTENT_RECIPES && CONTENT_RECIPES.length ? CONTENT_RECIPES : FALLBACK_RECIPES).slice();
  // Fill any missing fallback ids so all 15+ required recipes always exist.
  for (const fb of FALLBACK_RECIPES) {
    if (!list.some((r) => r.id === fb.id)) list.push(fb);
  }
  return list;
}

export function findRecipe(recipeId) {
  return allRecipes().find((r) => r.id === recipeId) || null;
}

export function recipeCost(recipeId) {
  const r = findRecipe(recipeId);
  return r ? r.cost || {} : null;
}

export function invTotal(world) {
  let n = 0;
  for (const v of Object.values(world.inv)) n += v;
  return n;
}

export function invCap(world) {
  const packs = (world.upgrades || []).filter((u) => u === 'pack').length;
  return CONFIG.INV_CAP_BASE + packs * CONFIG.INV_CAP_PER_PACK;
}

export function addItem(world, id, n) {
  if (!id || !n) return false;
  if (invTotal(world) + n > invCap(world)) {
    world.msg = 'Pack is full! Craft a Big Pack or use a chest.';
    world.msgT = 2;
    return false;
  }
  world.inv[id] = (world.inv[id] || 0) + n;
  return true;
}

export function removeItem(world, id, n) {
  if ((world.inv[id] || 0) < n) return false;
  world.inv[id] -= n;
  if (world.inv[id] <= 0) delete world.inv[id];
  return true;
}

function hasCost(world, cost) {
  for (const [id, n] of Object.entries(cost || {})) {
    if ((world.inv[id] || 0) < n) return false;
  }
  return true;
}

function nearLitFire(world) {
  for (const s of world.structures) {
    if (s.type === 'campfire' && s.lit && s.hp > 0) {
      const dx = s.x - world.player.x;
      const dy = s.y - world.player.y;
      if (dx * dx + dy * dy < 160 * 160) return true;
    }
  }
  return false;
}

export function canCraft(world, recipeId) {
  const r = findRecipe(recipeId);
  if (!r) return false;
  if (world.crafting) return false; // one craft at a time
  if (!hasCost(world, r.cost)) return false;
  if (r.needs === 'fire' && !nearLitFire(world)) return false;
  // The finished item must fit: crafting frees the cost's space first.
  const costQty = Object.values(r.cost || {}).reduce((a, b) => a + b, 0);
  if (invTotal(world) - costQty + (r.qty || 1) > invCap(world)) return false;
  return true;
}

export function craft(world, recipeId) {
  if (!canCraft(world, recipeId)) return false;
  const r = findRecipe(recipeId);
  for (const [id, n] of Object.entries(r.cost || {})) removeItem(world, id, n);
  world.crafting = { recipeId: r.id, t: r.time || 1.5, total: r.time || 1.5 };
  return true;
}

export function updateCrafting(world, dt) {
  const c = world.crafting;
  if (!c) return;
  c.t -= dt;
  if (c.t > 0) return;
  world.crafting = null;
  const r = findRecipe(c.recipeId);
  if (!r) return;
  // If the pack filled up while crafting, hold the finished item and retry
  // shortly instead of silently losing it.
  if (!addItem(world, r.out, r.qty || 1)) {
    world.crafting = { recipeId: r.id, t: 1, total: r.time || 1.5 };
    world.msg = 'Pack is full! Make space for the crafted ' + r.name + '.';
    world.msgT = 2;
    return;
  }
  world.stats.crafted += 1;
  world.events |= CONFIG.EV.CRAFT;
  world.msg = 'Crafted ' + r.name + '!';
  world.msgT = 2.5;
  // Quest flags for crafted gear.
  if (r.out === 'bow') world.quests.flags.bow = true;
  if (r.out === 'campfire') world.quests.flags.craftedFire = true;
  world.floats.push({
    x: world.player.x, y: world.player.y - 24,
    text: '+' + (r.qty || 1) + ' ' + r.name, color: '#ffe08a', life: 1.4,
  });
  // Small XP reward for finishing a craft.
  gainXp(world, CONFIG.COMBAT.xpPerCraft);
}

export function placeStructure(world, type) {
  const p = world.player;
  if (!STRUCT_COST[type]) return false;
  if (world.structures.some((s) => s.type === type && s.hp > 0
    && Math.hypot(s.x - p.x, s.y - p.y) < 60)) {
    world.msg = 'Too close to another structure.';
    world.msgT = 2;
    return false;
  }
  // Prefer spending a crafted placeable item; otherwise pay the build cost.
  let paid = false;
  if ((world.inv[type] || 0) > 0) {
    removeItem(world, type, 1);
    paid = true;
  } else {
    const cost = STRUCT_COST[type] || {};
    if (hasCost(world, cost)) {
      for (const [id, n] of Object.entries(cost)) removeItem(world, id, n);
      paid = true;
    }
  }
  if (!paid) {
    world.msg = 'Not enough materials to build that.';
    world.msgT = 2;
    return false;
  }
  // Place just in front of the player.
  const a = p.facing >= 0 ? 0 : Math.PI;
  const x = Math.max(40, Math.min(CONFIG.WORLD_W - 40, p.x + Math.cos(a) * 46));
  const y = Math.max(40, Math.min(CONFIG.WORLD_H - 40, p.y + 26));
  const def = CONFIG.STRUCT[type] || { hp: 50 };
  const s = {
    id: world.structures.length + 1,
    type, x, y,
    hp: def.hp || 50,
    lit: type === 'campfire',
    growth: 0,
    stored: {},
  };
  world.structures.push(s);
  world.stats.built += 1;
  world.events |= CONFIG.EV.BUILD;
  world.msg = 'Built a ' + type + '!';
  world.msgT = 2.5;
  if (type === 'campfire') {
    world.quests.flags.fire = true;
    world.quests.flags.campfireLit = true;
  }
  if (type === 'shelter' || type === 'bedroll') world.quests.flags.shelter = true;
  if (type === 'farm') world.quests.flags.farm = true;
  return true;
}

export function cookAtFire(world) {
  if (!nearLitFire(world)) {
    world.msg = 'You need to be near a lit campfire to cook.';
    world.msgT = 2;
    return false;
  }
  if ((world.inv.rawfish || 0) > 0) {
    removeItem(world, 'rawfish', 1);
    addItem(world, 'cookedfish', 1);
    world.stats.cooked += 1;
    world.events |= CONFIG.EV.CRAFT;
    world.msg = 'Cooked a fish over the fire.';
    world.msgT = 2;
    return true;
  }
  if ((world.inv.meat || 0) > 0 && (world.inv.berry || 0) > 0) {
    removeItem(world, 'meat', 1);
    removeItem(world, 'berry', 1);
    addItem(world, 'stew', 1);
    world.stats.cooked += 1;
    world.events |= CONFIG.EV.CRAFT;
    world.msg = 'Cooked a hearty stew.';
    world.msgT = 2;
    return true;
  }
  world.msg = 'Nothing to cook. Bring meat and berries, or a raw fish.';
  world.msgT = 2;
  return false;
}

function eatValues(itemId) {
  const fromContent = CONTENT_ITEMS && CONTENT_ITEMS[itemId] && CONTENT_ITEMS[itemId].eat;
  if (fromContent) return fromContent;
  return FALLBACK_EAT[itemId] || null;
}

export function eatItem(world, itemId) {
  const eat = eatValues(itemId);
  if (!eat) {
    world.msg = 'You cannot eat that.';
    world.msgT = 2;
    return false;
  }
  if ((world.inv[itemId] || 0) <= 0) return false;
  removeItem(world, itemId, 1);
  const p = world.player;
  p.hunger = Math.min(100, p.hunger + (eat.hunger || 0));
  p.thirst = Math.min(100, p.thirst + (eat.thirst || 0));
  p.hp = Math.min(p.maxHp, p.hp + (eat.hp || 0));
  world.events |= CONFIG.EV.EAT;
  world.floats.push({
    x: p.x, y: p.y - 24,
    text: '+' + (eat.hunger || 0) + ' food', color: '#b8e8a0', life: 1.2,
  });
  if (itemId === 'stew' || itemId === 'cookedfish') {
    world.quests.flags.meal = true;
  }
  return true;
}

export function useHotbar(world) {
  const sel = (world.hotbar || [])[world.sel || 0];
  if (!sel) return false;
  if (eatValues(sel)) return eatItem(world, sel);
  if (sel === 'bandage') {
    if ((world.inv.bandage || 0) <= 0) {
      world.msg = 'No bandages left.';
      world.msgT = 2;
      return false;
    }
    removeItem(world, 'bandage', 1);
    world.player.hp = Math.min(world.player.maxHp, world.player.hp + 25);
    world.events |= CONFIG.EV.EAT;
    world.floats.push({
      x: world.player.x, y: world.player.y - 24,
      text: '+25 hp', color: '#b8e8a0', life: 1.2,
    });
    return true;
  }
  if (sel === 'torch') {
    // Light the nearest unlit campfire with the torch.
    for (const s of world.structures) {
      if (s.type === 'campfire' && !s.lit && s.hp > 0) {
        const d = Math.hypot(s.x - world.player.x, s.y - world.player.y);
        if (d < 140) {
          s.lit = true;
          removeItem(world, 'torch', 1);
          world.quests.flags.fire = true;
          world.quests.flags.campfireLit = true;
          world.msg = 'The campfire catches light.';
          world.msgT = 2.5;
          return true;
        }
      }
    }
    world.msg = 'No unlit campfire nearby.';
    world.msgT = 2;
    return false;
  }
  world.msg = 'Nothing to use there. Select food or a bandage.';
  world.msgT = 2;
  return false;
}

export function gainXp(world, n) {
  if (!n || world.player.dead) return;
  const p = world.player;
  p.xp += n;
  while (p.xp >= p.xpNext && p.level < 30) {
    p.xp -= p.xpNext;
    p.level += 1;
    p.xpNext = Math.round(p.xpNext * CONFIG.LEVEL.xpNextMult);
    // Offer three upgrade choices (seeded, no repeats in one offer).
    const pool = rngShuffle(world.rng, UPGRADES.map((u) => u.id));
    world.levelChoices = pool.slice(0, CONFIG.LEVEL.choices);
    world.screen = 'levelup';
    world.events |= CONFIG.EV.LEVEL;
    world.msg = 'Level up! Choose an upgrade.';
    world.msgT = 3;
  }
}

export function applyUpgrade(world, upId) {
  const up = UPGRADES.find((u) => u.id === upId);
  if (!up) return false;
  const p = world.player;
  world.upgrades.push(upId);
  if (upId === 'vitality') {
    p.maxHp += 20;
    p.hp = Math.min(p.maxHp, p.hp + 20);
  }
  // swift / strong / gatherer / longday / ironstomach / thickskin are
  // read as multipliers from world.upgrades wherever they apply.
  world.levelChoices = null;
  world.screen = 'play';
  world.msg = 'Upgrade: ' + up.name + '!';
  world.msgT = 3;
  return true;
}

// Multipliers derived from owned upgrades and relics (read by world.js).
export function speedMult(world) {
  let m = 1;
  if (world.relics.includes('boots')) m *= 1.1;
  m *= 1 + 0.12 * world.upgrades.filter((u) => u === 'swift').length;
  return m;
}

export function damageMult(world) {
  let m = 1;
  if (world.relics.includes('fang')) m *= 1.2;
  m *= 1 + 0.25 * world.upgrades.filter((u) => u === 'strong').length;
  return m;
}

export function gatherMult(world) {
  let m = 1;
  m *= 1 + 0.5 * world.upgrades.filter((u) => u === 'gatherer').length;
  return m;
}

export function hungerMult(world) {
  let m = 1;
  if (world.relics.includes('charm')) m *= 0.8;
  m *= Math.pow(0.75, world.upgrades.filter((u) => u === 'ironstomach').length);
  return m;
}

export function warmthLossMult(world) {
  let m = 1;
  if (world.relics.includes('cloak')) m *= 0.7;
  if (world.inv.cloak) m *= 0.8; // a crafted warm cloak also helps
  return m;
}

export function damageTakenMult(world) {
  return Math.pow(0.85, world.upgrades.filter((u) => u === 'thickskin').length);
}

export function dayLenMult(world) {
  return 1 + 0.2 * world.upgrades.filter((u) => u === 'longday').length;
}

export function weaponDmg(world) {
  const sel = (world.hotbar || [])[world.sel || 0];
  let base = CONFIG.COMBAT.handsDmg;
  if (sel === 'spear') base = CONFIG.COMBAT.spearDmg;
  else if (sel === 'axe') base = CONFIG.COMBAT.axeDmg;
  else if (sel === 'bow') base = CONFIG.COMBAT.bowDmg;
  else if (sel && CONTENT_ITEMS && CONTENT_ITEMS[sel] && CONTENT_ITEMS[sel].dmg) {
    base = CONTENT_ITEMS[sel].dmg;
  } else if (sel && FALLBACK_WEAPON_DMG[sel]) {
    base = FALLBACK_WEAPON_DMG[sel];
  }
  return Math.round(base * damageMult(world));
}
