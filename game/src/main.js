// Emberwild — main.js (Builder B, frontend)
// Boot and the one game loop. Written fresh for emberwild-survival.
// No exports. Reads the seed & shot parameters from the URL, creates the
// world / input / audio, runs the fixed 1/60 s step loop, switches
// screens, announces changes for screen readers, saves best results to
// localStorage, and — when a `shot` parameter is present — stages that
// scene, paints it twice, and sets window.__shotReady.
// No network requests anywhere. Exposes window.__world for testing.

import { CONFIG } from './config.js';
import { RECIPES } from './content.js';
import { createRng } from './random.js';
import { createWorld, stepWorld } from './world.js';
import { createInput, pollInput } from './input.js';
import { createAudio, playCue, setMuted, updateMusic } from './audio.js';
import { draw, titleHit, craftRowAt, levelChoiceAt } from './render.js';
import { stageShot } from './shots.js';

const STEP = (CONFIG && CONFIG.STEP) || 1 / 60;
const EV = (CONFIG && CONFIG.EV) || {};
const BEST_KEY = (CONFIG && CONFIG.STORAGE && CONFIG.STORAGE.best) || 'emberwild.best.v1';
const MUTE_KEY = 'emberwild.muted.v1';

const params = new URLSearchParams(window.location.search);
const seedRaw = Number.parseInt(params.get('seed') || '', 10);
const seed = Number.isFinite(seedRaw) ? seedRaw : ((CONFIG && CONFIG.SEED_DEFAULT) || 1);
const shot = params.get('shot') || null;

const canvas = document.getElementById('game');
canvas.width = (CONFIG && CONFIG.W) || 1280;
canvas.height = (CONFIG && CONFIG.H) || 720;
const srStatus = document.getElementById('sr-status');

const rng = createRng(seed);
const world = createWorld(rng, 'survive', seed);
world.best = loadBest();
const input = createInput(canvas);
const audio = createAudio();
try {
  audio.muted = localStorage.getItem(MUTE_KEY) === '1';
} catch (e) { /* ignore */ }

window.__world = world;

function loadBest() {
  try {
    const raw = localStorage.getItem(BEST_KEY);
    if (!raw) return { survive: 0, story: 0, trials: 0 };
    const b = JSON.parse(raw);
    return {
      survive: b.survive || 0,
      story: b.story || 0,
      trials: b.trials || 0,
    };
  } catch (e) {
    return { survive: 0, story: 0, trials: 0 };
  }
}

function saveBest() {
  try {
    localStorage.setItem(BEST_KEY, JSON.stringify(world.best || {}));
  } catch (e) { /* storage may be unavailable; the run still counts */ }
}

function announce(msg) {
  if (srStatus) srStatus.textContent = msg;
}

// Score for a finished run: days matter most, then quests and bosses.
function runScore() {
  const s = world.stats || {};
  return (world.day || 1) * 100 + (s.quests || 0) * 50 + (s.bosses || 0) * 200 + (s.kills || 0) * 5;
}

function recordBestIfBeaten() {
  const mode = world.mode || 'survive';
  const score = runScore();
  if (!world.best) world.best = { survive: 0, story: 0, trials: 0 };
  if (score > (world.best[mode] || 0)) {
    world.best[mode] = score;
    saveBest();
    return true;
  }
  return false;
}

function cueForEvents(events) {
  if (!events) return;
  if (events & (EV.HIT || 0)) playCue(audio, 'hurt');
  if (events & (EV.GATHER || 0)) playCue(audio, 'pick');
  if (events & (EV.CRAFT || 0)) playCue(audio, 'craft');
  if (events & (EV.BUILD || 0)) playCue(audio, 'build');
  if (events & (EV.EAT || 0)) playCue(audio, 'eat');
  if (events & (EV.NIGHT || 0)) playCue(audio, 'howl');
  if (events & (EV.BOSS || 0)) playCue(audio, 'boss');
  if (events & (EV.QUEST || 0)) playCue(audio, 'quest');
  if (events & (EV.LEVEL || 0)) playCue(audio, 'levelup');
  if (events & (EV.DAY || 0)) playCue(audio, 'quest');
  if (events & (EV.WEATHER || 0)) playCue(audio, world.weather === 'storm' ? 'thunder' : 'rain');
  if (events & (EV.VICTORY || 0)) playCue(audio, 'victory');
  if (events & (EV.OVER || 0)) playCue(audio, 'defeat');
}

// Camera in world coordinates (same framing the renderer uses).
function cameraFor() {
  const p = world.player || { x: 1200, y: 800 };
  const ww = (CONFIG && CONFIG.WORLD_W) || 2400;
  const wh = (CONFIG && CONFIG.WORLD_H) || 1600;
  return {
    x: Math.max(0, Math.min(ww - 1280, p.x - 640)),
    y: Math.max(0, Math.min(wh - 720, p.y - 360)),
  };
}

let lastScreen = world.screen || 'title';
let lastDay = world.day || 1;
let lastQuest = (world.quests && world.quests.idx) || 0;
let announcedOver = false;

