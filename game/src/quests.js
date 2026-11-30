// Emberwild — quests.js (Builder A, core simulation)
// The twelve-quest chain, the journal's objective checks, mode win/lose
// conditions, and run statistics. Pure simulation: no DOM, canvas, audio,
// or network. Quest conditions read world state and world.quests.flags,
// which world.js and crafting.js set as the player acts.

import { CONFIG } from './config.js';
import { QUESTS as CONTENT_QUESTS } from './content.js';

// Quest order (contract). Used when content.js is absent or short.
const FALLBACK_QUEST_IDS = [
  'fire', 'shelter', 'meal', 'night1', 'bow', 'pack',
  'relic', 'night3', 'farm', 'boss', 'ember', 'survive7',
];

export function questList() {
  if (CONTENT_QUESTS && CONTENT_QUESTS.length >= 12) return CONTENT_QUESTS;
  const base = (CONTENT_QUESTS || []).slice();
  for (const id of FALLBACK_QUEST_IDS) {
    if (!base.some((q) => q.id === id)) {
      base.push({ id, name: id, desc: '', reward: { xp: 40 } });
    }
  }
  return base;
}

export function currentQuest(world) {
  const list = questList();
  const idx = Math.min(world.quests.idx, list.length - 1);
  return list[idx] || null;
}

export function questCondition(world, questId) {
  const q = world.quests;
  const f = q.flags;
  const p = world.player;
  switch (questId) {
    case 'fire':
      return !!f.fire;
    case 'shelter':
      return !!f.shelter;
    case 'meal':
      return !!f.meal;
    case 'night1':
      return world.day >= 2;
    case 'bow':
      return !!f.bow || (world.inv.bow || 0) > 0;
    case 'pack':
      return (f.wolvesSlain || 0) >= 3;
    case 'relic':
      return world.relics.length >= 1;
    case 'night3':
      return world.day >= 4;
    case 'farm':
      return !!f.farmHarvested;
    case 'boss':
      return world.stats.bosses >= 1;
    case 'ember':
      return !!f.emberfiendDead && !!f.emberRekindled;
    case 'survive7':
      return world.mode === 'story' && world.day >= 8;
    default:
      return false;
  }
}

export function checkQuests(world) {
  const list = questList();
  let events = 0;
  // Advance through as many quests as are already satisfied (usually one).
  while (world.quests.idx < list.length) {
    const quest = list[world.quests.idx];
    if (!quest || !questCondition(world, quest.id)) break;
    world.quests.idx += 1;
    world.quests.done.push(quest.id);
    world.stats.quests += 1;
    const reward = quest.reward || {};
    if (reward.xp) {
      // XP is applied by the caller through gainXp; queue it on flags to
      // avoid a circular import (crafting.js owns gainXp).
      world.quests.flags.pendingXp = (world.quests.flags.pendingXp || 0) + reward.xp;
    }
    if (reward.item) {
      world.inv[reward.item] = (world.inv[reward.item] || 0) + (reward.qty || 1);
    }
    world.msg = 'Quest complete: ' + quest.name + '!';
    world.msgT = 4;
    world.tip = quest.desc || '';
    events |= CONFIG.EV.QUEST;
    // Only one quest per step, so the banner and XP land one at a time.
    break;
  }
  return events;
}

export function checkWinLose(world) {
  let events = 0;
  if (world.over || world.victory) return events;
  const p = world.player;

  // Losing is the same in every mode: health reaches zero.
  if (p.hp <= 0 && !p.dead) {
    p.dead = true;
    world.over = true;
    world.screen = 'over';
    world.overReason = 'Your health reached zero.';
    return CONFIG.EV.OVER;
  }

  // Story: rekindle the Great Ember at the ruined circle on the final night.
  if (world.mode === 'story' && world.quests.flags.emberRekindled) {
    world.victory = true;
    world.screen = 'over';
    world.overReason = 'The Great Ember burns again. Dawn breaks over Emberwild.';
    events |= CONFIG.EV.VICTORY;
    return events;
  }

  // Trials.
  if (world.mode === 'trials') {
    const f = world.quests.flags;
    if (world.trial === 0) {
      // Gather 20 wood before the first night falls.
      if ((f.woodGathered || 0) >= 20) {
        world.victory = true;
        world.screen = 'over';
        world.overReason = 'Trial complete: 20 wood gathered before nightfall.';
        events |= CONFIG.EV.VICTORY;
      } else if (world.clock >= CONFIG.DAY_FRAC && world.day >= 1) {
        // Night fell with the goal unmet: the trial ends in failure at dawn.
        f.trialFailedAtDawn = true;
      }
      if (f.trialFailedAtDawn && world.day >= 2 && (f.woodGathered || 0) < 20) {
        world.over = true;
        world.screen = 'over';
        world.overReason = 'Trial failed: night fell with less than 20 wood.';
        events |= CONFIG.EV.OVER;
      }
    } else if (world.trial === 1) {
      // Survive one storm night with no fire.
      if (f.litFireDuringStorm) {
        world.over = true;
        world.screen = 'over';
        world.overReason = 'Trial failed: you lit a fire during the storm night.';
        events |= CONFIG.EV.OVER;
      } else if (world.day >= 2 && world.clock < CONFIG.DAY_FRAC) {
        world.victory = true;
        world.screen = 'over';
        world.overReason = 'Trial complete: you survived the storm night with no fire.';
        events |= CONFIG.EV.VICTORY;
      }
    } else if (world.trial === 2) {
      // Defeat the wolf pack with only a spear.
      if ((f.wolvesSlain || 0) >= (f.packSize || 3) && (f.packSize || 0) > 0) {
        world.victory = true;
        world.screen = 'over';
        world.overReason = 'Trial complete: the wolf pack is defeated.';
        events |= CONFIG.EV.VICTORY;
      }
    }
  }
  return events;
}

export function runStats(world) {
  return {
    days: world.day,
    kills: world.stats.kills,
    gathered: world.stats.gathered,
    crafted: world.stats.crafted,
    quests: world.stats.quests,
    bosses: world.stats.bosses,
  };
}
