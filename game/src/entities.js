// Emberwild — entities.js (Builder A, core simulation)
// Creatures: player combat helpers, animal AI, enemy AI, bosses, drops.
// Pure simulation: no DOM, canvas, audio, or network access. All randomness
// goes through world.rng so a seed plus the same inputs replay identically.

import { CONFIG } from './config.js';
import { ENEMIES as CONTENT_ENEMIES } from './content.js';

// Fallback enemy stats used only when a kind is missing from content.js,
// so the simulation still runs with the contract's numbers.
const FALLBACK_ENEMIES = {
  wolf: { hp: 30, speed: 120, dmg: 8, drop: { meat: 1, hide: 1, bone: 1 } },
  boar: { hp: 45, speed: 150, dmg: 12, drop: { meat: 2, hide: 1 } },
  wisp: { hp: 20, speed: 90, dmg: 6, drop: { bone: 1 } },
  rabbit: { hp: 8, speed: 140, drop: { meat: 1 } },
  deer: { hp: 20, speed: 160, drop: { meat: 2, hide: 1 } },
  gloomfang: { hp: 220, speed: 140, dmg: 16, drop: { hide: 3, bone: 3 } },
  emberfiend: { hp: 320, speed: 130, dmg: 20, drop: {} },
};

function enemyDef(kind) {
  const fromContent = CONTENT_ENEMIES && CONTENT_ENEMIES[kind];
  const fb = FALLBACK_ENEMIES[kind] || { hp: 20, speed: 100, dmg: 6, drop: {} };
  if (!fromContent) return fb;
  return {
    hp: fromContent.hp ?? fb.hp,
    speed: fromContent.speed ?? fb.speed,
    dmg: fromContent.dmg ?? fb.dmg,
    drop: fromContent.drop || fb.drop || {},
  };
}

let nextId = 1;

function dist(ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  return Math.sqrt(dx * dx + dy * dy);
}

function clampToWorld(world, e, r) {
  e.x = Math.max(r, Math.min(CONFIG.WORLD_W - r, e.x));
  e.y = Math.max(r, Math.min(CONFIG.WORLD_H - r, e.y));
}

// Walls block movement: push a creature out of every wall circle.
function collideWalls(world, e, r) {
  for (const s of world.structures) {
    if (s.type !== 'wall' || s.hp <= 0) continue;
    const d = dist(e.x, e.y, s.x, s.y);
    const min = CONFIG.STRUCT.wall.radius + r;
    if (d < min && d > 0.001) {
      const push = (min - d) / d;
      e.x -= (s.x - e.x) * push;
      e.y -= (s.y - e.y) * push;
    }
  }
}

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
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - 40,
      life: 0.5 + world.rng.next() * 0.4,
      maxLife: 0.9,
      color,
      size: 2 + world.rng.next() * 3,
    });
  }
  if (world.parts.length > 220) world.parts.splice(0, world.parts.length - 220);
}

function makeCreature(world, kind, x, y, isEnemy) {
  const def = enemyDef(kind);
  const base = {
    id: nextId++,
    kind,
    x, y,
    hp: def.hp,
    maxHp: def.hp,
    state: 'wander',
    tx: x, ty: y,
    t: 0,
    attackT: 0,
    telegraph: 0,
  };
  if (isEnemy) base.spikeT = 0;
  return base;
}

function pickWanderTarget(world, e, range) {
  const a = world.rng.next() * Math.PI * 2;
  const d = 40 + world.rng.next() * range;
  e.tx = Math.max(30, Math.min(CONFIG.WORLD_W - 30, e.x + Math.cos(a) * d));
  e.ty = Math.max(30, Math.min(CONFIG.WORLD_H - 30, e.y + Math.sin(a) * d));
}

function moveToward(e, tx, ty, speed, dt) {
  const dx = tx - e.x;
  const dy = ty - e.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < 1) return true;
  const step = Math.min(d, speed * dt);
  e.x += (dx / d) * step;
  e.y += (dy / d) * step;
  return d - step < 2;
}

