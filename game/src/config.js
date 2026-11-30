// Emberwild — config.js (Builder A, core simulation)
// Every tuning number and colour for the game lives here. Plain data only;
// nothing in this file touches the DOM, canvas, audio, or the network.

export const CONFIG = {
  // Logical playfield (canvas) and world size.
  W: 1280,
  H: 720,
  WORLD_W: 2400,
  WORLD_H: 1600,

  // Time. A full day lasts DAY_LEN seconds; DAY_FRAC of it is daylight.
  DAY_LEN: 150,
  DAY_FRAC: 0.6,
  STEP: 1 / 60,

  // Player.
  PLAYER_SPEED: 170,
  SPRINT_MULT: 1.55,
  PLAYER_R: 16,
  PLAYER_MAX_HP: 100,
  ATTACK_RANGE: 78,
  ATTACK_CD: 0.45,
  GATHER_RANGE: 84,
  INTERACT_RANGE: 70,
  PICKUP_RANGE: 90,

  // Vitals drain (points per second unless noted).
  DRAIN: {
    hunger: 100 / 240, // empty in ~4 minutes
    thirst: 100 / 200, // empty in ~3m20s
    warmthNight: 100 / 180, // empty in ~3 minutes of cold night
    warmthColdBiome: 100 / 150,
    warmthStorm: 100 / 120,
    warmthNearFire: 12, // warmth restored per second near a lit campfire
    staminaSprint: 30, // per second while sprinting
    staminaChop: 8, // per swing
    staminaRegen: 14, // per second while resting / not sprinting
    hpStarve: 2.5, // hp lost per second while hunger or thirst is 0
    hpRegenFed: 1.2, // hp regained per second while well fed and warm
  },

  // Event bitmask (returned by stepWorld, also stored on world.events).
  EV: {
    HIT: 1,
    GATHER: 2,
    CRAFT: 4,
    DAY: 8,
    NIGHT: 16,
    BOSS: 32,
    QUEST: 64,
    OVER: 128,
    EAT: 256,
    BUILD: 512,
    LEVEL: 1024,
    WEATHER: 2048,
    VICTORY: 4096,
  },

  MODES: {
    survive: {
      name: 'Survive',
      desc: 'Endless days. Score by days survived, quests finished and bosses slain.',
    },
    story: {
      name: 'Story: Seven Days',
      desc: 'Rekindle the Great Ember at the ruined circle before the seventh night ends.',
    },
    trials: {
      name: 'Trials',
      desc: 'Three short timed challenges. Pick one and prove yourself.',
    },
  },

  TRIALS: [
    { id: 'gather', name: 'Timber Before Dark', goal: 'Gather 20 wood before nightfall' },
    { id: 'storm', name: 'Storm Night', goal: 'Survive one storm night with no fire' },
    { id: 'pack', name: 'Pack Hunt', goal: 'Defeat a wolf pack with only a spear' },
  ],

  STORAGE: {
    best: 'emberwild.best.v1',
    settings: 'emberwild.settings.v1',
  },

  PALETTE: {
    daySky: '#8ec9e8',
    duskSky: '#e8a06a',
    nightSky: '#0d1b33',
    groundGreen: '#3d7a3a',
    groundMeadow: '#7fae4e',
    groundRock: '#8a8a7a',
    groundSnow: '#bcd8e8',
    groundRuin: '#6b5a7a',
    water: '#3f7fb8',
    fire: '#ff9a2e',
    ember: '#ff5a1f',
    player: '#e8b04b',
    wolf: '#5a5a66',
    boar: '#7a5a3a',
    wisp: '#9fd8ff',
    boss: '#8a1f2e',
    rabbit: '#cbb59a',
    deer: '#8a6a4a',
    hudBg: 'rgba(10, 18, 30, 0.72)',
    hudText: '#f2ead8',
    danger: '#e84a3a',
    ok: '#7ed07a',
  },

  // Gathering: hits of work needed per unit, and yield per node kind.
  GATHER: {
    tree: { work: 3, yield: 'wood', tool: 'axe', toolMult: 2.2, handMult: 1 },
    rock: { work: 3, yield: 'stone', tool: 'pickaxe', toolMult: 2.2, handMult: 1 },
    ore: { work: 4, yield: 'ore', tool: 'pickaxe', toolMult: 2.0, handMult: 0.5 },
    bush: { work: 1, yield: 'berry', tool: null, toolMult: 1, handMult: 1 },
    herb: { work: 1, yield: 'herb', tool: null, toolMult: 1, handMult: 1 },
    icebush: { work: 1, yield: 'iceberry', tool: null, toolMult: 1, handMult: 1 },
    pond: { work: 2, yield: 'rawfish', tool: 'rod', toolMult: 2.0, handMult: 0.5 },
    relic: { work: 1, yield: 'relic', tool: null, toolMult: 1, handMult: 1 },
  },

  // Node counts for a fresh world and their amounts.
  NODES: {
    tree: { count: 90, amt: 3 },
    rock: { count: 30, amt: 3 },
    bush: { count: 25, amt: 2 },
    herb: { count: 12, amt: 1 },
    ore: { count: 10, amt: 4 },
    icebush: { count: 8, amt: 2 },
    pond: { count: 3, amt: 99 },
    relic: { count: 3, amt: 1 },
  },

  // Regrow time for a depleted node, in seconds (one day = DAY_LEN).
  REGROW_TIME: 150,

  // Spawning caps and pack sizes.
  SPAWN: {
    rabbitCap: 8,
    deerCap: 4,
    wolfPackBase: 2,
    wolfPackPerNight: 1,
    wolfPackMax: 6,
    boarCap: 3,
    wispCap: 4,
    animalSpawnInterval: 6,
    wolfSpawnInterval: 25,
    spawnDistMin: 380,
    spawnDistMax: 620,
  },

  // Structures.
  STRUCT: {
    campfire: { radius: 140, light: 190, hp: 60 },
    wall: { radius: 26, hp: 80 },
    spikes: { radius: 26, hp: 40, dmg: 6, tick: 0.5 },
    chest: { radius: 24, hp: 50 },
    farm: { radius: 26, hp: 40, growTime: 300 },
    bedroll: { radius: 24, hp: 30 },
    shelter: { radius: 60, hp: 100 },
  },

  // Combat tuning.
  COMBAT: {
    handsDmg: 6,
    axeDmg: 11,
    spearDmg: 15,
    bowDmg: 18,
    arrowRange: 420,
    invulnTime: 0.8,
    knockback: 90,
    xpPerKillWolf: 25,
    xpPerKillBoar: 30,
    xpPerKillWisp: 20,
    xpPerKillBoss: 120,
    xpPerGather: 2,
    xpPerCraft: 8,
    xpPerQuest: 40,
  },

  // Level curve.
  LEVEL: {
    xpNextBase: 60,
    xpNextMult: 1.35,
    choices: 3,
  },

  // Inventory.
  INV_CAP_BASE: 30,
  INV_CAP_PER_PACK: 10,

  // Weather: weights for picking the next weather, and hold time.
  WEATHER_HOLD: 45,
  WEATHER_WEIGHTS: { clear: 50, rain: 20, fog: 15, storm: 10, cold: 5 },

  // Boss nights (night of day N, i.e. when the clock crosses dusk on day N).
  BOSS_NIGHTS: [3, 6],
  STORY_FINAL_NIGHT: 7,

  // Story: rekindling the Great Ember.
  EMBER_CHARCOAL_COST: 5,
  RUIN_RADIUS: 130,

  SEED_DEFAULT: 1,
};