function announceChanges() {
  const scr = world.screen || 'play';
  if (scr !== lastScreen) {
    if (scr === 'title') announce('Emberwild title screen. Choose Survive, Story, or Trials.');
    else if (scr === 'play') announce('Playing Emberwild. Day ' + (world.day || 1) + '.');
    else if (scr === 'paused') announce('Game paused.');
    else if (scr === 'levelup') announce('Level up! Choose one of three blessings.');
    else if (scr === 'victory') announce('Victory! You rekindled the Great Ember.');
    else if (scr === 'over') announce('Game over. ' + (world.overReason || ''));
    else if (scr === 'help') announce('Help screen. Controls listed.');
    lastScreen = scr;
  }
  if ((world.day || 1) !== lastDay) {
    lastDay = world.day || 1;
    announce('Day ' + lastDay + ' dawns over Emberwild.');
  }
  const qi = (world.quests && world.quests.idx) || 0;
  if (qi !== lastQuest) {
    lastQuest = qi;
    announce('Quest complete! ' + ((world.stats && world.stats.quests) || 0) + ' quests done.');
  }
}

// Translate a canvas click into a menu action for the current screen.
// Returns an action string or null.
function clickAction(inp) {
  if (!inp.click) return null;
  const sx = inp.mouseX;
  const sy = inp.mouseY;
  const scr = world.screen || 'play';
  if (scr === 'title') {
    return titleHit(sx, sy);
  }
  if (scr === 'levelup') {
    const choice = levelChoiceAt(sx, sy);
    if (choice >= 0) {
      inp.choice = choice;
      return 'confirm';
    }
    return null;
  }
  if (world.panel === 'craft') {
    const row = craftRowAt(sx, sy);
    if (row >= 0) {
      inp.recipe = row;
      inp.craftSel = row;
      const r = (RECIPES || [])[row];
      if (r) inp.craftId = r.id; // stepWorld crafts from input.craftId
      return 'confirm';
    }
  }
  return null;
}

function frameStep() {
  const cam = cameraFor();
  input.cam = cam;
  input.player = world.player ? { x: world.player.x, y: world.player.y } : null;
  input.screen = world.screen || 'play';

  const inp = pollInput(input);

  // Keep the renderer's crafting-row highlight in sync with the input.
  if (typeof inp.craftSel === 'number') world.craftSel = inp.craftSel;

  // Mute is handled here (audio lives outside the simulation).
  if (inp.action === 'mute') {
    setMuted(audio, !audio.muted);
    announce(audio.muted ? 'Sound muted.' : 'Sound on.');
    inp.action = null;
  }

  // Mouse clicks on menus become actions before the step runs.
  const ca = clickAction(inp);
  if (ca && !inp.action) inp.action = ca;

  // Build key (B): place a crafted placeable the player owns. The
  // crafting panel makes the item; B puts it on the ground in front of Ash.
  if (inp.action === 'build') {
    const order = ['campfire', 'shelter', 'bedroll', 'wall', 'spikes', 'chest', 'farm'];
    const type = order.find((t) => (world.inv[t] || 0) > 0);
    if (type) inp.build = type;
    else {
      world.msg = 'Nothing to build — craft a campfire, wall, or bedroll first.';
      world.msgT = 2.5;
    }
    inp.action = null;
  }

  // Pause is owned by main: while paused we draw but do not simulate.
  if (inp.action === 'pause') {
    if (world.screen === 'paused') world.screen = 'play';
    else if (world.screen === 'play') world.screen = 'paused';
    inp.action = null;
  }
  if (world.screen === 'paused') {
    announceChanges();
    draw(world, world.screen, world.best);
    return;
  }

  // Title screen: let the world idle in attract mode behind the menu.
  if (world.screen === 'title') {
    world.attract = true;
    const events = stepWorld(world, STEP, inp);
    cueForEvents(events);
  } else {
    world.attract = false;
    const events = stepWorld(world, STEP, inp);
    cueForEvents(events);
  }

  // Record a new best when a run ends.
  if ((world.over || world.victory) && !announcedOver) {
    announcedOver = true;
    const beaten = recordBestIfBeaten();
    if (beaten) announce('New best score: ' + runScore() + '!');
  }
  if (!world.over && !world.victory) announcedOver = false;

  announceChanges();
  draw(world, world.screen, world.best);
}

let acc = 0;
let lastT = 0;
let musicTick = 0;

function loop(t) {
  window.requestAnimationFrame(loop);
  if (!lastT) lastT = t;
  let dt = (t - lastT) / 1000;
  lastT = t;
  if (dt > 0.25) dt = 0.25;
  acc += dt;
  let n = 0;
  while (acc >= STEP && n < 5) {
    frameStep();
    acc -= STEP;
    n++;
  }
  if (acc >= STEP) acc = 0; // drop backlog rather than spiral
  if (++musicTick % 30 === 0) updateMusic(audio, world);
}

// Shot mode: stage the scene, paint it twice, signal readiness.
// No loop, no audio — the frame must be exactly what staging produced.
if (shot) {
  try {
    const staged = stageShot(shot, world);
    world.screen = staged.screen;
    world.best = staged.best || world.best;
    window.__world = world;
    draw(world, staged.screen, world.best);
    draw(world, staged.screen, world.best);
  } catch (e) {
    // Never leave the harness hanging: draw whatever world we have and
    // still signal readiness, so the failure is visible, not a timeout.
    try { draw(world, world.screen || 'title', world.best); } catch (e2) { /* ignore */ }
    if (typeof console !== 'undefined' && console.error) console.error('shot staging failed:', e);
  }
  window.__shotReady = true;
} else {
  announce('Emberwild title screen. Choose Survive, Story, or Trials.');
  draw(world, world.screen, world.best);
  window.requestAnimationFrame(loop);
}