// ---------------------------------------------------------------- animals
export function updateAnimals(world, dt) {
  const p = world.player;
  for (let i = world.animals.length - 1; i >= 0; i--) {
    const a = world.animals[i];
    a.t -= dt;
    const def = enemyDef(a.kind);
    const dPlayer = dist(a.x, a.y, p.x, p.y);

    if (a.state === 'flee') {
      // Run away from the player.
      const dx = a.x - p.x;
      const dy = a.y - p.y;
      const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
      a.x += (dx / d) * def.speed * 1.15 * dt;
      a.y += (dy / d) * def.speed * 1.15 * dt;
      if (dPlayer > 320 || a.t <= 0) {
        a.state = 'wander';
        a.t = 1 + world.rng.next() * 2;
        pickWanderTarget(world, a, 160);
      }
    } else {
      // graze / wander; flee when the player gets close.
      if (dPlayer < 110 && !p.dead) {
        a.state = 'flee';
        a.t = 1.5 + world.rng.next();
      } else if (a.t <= 0) {
        if (world.rng.next() < 0.45) {
          a.state = 'graze';
          a.t = 1 + world.rng.next() * 2.5;
        } else {
          a.state = 'wander';
          a.t = 1 + world.rng.next() * 2;
          pickWanderTarget(world, a, 200);
        }
      } else if (a.state === 'wander') {
        moveToward(a, a.tx, a.ty, def.speed * 0.35, dt);
      }
    }
    clampToWorld(world, a, 12);
    collideWalls(world, a, 12);
  }
}

// ---------------------------------------------------------------- enemies
export function updateEnemies(world, dt) {
  const p = world.player;
  const night = world.clock >= CONFIG.DAY_FRAC;
  for (let i = world.enemies.length - 1; i >= 0; i--) {
    const e = world.enemies[i];
    const def = enemyDef(e.kind);
    const dPlayer = dist(e.x, e.y, p.x, p.y);
    const isBoss = e.kind === 'gloomfang' || e.kind === 'emberfiend';
    e.t -= dt;
    if (e.attackT > 0) e.attackT -= dt;
    if (e.telegraph > 0) e.telegraph -= dt;

    // Spikes damage enemies that cross them.
    e.spikeT -= dt;
    if (e.spikeT <= 0) {
      for (const s of world.structures) {
        if (s.type !== 'spikes' || s.hp <= 0) continue;
        if (dist(e.x, e.y, s.x, s.y) < CONFIG.STRUCT.spikes.radius + 12) {
          e.hp -= CONFIG.STRUCT.spikes.dmg;
          e.spikeT = CONFIG.STRUCT.spikes.tick;
          s.hp -= 2; // spikes wear down as they bite
          addParts(world, e.x, e.y, 4, '#c8b8a0');
          if (e.hp <= 0) break;
        }
      }
    }
    if (e.hp <= 0) {
      killEnemy(world, i, e);
      continue;
    }

    // The wolf-repelling horn relic makes wolves keep their distance.
    const horned = world.relics.includes('horn') && e.kind === 'wolf';
    if (horned && dPlayer < 200 && e.state !== 'flee') {
      e.state = 'flee';
      e.t = 1.5;
    }

    if (p.dead) {
      // No prey: wander.
      if (e.t <= 0) {
        e.state = 'wander';
        e.t = 2;
        pickWanderTarget(world, e, 220);
      }
      if (e.state === 'wander') moveToward(e, e.tx, e.ty, def.speed * 0.3, dt);
      clampToWorld(world, e, 14);
      collideWalls(world, e, 14);
      continue;
    }

    if (e.kind === 'boar') {
      updateBoar(world, dt, e, def, dPlayer);
    } else if (e.kind === 'wisp') {
      updateWisp(world, dt, e, def, dPlayer, night);
    } else if (isBoss) {
      updateBoss(world, dt, e, def, dPlayer);
    } else {
      // Wolf: stalk from range, chase when close, flee when badly hurt.
      if (e.state === 'flee') {
        const dx = e.x - p.x;
        const dy = e.y - p.y;
        const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
        e.x += (dx / d) * def.speed * dt;
        e.y += (dy / d) * def.speed * dt;
        if (dPlayer > 340 || e.t <= 0) { e.state = 'stalk'; e.t = 1; }
      } else if (e.hp < e.maxHp * 0.25 && world.rng.next() < dt * 0.25) {
        e.state = 'flee';
        e.t = 1.2;
      } else if (e.telegraph > 0) {
        // Telegraphed lunge: hold still, then strike.
        if (e.telegraph <= 0.02 && e.attackT <= 0) {
          e.attackT = 0.4;
        }
      } else if (dPlayer < 46 && e.attackT <= 0) {
        e.telegraph = 0.45;
        addFloat(world, e.x, e.y - 20, '!', '#ff5a4a');
      } else if (e.attackT > 0) {
        // Lunge at the player.
        moveToward(e, p.x, p.y, def.speed * 2.1, dt);
        if (dPlayer < 40) {
          damagePlayer(world, def.dmg);
          e.attackT = 0;
          e.telegraph = 0;
          e.t = 0.9; // brief pause after a hit
        }
      } else if (dPlayer < 240 || e.state === 'chase') {
        e.state = 'chase';
        moveToward(e, p.x, p.y, def.speed, dt);
      } else {
        e.state = 'stalk';
        moveToward(e, p.x, p.y, def.speed * 0.45, dt);
      }
    }

    clampToWorld(world, e, 14);
    collideWalls(world, e, 14);
  }
}

function updateBoar(world, dt, e, def, dPlayer) {
  const p = world.player;
  if (e.state === 'charge') {
    // Charge in a straight line toward the locked target point.
    const arrived = moveToward(e, e.tx, e.ty, def.speed * 1.8, dt);
    if (dPlayer < 38 && e.attackT <= 0) {
      damagePlayer(world, def.dmg);
      e.attackT = 1.0;
      e.state = 'wander';
      e.t = 1;
    } else if (arrived || e.t <= 0) {
      e.state = 'wander';
      e.t = 1 + world.rng.next();
      pickWanderTarget(world, e, 160);
    }
  } else if (e.telegraph > 0) {
    // Paw the ground, facing the player, then charge.
    if (e.telegraph <= 0.02) {
      e.state = 'charge';
      e.tx = p.x;
      e.ty = p.y;
      e.t = 1.1;
    }
  } else if (dPlayer < 190 && e.attackT <= 0) {
    e.telegraph = 0.6;
    addFloat(world, e.x, e.y - 20, '!', '#ff5a4a');
  } else if (e.t <= 0) {
    e.state = 'wander';
    e.t = 1 + world.rng.next() * 2;
    pickWanderTarget(world, e, 200);
  } else if (e.state === 'wander') {
    moveToward(e, e.tx, e.ty, def.speed * 0.3, dt);
  }
}

function updateWisp(world, dt, e, def, dPlayer, night) {
  const p = world.player;
  // Wisps only hunt at night; by day they drift and fade toward the ruins.
  if (!night) {
    if (e.t <= 0) {
      e.state = 'wander';
      e.t = 2;
      pickWanderTarget(world, e, 260);
    }
    moveToward(e, e.tx, e.ty, def.speed * 0.4, dt);
    return;
  }
  if (e.telegraph > 0) {
    if (e.telegraph <= 0.02) {
      e.state = 'attack';
      e.t = 0.7;
    }
  } else if (e.state === 'attack') {
    moveToward(e, p.x, p.y, def.speed * 2.4, dt);
    if (dPlayer < 36 && e.attackT <= 0) {
      damagePlayer(world, def.dmg);
      e.attackT = 1.1;
      e.state = 'wander';
      e.t = 1;
    } else if (e.t <= 0) {
      e.state = 'wander';
      e.t = 1;
    }
  } else if (dPlayer < 170 && e.attackT <= 0) {
    e.telegraph = 0.5;
    addFloat(world, e.x, e.y - 20, '~', '#9fd8ff');
  } else {
    // Slow drift toward the player, never quite committing.
    moveToward(e, p.x, p.y, def.speed * 0.55, dt);
  }
}

function updateBoss(world, dt, e, def, dPlayer) {
  const p = world.player;
  if (e.telegraph > 0) {
    // Heavy telegraphed slam: hold, then strike hard in a radius.
    if (e.telegraph <= 0.02 && e.attackT <= 0) {
      e.attackT = 0.5;
      e.tx = p.x;
      e.ty = p.y;
    }
  } else if (e.attackT > 0) {
    moveToward(e, e.tx, e.ty, def.speed * 2.0, dt);
    if (dPlayer < 62) {
      damagePlayer(world, def.dmg);
      addParts(world, p.x, p.y, 10, '#ff5a4a');
      e.attackT = 0;
      e.t = 1.2;
    } else if (dist(e.x, e.y, e.tx, e.ty) < 10) {
      // Slammed the ground where the player stood: shockwave miss.
      addParts(world, e.x, e.y, 8, '#8a8a7a');
      e.attackT = 0;
      e.t = 1.0;
    }
  } else if (dPlayer < 70 && e.t <= 0) {
    e.telegraph = 0.7;
    addFloat(world, e.x, e.y - 26, '!!!', '#ff5a4a');
  } else if (dPlayer < 420) {
    moveToward(e, p.x, p.y, def.speed, dt);
    // The Emberfiend periodically summons a wisp while it hunts.
    if (e.kind === 'emberfiend' && world.rng.next() < dt * 0.05 && world.enemies.length < 10) {
      const w = makeCreature(world, 'wisp', e.x + 40, e.y + 40, true);
      world.enemies.push(w);
      addFloat(world, e.x, e.y - 30, 'The Emberfiend calls wisps!', '#c9a0ff');
    }
  } else if (e.t <= 0) {
    e.t = 1.5;
    pickWanderTarget(world, e, 200);
  }
}

function killEnemy(world, i, e) {
  world.enemies.splice(i, 1);
  world.stats.kills += 1;
  const xp = e.kind === 'gloomfang' || e.kind === 'emberfiend'
    ? CONFIG.COMBAT.xpPerKillBoss
    : e.kind === 'boar' ? CONFIG.COMBAT.xpPerKillBoar
    : e.kind === 'wisp' ? CONFIG.COMBAT.xpPerKillWisp
    : CONFIG.COMBAT.xpPerKillWolf;
  enemyDrops(world, e);
  addParts(world, e.x, e.y, 12, '#b03030');
  addFloat(world, e.x, e.y - 18, '+' + xp + ' xp', '#ffe08a');
  if (e.kind === 'gloomfang' || e.kind === 'emberfiend') {
    world.stats.bosses += 1;
    world.quests.flags.boss = true;
    if (e.kind === 'emberfiend') world.quests.flags.emberfiendDead = true;
    world.bossNight = false;
    world.msg = e.kind === 'gloomfang' ? 'Gloomfang is slain!' : 'The Emberfiend is slain!';
    world.msgT = 4;
  }
  if (e.kind === 'wolf') {
    world.quests.flags.wolvesSlain = (world.quests.flags.wolvesSlain || 0) + 1;
  }
  // XP is granted by the caller through crafting's gainXp (world imports it);
  // store it as pending so stepWorld can apply it without a cycle.
  world.quests.flags.pendingXp = (world.quests.flags.pendingXp || 0) + xp;
}

// ---------------------------------------------------------------- spawning
function spawnSpot(world) {
  const p = world.player;
  const a = world.rng.next() * Math.PI * 2;
  const d = CONFIG.SPAWN.spawnDistMin + world.rng.next()
    * (CONFIG.SPAWN.spawnDistMax - CONFIG.SPAWN.spawnDistMin);
  return {
    x: Math.max(40, Math.min(CONFIG.WORLD_W - 40, p.x + Math.cos(a) * d)),
    y: Math.max(40, Math.min(CONFIG.WORLD_H - 40, p.y + Math.sin(a) * d)),
  };
}

export function spawnPack(world, kind, n) {
  const spot = spawnSpot(world);
  let spawned = 0;
  for (let i = 0; i < n; i++) {
    const e = makeCreature(world, kind, spot.x + (world.rng.next() - 0.5) * 90, spot.y + (world.rng.next() - 0.5) * 90, true);
    e.state = kind === 'wolf' ? 'stalk' : 'wander';
    clampToWorld(world, e, 14);
    world.enemies.push(e);
    spawned++;
  }
  world.quests.flags.packSize = (world.quests.flags.packSize || 0) + spawned;
  return spawned;
}

export function spawnBoss(world, kind) {
  const def = enemyDef(kind);
  const cx = CONFIG.WORLD_W / 2;
  const cy = CONFIG.WORLD_H / 2;
  const a = world.rng.next() * Math.PI * 2;
  const e = makeCreature(world, kind, cx + Math.cos(a) * 260, cy + Math.sin(a) * 260, true);
  // Night 6 Gloomfang returns stronger.
  if (kind === 'gloomfang' && world.day >= 6) {
    e.hp = Math.round(def.hp * 1.5);
    e.maxHp = e.hp;
  }
  e.state = 'chase';
  world.enemies.push(e);
  world.bossNight = true;
  world.bossSpawned = true;
  world.msg = kind === 'gloomfang'
    ? 'Gloomfang, the great alpha, stalks the night!'
    : 'The Emberfiend wakes beneath the ruined circle!';
  world.msgT = 5;
  return e;
}

// ---------------------------------------------------------------- combat
export function attackEnemies(world, range, dmg) {
  const p = world.player;
  let hitAny = false;
  const targets = [];
  for (const e of world.enemies) targets.push(e);
  for (const a of world.animals) targets.push(a);
  for (const t of targets) {
    const d = dist(p.x, p.y, t.x, t.y);
    if (d > range + 14) continue;
    // Melee arc: must be roughly in front of the player.
    const dx = t.x - p.x;
    const dy = t.y - p.y;
    const facingX = p.facing >= 0 ? 1 : -1;
    if (dx * facingX < -10 && Math.abs(dy) > 40) continue;
    t.hp -= dmg;
    hitAny = true;
    // Knockback away from the player.
    const dd = Math.max(1, d);
    t.x += (dx / dd) * CONFIG.COMBAT.knockback * 0.25;
    t.y += (dy / dd) * CONFIG.COMBAT.knockback * 0.25;
    addParts(world, t.x, t.y, 6, '#ff6a4a');
    addFloat(world, t.x, t.y - 18, '-' + dmg, '#ffd0c0');
    if (t.hp <= 0) {
      if (world.enemies.includes(t)) {
        const idx = world.enemies.indexOf(t);
        killEnemy(world, idx, t);
      } else {
        const idx = world.animals.indexOf(t);
        if (idx >= 0) {
          world.animals.splice(idx, 1);
          world.stats.kills += 1;
          enemyDrops(world, t);
          addParts(world, t.x, t.y, 8, '#cbb59a');
          world.quests.flags.pendingXp = (world.quests.flags.pendingXp || 0) + 10;
        }
      }
    }
  }
  return hitAny;
}

export function shootArrow(world, dx, dy) {
  const p = world.player;
  if ((world.inv.arrow || 0) <= 0) {
    world.msg = 'No arrows! Craft more at a campfire.';
    world.msgT = 2;
    return false;
  }
  if (!world.inv.bow && !(world.hotbar || []).includes('bow')) {
    world.msg = 'You need a bow to shoot.';
    world.msgT = 2;
    return false;
  }
  world.inv.arrow -= 1;
  const len = Math.max(0.001, Math.sqrt(dx * dx + dy * dy));
  const nx = dx / len;
  const ny = dy / len;
  // Hitscan arrow: nearest enemy roughly along the shot line, in range.
  let best = null;
  let bestD = Infinity;
  for (const e of world.enemies) {
    const ex = e.x - p.x;
    const ey = e.y - p.y;
    const along = ex * nx + ey * ny;
    if (along < 0 || along > CONFIG.COMBAT.arrowRange) continue;
    const perp = Math.abs(ex * ny - ey * nx);
    if (perp > 34) continue;
    if (along < bestD) { bestD = along; best = e; }
  }
  for (const a of world.animals) {
    const ex = a.x - p.x;
    const ey = a.y - p.y;
    const along = ex * nx + ey * ny;
    if (along < 0 || along > CONFIG.COMBAT.arrowRange) continue;
    const perp = Math.abs(ex * ny - ey * nx);
    if (perp > 30) continue;
    if (along < bestD) { bestD = along; best = a; }
  }
  const dmg = CONFIG.COMBAT.bowDmg + (world.relics.includes('fang') ? 4 : 0);
  if (best) {
    best.hp -= dmg;
    addParts(world, best.x, best.y, 6, '#ffe08a');
    addFloat(world, best.x, best.y - 18, '-' + dmg, '#ffd0c0');
    if (best.hp <= 0) {
      if (world.enemies.includes(best)) {
        killEnemy(world, world.enemies.indexOf(best), best);
      } else {
        const idx = world.animals.indexOf(best);
        if (idx >= 0) {
          world.animals.splice(idx, 1);
          world.stats.kills += 1;
          enemyDrops(world, best);
          world.quests.flags.pendingXp = (world.quests.flags.pendingXp || 0) + 10;
        }
      }
    }
    return true;
  }
  addParts(world, p.x + nx * 120, p.y + ny * 120, 3, '#c8b8a0');
  return true;
}

export function damagePlayer(world, dmg) {
  const p = world.player;
  if (p.dead || p.invuln > 0) return false;
  p.hp -= dmg;
  p.invuln = CONFIG.COMBAT.invulnTime;
  addParts(world, p.x, p.y, 8, '#ff5a4a');
  addFloat(world, p.x, p.y - 22, '-' + dmg, '#ff8a7a');
  world.events |= CONFIG.EV.HIT;
  if (p.hp <= 0) {
    p.hp = 0;
    p.dead = true;
    world.over = true;
    world.screen = 'over';
    world.overReason = 'Slain in the wilds.';
    world.events |= CONFIG.EV.OVER;
  }
  return true;
}

export function enemyDrops(world, e) {
  const def = enemyDef(e.kind);
  const drop = def.drop || {};
  const gained = [];
  for (const [item, n] of Object.entries(drop)) {
    world.inv[item] = (world.inv[item] || 0) + n;
    gained.push(n + ' ' + item);
  }
  if (gained.length > 0) {
    addFloat(world, e.x, e.y - 8, '+' + gained.join(', '), '#b8e8a0');
  }
}
