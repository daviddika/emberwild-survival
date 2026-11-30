// Emberwild — render.js (Builder B, frontend)
// Drawing only: terrain, lighting, creatures, structures, particles,
// floating text, HUD, and every screen. Written fresh for
// emberwild-survival. No simulation here; rendering never feeds back
// into the world.
// Exports per the module contract:
//   SCREENS, draw(world, screen, best), drawMinimap(world, ctx, x, y, size)
// Extra helpers for main.js hit-testing (same layout constants as draw):
//   TITLE_BUTTONS, craftRowAt(x, y), levelChoiceAt(x, y)

import { CONFIG } from './config.js';
import { biomeAt as worldBiomeAt } from './world.js';
import { ITEMS, RECIPES, RELICS, QUESTS, BIOMES, WEATHER, TIPS, LORE } from './content.js';

export const SCREENS = ['title', 'play', 'paused', 'over', 'victory', 'levelup', 'help'];

const W = 1280;
const H = 720;
const WW = (CONFIG && CONFIG.WORLD_W) || 2400;
const WH = (CONFIG && CONFIG.WORLD_H) || 1600;
const PAL = (CONFIG && CONFIG.PALETTE) || {};

// Title mode cards (shared with main.js hit-testing).
export const TITLE_BUTTONS = [
  { x: 140, y: 360, w: 300, h: 150, action: 'mode-survive', label: 'Survive' },
  { x: 490, y: 360, w: 300, h: 150, action: 'mode-story', label: 'Story: Seven Days' },
  { x: 840, y: 360, w: 300, h: 150, action: 'mode-trials', label: 'Trials' },
];
// Crafting panel geometry (shared with craftRowAt).
const CRAFT = { x: 330, y: 80, w: 620, h: 560, head: 46, row: 34 };
// Level-up choice cards (shared with levelChoiceAt).
const LEVEL_CARDS = [
  { x: 140, y: 270, w: 300, h: 190 },
  { x: 490, y: 270, w: 300, h: 190 },
  { x: 840, y: 270, w: 300, h: 190 },
];
// Local display names for level-up upgrades (ids come from crafting.js).
const UPGRADE_META = {
  vitality: { name: 'Vitality', desc: '+20 max HP' },
  swift: { name: 'Swift Boots', desc: '+12% move speed' },
  strong: { name: 'Strong Arms', desc: '+25% damage' },
  gatherer: { name: 'Gatherer', desc: '+50% gather speed' },
  pack: { name: 'Big Pack', desc: '+10 inventory slots' },
  longday: { name: 'Long Days', desc: 'Day length +20%' },
  hearty: { name: 'Hearty', desc: 'Hunger drains 20% slower' },
  warmblood: { name: 'Warm Blood', desc: 'Warmth drains 20% slower' },
};

let canvas = null;
let ctx = null;
let lightCanvas = null;
let lightCtx = null;

function getCtx() {
  if (!ctx) {
    canvas = document.getElementById('game');
    if (!canvas) return null;
    ctx = canvas.getContext('2d');
    lightCanvas = document.createElement('canvas');
    lightCanvas.width = W;
    lightCanvas.height = H;
    lightCtx = lightCanvas.getContext('2d');
  }
  return ctx;
}

// Deterministic 2D hash in [0,1) — visual variation only, never Math.random.
function hash2(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + (seed || 1) * 974634211) | 0;
  h = (h ^ (h >> 13)) | 0;
  h = Math.imul(h, 1274126177);
  h = (h ^ (h >> 16)) >>> 0;
  return h / 4294967296;
}

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

function itemMeta(id) {
  const it = ITEMS && ITEMS[id];
  if (it) return it;
  return { name: id, desc: '', kind: 'misc', color: '#c9b18a', shape: 'dot' };
}

function biomeColor(id) {
  const b = (BIOMES || []).find((x) => x.id === id);
  return b ? b.color : '#3a7a3e';
}

// Biome at a world point. Uses the core module's own lookup (same blobs
// the simulation uses); falls back to a seeded approximation only if
// that lookup is unavailable. Render-only: never affects simulation.
function biomeAt(world, x, y) {
  if (world) {
    try {
      const b = worldBiomeAt(world, x, y);
      if (typeof b === 'string' && b) return b;
    } catch (e) { /* fall through to the approximation */ }
  }
  const cx = WW / 2;
  const cy = WH / 2;
  const dC = Math.hypot(x - cx, y - cy);
  if (dC < 200) return 'ruins';
  if (y < 320) return 'frostmere';
  const gx = Math.floor(x / 300);
  const gy = Math.floor(y / 300);
  const v = hash2(gx, gy, world ? world.seed || 1 : 1);
  if (v < 0.38) return 'greenwood';
  if (v < 0.68) return 'sunplain';
  return 'cragrock';
}

function camFor(world) {
  const p = (world && world.player) || { x: WW / 2, y: WH / 2 };
  return {
    x: clamp(p.x - W / 2, 0, Math.max(0, WW - W)),
    y: clamp(p.y - H / 2, 0, Math.max(0, WH - H)),
  };
}

function rr(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function text(c, s, x, y, size, color, align, weight) {
  c.fillStyle = color || '#fff';
  c.font = (weight || '') + ' ' + size + 'px system-ui, sans-serif';
  c.textAlign = align || 'left';
  c.textBaseline = 'alphabetic';
  c.fillText(s, x, y);
}

function bar(c, x, y, w, h, frac, fill, bg, label) {
  c.fillStyle = bg || 'rgba(0,0,0,0.55)';
  rr(c, x, y, w, h, 4);
  c.fill();
  const f = clamp(frac || 0, 0, 1);
  if (f > 0) {
    c.fillStyle = fill;
    rr(c, x + 1, y + 1, Math.max(4, (w - 2) * f), h - 2, 3);
    c.fill();
  }
  c.strokeStyle = 'rgba(255,255,255,0.35)';
  c.lineWidth = 1;
  rr(c, x, y, w, h, 4);
  c.stroke();
  if (label) text(c, label, x + 6, y + h - 3, 10, '#fff', 'left', 'bold');
}

function isNight(world) {
  return (world.clock || 0) >= 0.6;
}

function nightFactor(world) {
  const cl = world.clock || 0;
  if (cl < 0.55) return 0;
  if (cl < 0.65) return 0.35 * ((cl - 0.55) / 0.1);
  return 0.72;
}

// ---------------------------------------------------------------- world ---

function drawTerrain(c, world, cam) {
  const tile = 120;
  const x0 = Math.max(0, Math.floor(cam.x / tile));
  const y0 = Math.max(0, Math.floor(cam.y / tile));
  const x1 = Math.min(Math.ceil(WW / tile), Math.ceil((cam.x + W) / tile));
  const y1 = Math.min(Math.ceil(WH / tile), Math.ceil((cam.y + H) / tile));
  for (let gy = y0; gy < y1; gy++) {
    for (let gx = x0; gx < x1; gx++) {
      const wx = gx * tile;
      const wy = gy * tile;
      const b = biomeAt(world, wx + tile / 2, wy + tile / 2);
      const v = hash2(gx, gy, world.seed || 1);
      c.fillStyle = shade(biomeColor(b), (v - 0.5) * 0.16);
      c.fillRect(wx - cam.x, wy - cam.y, tile + 1, tile + 1);
      // Deterministic ground detail: tufts, pebbles, flowers.
      const n = 3 + Math.floor(v * 4);
      for (let i = 0; i < n; i++) {
        const px = wx + hash2(gx * 7 + i, gy * 3 + 1, 5) * tile;
        const py = wy + hash2(gx * 3 + 2, gy * 7 + i, 9) * tile;
        const sx = px - cam.x;
        const sy = py - cam.y;
        if (b === 'greenwood') {
          c.strokeStyle = 'rgba(20,60,25,0.7)';
          c.lineWidth = 2;
          c.beginPath();
          c.moveTo(sx, sy);
          c.lineTo(sx - 3, sy - 7);
          c.moveTo(sx, sy);
          c.lineTo(sx + 3, sy - 8);
          c.stroke();
        } else if (b === 'sunplain') {
          c.fillStyle = hash2(gx + i, gy, 3) > 0.6 ? '#e8d44d' : '#dfe8c9';
          c.beginPath();
          c.arc(sx, sy, 2.5, 0, Math.PI * 2);
          c.fill();
        } else if (b === 'cragrock') {
          c.fillStyle = 'rgba(60,60,55,0.55)';
          c.beginPath();
          c.arc(sx, sy, 3, 0, Math.PI * 2);
          c.fill();
        } else if (b === 'frostmere') {
          c.fillStyle = 'rgba(255,255,255,0.65)';
          c.beginPath();
          c.arc(sx, sy, 2.5, 0, Math.PI * 2);
          c.fill();
        } else {
          c.fillStyle = 'rgba(120,100,140,0.6)';
          c.fillRect(sx, sy, 3, 3);
        }
      }
    }
  }
  // Island edge: darker sand rim where the island meets the sea.
  c.strokeStyle = 'rgba(214,186,120,0.9)';
  c.lineWidth = 10;
  c.strokeRect(5 - cam.x, 5 - cam.y, WW - 10, WH - 10);
  // Ruined circle at the island heart.
  const cx = WW / 2 - cam.x;
  const cy = WH / 2 - cam.y;
  c.strokeStyle = '#8f8578';
  c.lineWidth = 8;
  c.beginPath();
  c.arc(cx, cy, 150, 0, Math.PI * 2);
  c.stroke();
  c.fillStyle = 'rgba(90,80,110,0.5)';
  c.beginPath();
  c.arc(cx, cy, 138, 0, Math.PI * 2);
  c.fill();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const px = cx + Math.cos(a) * 150;
    const py = cy + Math.sin(a) * 150;
    c.fillStyle = '#a89e8d';
    c.fillRect(px - 8, py - 14, 16, 28);
  }
  // River: a winding band from the pond toward the south shore, when the
  // world module exposes it; otherwise a fixed seeded meander.
  const river = (world && world.river) || null;
  c.strokeStyle = '#3f7fb8';
  c.lineWidth = 26;
  c.lineCap = 'round';
  c.beginPath();
  if (river && river.length > 1) {
    river.forEach((p, i) => {
      if (i === 0) c.moveTo(p.x - cam.x, p.y - cam.y);
      else c.lineTo(p.x - cam.x, p.y - cam.y);
    });
  } else {
    // River: a winding north-south band around x = 0.55 * W, matching
    // the core module's river (riverXAt: 0.55W + sin(y*0.002 + phase)*90).
    const phase = hash2(0, 21, world.seed || 1) * 6;
    for (let i = 0; i <= 10; i++) {
      const py = 300 + (i / 10) * (WH - 500);
      const px = WW * 0.55 + Math.sin(py * 0.002 + phase) * 90;
      if (i === 0) c.moveTo(px - cam.x, py - cam.y);
      else c.lineTo(px - cam.x, py - cam.y);
    }
  }
  c.stroke();
}

function shade(hex, amt) {
  // Lighten (amt>0) or darken (amt<0) a #rrggbb colour.
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  const f = 1 + amt;
  r = clamp(Math.round(r * f), 0, 255);
  g = clamp(Math.round(g * f), 0, 255);
  b = clamp(Math.round(b * f), 0, 255);
  return 'rgb(' + r + ',' + g + ',' + b + ')';
}

function drawNode(c, world, cam, n) {
  const x = n.x - cam.x;
  const y = n.y - cam.y;
  if (x < -80 || x > W + 80 || y < -80 || y > H + 80) return;
  const frac = n.max ? n.amt / n.max : 1;
  const s = 0.6 + 0.4 * frac;
  c.fillStyle = 'rgba(0,0,0,0.25)';
  c.beginPath();
  c.ellipse(x, y + 14, 16 * s, 6 * s, 0, 0, Math.PI * 2);
  c.fill();
  if (n.kind === 'tree') {
    c.fillStyle = '#6b4423';
    c.fillRect(x - 5 * s, y - 6, 10 * s, 22);
    c.fillStyle = '#2e6b34';
    c.beginPath();
    c.arc(x, y - 14 * s, 22 * s, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#3d8a44';
    c.beginPath();
    c.arc(x - 8 * s, y - 22 * s, 13 * s, 0, Math.PI * 2);
    c.arc(x + 9 * s, y - 20 * s, 12 * s, 0, Math.PI * 2);
    c.fill();
  } else if (n.kind === 'rock' || n.kind === 'ore') {
    c.fillStyle = n.kind === 'ore' ? '#7a6a8a' : '#8a8a7a';
    c.beginPath();
    c.moveTo(x - 18 * s, y + 12);
    c.lineTo(x - 10 * s, y - 12 * s);
    c.lineTo(x + 8 * s, y - 16 * s);
    c.lineTo(x + 18 * s, y + 12);
    c.closePath();
    c.fill();
    if (n.kind === 'ore') {
      c.fillStyle = '#e8b64d';
      c.beginPath();
      c.arc(x - 5, y - 4, 3, 0, Math.PI * 2);
      c.arc(x + 6, y + 2, 2.5, 0, Math.PI * 2);
      c.fill();
    }
  } else if (n.kind === 'bush' || n.kind === 'icebush') {
    c.fillStyle = n.kind === 'icebush' ? '#9fc8d8' : '#3d7a2e';
    c.beginPath();
    c.arc(x - 10 * s, y, 11 * s, 0, Math.PI * 2);
    c.arc(x + 10 * s, y, 11 * s, 0, Math.PI * 2);
    c.arc(x, y - 8 * s, 12 * s, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = n.kind === 'icebush' ? '#e8f4ff' : '#d84d5a';
    for (let i = 0; i < Math.max(1, Math.round(n.amt)); i++) {
      const bx = x - 12 + i * 9;
      c.beginPath();
      c.arc(bx, y - 4 - (i % 2) * 5, 3.5, 0, Math.PI * 2);
      c.fill();
    }
  } else if (n.kind === 'herb') {
    c.strokeStyle = '#4d8a3a';
    c.lineWidth = 3;
    for (let i = -1; i <= 1; i++) {
      c.beginPath();
      c.moveTo(x + i * 6, y + 8);
      c.lineTo(x + i * 8, y - 10);
      c.stroke();
    }
    c.fillStyle = '#e8e8a0';
    c.beginPath();
    c.arc(x, y - 10, 3, 0, Math.PI * 2);
    c.fill();
  } else if (n.kind === 'pond') {
    c.fillStyle = '#4d8fc9';
    c.beginPath();
    c.ellipse(x, y, 70, 46, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.35)';
    c.beginPath();
    c.ellipse(x - 14, y - 10, 30, 10, -0.3, 0, Math.PI * 2);
    c.fill();
  }
}

function drawStructure(c, world, cam, s) {
  const x = s.x - cam.x;
  const y = s.y - cam.y;
  if (x < -90 || x > W + 90 || y < -90 || y > H + 90) return;
  c.fillStyle = 'rgba(0,0,0,0.25)';
  c.beginPath();
  c.ellipse(x, y + 16, 22, 8, 0, 0, Math.PI * 2);
  c.fill();
  if (s.type === 'campfire') {
    c.fillStyle = '#8a8a7a';
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      c.beginPath();
      c.arc(x + Math.cos(a) * 16, y + Math.sin(a) * 8 + 6, 5, 0, Math.PI * 2);
      c.fill();
    }
    c.strokeStyle = '#6b4423';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(x - 12, y + 10);
    c.lineTo(x + 12, y + 2);
    c.moveTo(x + 12, y + 10);
    c.lineTo(x - 12, y + 2);
    c.stroke();
    if (s.lit) {
      const t = world.t || 0;
      const fl = 1 + Math.sin(t * 9 + s.x) * 0.15 + Math.sin(t * 23) * 0.1;
      c.fillStyle = '#e8722a';
      c.beginPath();
      c.moveTo(x, y - 26 * fl);
      c.quadraticCurveTo(x + 12, y - 6, x, y + 8);
      c.quadraticCurveTo(x - 12, y - 6, x, y - 26 * fl);
      c.fill();
      c.fillStyle = '#f7c948';
      c.beginPath();
      c.moveTo(x, y - 16 * fl);
      c.quadraticCurveTo(x + 7, y - 2, x, y + 6);
      c.quadraticCurveTo(x - 7, y - 2, x, y - 16 * fl);
      c.fill();
    }
  } else if (s.type === 'wall') {
    c.fillStyle = '#8a5a2b';
    c.fillRect(x - 22, y - 26, 44, 34);
    c.strokeStyle = '#5d3a17';
    c.lineWidth = 2;
    for (let i = -1; i <= 1; i++) {
      c.beginPath();
      c.moveTo(x + i * 14, y - 26);
      c.lineTo(x + i * 14, y + 8);
      c.stroke();
    }
  } else if (s.type === 'spikes') {
    c.fillStyle = '#c9b18a';
    for (let i = -1; i <= 1; i++) {
      c.beginPath();
      c.moveTo(x + i * 14 - 7, y + 10);
      c.lineTo(x + i * 14, y - 16);
      c.lineTo(x + i * 14 + 7, y + 10);
      c.closePath();
      c.fill();
    }
  } else if (s.type === 'chest') {
    c.fillStyle = '#7a4d21';
    rr(c, x - 18, y - 12, 36, 22, 4);
    c.fill();
    c.fillStyle = '#e8b64d';
    c.fillRect(x - 3, y - 12, 6, 10);
  } else if (s.type === 'farm') {
    c.fillStyle = '#5d3a17';
    c.fillRect(x - 24, y - 12, 48, 26);
    const g = clamp(s.growth || 0, 0, 1);
    c.strokeStyle = '#4d8a3a';
    c.lineWidth = 3;
    for (let i = -1; i <= 1; i++) {
      const hgt = 4 + 12 * g;
      c.beginPath();
      c.moveTo(x + i * 14, y + 10);
      c.lineTo(x + i * 14, y + 10 - hgt);
      c.stroke();
    }
    if (g >= 1) {
      c.fillStyle = '#d84d5a';
      c.beginPath();
      c.arc(x, y - 4, 4, 0, Math.PI * 2);
      c.fill();
    }
  } else if (s.type === 'bedroll') {
    c.fillStyle = '#7a4d8a';
    rr(c, x - 20, y - 6, 40, 14, 7);
    c.fill();
    c.fillStyle = '#e8e0f0';
    c.fillRect(x - 20, y - 6, 12, 14);
  } else if (s.type === 'shelter') {
    c.fillStyle = '#a8845a';
    c.beginPath();
    c.moveTo(x - 28, y + 12);
    c.lineTo(x, y - 26);
    c.lineTo(x + 28, y + 12);
    c.closePath();
    c.fill();
    c.fillStyle = '#3a2a18';
    c.beginPath();
    c.moveTo(x - 8, y + 12);
    c.lineTo(x, y - 6);
    c.lineTo(x + 8, y + 12);
    c.closePath();
    c.fill();
  }
}

function drawCreature(c, cam, e, t) {
  const x = e.x - cam.x;
  const y = e.y - cam.y;
  if (x < -100 || x > W + 100 || y < -100 || y > H + 100) return;
  const idNum = typeof e.id === 'number' ? e.id
    : String(e.id || '').split('').reduce((a, ch) => a + ch.charCodeAt(0), 0);
  const bob = Math.sin(t * 6 + idNum) * 1.5;
  c.fillStyle = 'rgba(0,0,0,0.28)';
  c.beginPath();
  c.ellipse(x, y + 14, 15, 5, 0, 0, Math.PI * 2);
  c.fill();
  // Telegraph: red ring + warning mark while winding up.
  if (e.telegraph || e.state === 'telegraph') {
    c.strokeStyle = 'rgba(255,60,40,0.9)';
    c.lineWidth = 3;
    c.beginPath();
    c.arc(x, y, 26 + Math.sin(t * 12) * 4, 0, Math.PI * 2);
    c.stroke();
    text(c, '!', x, y - 30, 22, '#ff5040', 'center', 'bold');
  }
  const kind = e.kind;
  if (kind === 'rabbit') {
    c.fillStyle = '#b8b0a4';
    c.beginPath();
    c.ellipse(x, y + bob, 12, 9, 0, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.ellipse(x - 8, y - 10 + bob, 3, 8, -0.3, 0, Math.PI * 2);
    c.ellipse(x - 3, y - 10 + bob, 3, 8, 0.2, 0, Math.PI * 2);
    c.fill();
  } else if (kind === 'deer') {
    c.fillStyle = '#8a6a42';
    c.beginPath();
    c.ellipse(x, y + bob, 16, 10, 0, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.arc(x + 13, y - 10 + bob, 7, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#5d3a17';
    c.lineWidth = 2.5;
    c.beginPath();
    c.moveTo(x + 12, y - 16 + bob);
    c.lineTo(x + 8, y - 26 + bob);
    c.moveTo(x + 14, y - 16 + bob);
    c.lineTo(x + 18, y - 26 + bob);
    c.stroke();
  } else if (kind === 'wolf' || kind === 'gloomfang') {
    const big = kind === 'gloomfang' ? 1.7 : 1;
    c.fillStyle = kind === 'gloomfang' ? '#2a2a33' : '#5a5a66';
    c.beginPath();
    c.ellipse(x, y + bob, 18 * big, 11 * big, 0, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.moveTo(x + 14 * big, y - 6 + bob);
    c.lineTo(x + 26 * big, y - 10 + bob);
    c.lineTo(x + 24 * big, y + 2 + bob);
    c.closePath();
    c.fill();
    c.beginPath();
    c.arc(x + 14 * big, y - 10 + bob, 8 * big, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.moveTo(x + 10 * big, y - 16 + bob);
    c.lineTo(x + 8 * big, y - 24 * big + bob);
    c.lineTo(x + 14 * big, y - 17 + bob);
    c.closePath();
    c.fill();
    c.fillStyle = '#ff3b30';
    c.beginPath();
    c.arc(x + 16 * big, y - 11 + bob, 2.2, 0, Math.PI * 2);
    c.fill();
    if (kind === 'gloomfang') {
      c.fillStyle = '#e8b64d';
      c.beginPath();
      c.moveTo(x + 6, y - 20 + bob);
      c.lineTo(x + 14, y - 30 + bob);
      c.lineTo(x + 22, y - 20 + bob);
      c.closePath();
      c.fill();
    }
  } else if (kind === 'boar') {
    c.fillStyle = '#6b4a2e';
    c.beginPath();
    c.ellipse(x, y + bob, 17, 11, 0, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.arc(x + 14, y - 6 + bob, 8, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#f0e8d8';
    c.beginPath();
    c.moveTo(x + 18, y - 2 + bob);
    c.lineTo(x + 24, y - 8 + bob);
    c.lineTo(x + 22, y + 1 + bob);
    c.closePath();
    c.fill();
  } else if (kind === 'wisp') {
    const glow = 0.6 + Math.sin(t * 5 + idNum) * 0.25;
    c.fillStyle = 'rgba(140,120,255,' + glow + ')';
    c.beginPath();
    c.arc(x, y - 6 + bob * 2, 11, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = 'rgba(220,210,255,0.9)';
    c.beginPath();
    c.arc(x, y - 6 + bob * 2, 5, 0, Math.PI * 2);
    c.fill();
  } else if (kind === 'emberfiend') {
    c.fillStyle = '#3a1414';
    c.beginPath();
    c.ellipse(x, y + bob, 26, 18, 0, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.arc(x + 20, y - 12 + bob, 12, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ff6a2a';
    c.beginPath();
    c.arc(x + 22, y - 13 + bob, 3.5, 0, Math.PI * 2);
    c.arc(x + 14, y - 13 + bob, 3.5, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#ff8a3a';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(x - 6, y - 26 + bob);
    c.lineTo(x - 2, y - 38 + bob);
    c.moveTo(x + 6, y - 26 + bob);
    c.lineTo(x + 10, y - 38 + bob);
    c.stroke();
  }
  // Enemy health bar (not for passive animals).
  if (e.maxHp && e.hp < e.maxHp && (kind === 'wolf' || kind === 'boar' || kind === 'wisp' || kind === 'gloomfang' || kind === 'emberfiend')) {
    bar(c, x - 18, y - 34, 36, 5, e.hp / e.maxHp, '#e84d3a');
  }
}

function drawPlayer(c, world, cam) {
  const p = world.player;
  if (!p || p.dead) return;
  // Brief blink while invulnerable after a hit.
  if (p.invuln > 0 && Math.floor((world.t || 0) * 12) % 2 === 0) return;
  const x = p.x - cam.x;
  const y = p.y - cam.y;
  const t = world.t || 0;
  const bob = p.moving ? Math.sin(t * 12) * 2 : Math.sin(t * 2) * 0.8;
  c.fillStyle = 'rgba(0,0,0,0.3)';
  c.beginPath();
  c.ellipse(x, y + 16, 15, 5, 0, 0, Math.PI * 2);
  c.fill();
  // Cloak body.
  c.fillStyle = '#7a4d21';
  c.beginPath();
  c.moveTo(x - 11, y + 14);
  c.quadraticCurveTo(x - 13, y - 4, x, y - 8 + bob);
  c.quadraticCurveTo(x + 13, y - 4, x + 11, y + 14);
  c.closePath();
  c.fill();
  // Hooded head.
  c.fillStyle = '#8a5a2b';
  c.beginPath();
  c.arc(x, y - 12 + bob, 9, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#f7c948';
  c.beginPath();
  c.arc(x + (p.facing || 1) * 3, y - 12 + bob, 3.5, 0, Math.PI * 2);
  c.fill();
  // Ember glow on the chest.
  c.fillStyle = '#ff8a2a';
  c.beginPath();
  c.arc(x, y + 2 + bob, 3.5 + Math.sin(t * 6) * 0.8, 0, Math.PI * 2);
  c.fill();
  // Tool in hand.
  const hx = x + (p.facing || 1) * 12;
  const hy = y + 2 + bob;
  c.strokeStyle = '#6b4423';
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(hx, hy + 6);
  c.lineTo(hx + (p.facing || 1) * 4, hy - 8);
  c.stroke();
  const tool = p.tool || 'hands';
  if (tool === 'axe' || tool === 'pick') {
    c.fillStyle = tool === 'axe' ? '#c9c9c9' : '#9a9a9a';
    c.beginPath();
    c.arc(hx + (p.facing || 1) * 5, hy - 10, 5, 0, Math.PI * 2);
    c.fill();
  } else if (tool === 'bow' || tool === 'spear') {
    c.strokeStyle = '#8a5a2b';
    c.lineWidth = 2.5;
    c.beginPath();
    c.arc(hx + (p.facing || 1) * 6, hy - 4, 9, -1.2, 1.2);
    c.stroke();
  }
  // Swing arc while attacking.
  if (p.swingT > 0) {
    c.strokeStyle = 'rgba(255,240,180,0.9)';
    c.lineWidth = 4;
    c.beginPath();
    c.arc(x, y, 30, -0.9 * (p.facing || 1), 0.9 * (p.facing || 1));
    c.stroke();
  }
}

function drawWorldLayer(c, world, cam) {
  drawTerrain(c, world, cam);
  const t = world.t || 0;
  for (const n of world.nodes || []) drawNode(c, world, cam, n);
  for (const s of world.structures || []) drawStructure(c, world, cam, s);
  // Y-sorted creatures + player so nearer figures overlap correctly.
  const figs = [];
  for (const a of world.animals || []) figs.push({ y: a.y, fn: () => drawCreature(c, cam, a, t) });
  for (const e of world.enemies || []) figs.push({ y: e.y, fn: () => drawCreature(c, cam, e, t) });
  if (world.player) figs.push({ y: world.player.y, fn: () => drawPlayer(c, world, cam) });
  figs.sort((a, b) => a.y - b.y);
  for (const f of figs) f.fn();
  // Particles.
  for (const pt of world.parts || []) {
    const a = clamp(pt.life / (pt.maxLife || 1), 0, 1);
    c.globalAlpha = a;
    c.fillStyle = pt.color || '#fff';
    c.fillRect(pt.x - cam.x - (pt.size || 3) / 2, pt.y - cam.y - (pt.size || 3) / 2, pt.size || 3, pt.size || 3);
  }
  c.globalAlpha = 1;
  // Floating text.
  for (const f of world.floats || []) {
    const a = clamp(f.life / 1.2, 0, 1);
    c.globalAlpha = a;
    text(c, f.text, f.x - cam.x, f.y - cam.y, 14, f.color || '#fff', 'center', 'bold');
  }
  c.globalAlpha = 1;
}

function drawLighting(c, world, cam) {
  const nf = nightFactor(world);
  const fog = world.weather === 'fog' ? 0.12 : 0;
  const rain = world.weather === 'rain' || world.weather === 'storm' ? 0.05 : 0;
  const alpha = Math.min(0.85, nf + fog + rain);
  if (alpha <= 0.01) return;
  const lc = lightCtx;
  lc.clearRect(0, 0, W, H);
  lc.globalCompositeOperation = 'source-over';
  lc.fillStyle = 'rgba(5,10,30,' + alpha + ')';
  lc.fillRect(0, 0, W, H);
  lc.globalCompositeOperation = 'destination-out';
  const p = world.player;
  const lantern = (world.relics || []).includes('lantern');
  const punch = (wx, wy, r) => {
    const x = wx - cam.x;
    const y = wy - cam.y;
    const g = lc.createRadialGradient(x, y, 10, x, y, r);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.7, 'rgba(0,0,0,0.85)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    lc.fillStyle = g;
    lc.beginPath();
    lc.arc(x, y, r, 0, Math.PI * 2);
    lc.fill();
  };
  if (p) punch(p.x, p.y, (lantern ? 250 : 175) * (world.weather === 'fog' ? 0.7 : 1));
  for (const s of world.structures || []) {
    if (s.type === 'campfire' && s.lit) punch(s.x, s.y, world.weather === 'rain' ? 110 : 160);
  }
  for (const e of world.enemies || []) {
    if (e.kind === 'wisp') punch(e.x, e.y, 60);
  }
  lc.globalCompositeOperation = 'source-over';
  c.drawImage(lightCanvas, 0, 0);
}

// ------------------------------------------------------------------- HUD ---

function drawMinimap(world, c, x, y, size) {
  const h = size * (WH / WW);
  c.fillStyle = 'rgba(0,0,0,0.6)';
  rr(c, x - 4, y - 4, size + 8, h + 8, 6);
  c.fill();
  const sx = size / WW;
  const sy = h / WH;
  // Biome wash: sample a coarse grid.
  const gxN = 20;
  const gyN = 14;
  for (let gy = 0; gy < gyN; gy++) {
    for (let gx = 0; gx < gxN; gx++) {
      const wx = (gx + 0.5) * (WW / gxN);
      const wy = (gy + 0.5) * (WH / gyN);
      c.fillStyle = biomeColor(biomeAt(world, wx, wy));
      c.fillRect(x + gx * (size / gxN), y + gy * (h / gyN), size / gxN + 1, h / gyN + 1);
    }
  }
  c.strokeStyle = 'rgba(255,255,255,0.4)';
  c.lineWidth = 1;
  c.strokeRect(x, y, size, h);
  const dot = (wx, wy, color, r) => {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x + wx * sx, y + wy * sy, r, 0, Math.PI * 2);
    c.fill();
  };
  for (const s of world.structures || []) {
    dot(s.x, s.y, s.type === 'campfire' ? '#ff8a2a' : '#e8e0c8', s.type === 'campfire' ? 3.5 : 2.5);
  }
  for (const e of world.enemies || []) dot(e.x, e.y, '#ff3b30', 3);
  for (const a of world.animals || []) dot(a.x, a.y, '#ffe14d', 2);
  const p = world.player;
  if (p) {
    dot(p.x, p.y, '#fff', 4);
    c.strokeStyle = '#000';
    c.beginPath();
    c.arc(x + p.x * sx, y + p.y * sy, 4, 0, Math.PI * 2);
    c.stroke();
  }
  return h;
}

function drawHUD(c, world, best) {
  const p = world.player || {};
  // Vital bars, top-left.
  const bx = 16;
  let by = 14;
  bar(c, bx, by, 190, 14, (p.hp || 0) / (p.maxHp || 100), '#e84d3a', null, 'HP ' + Math.ceil(p.hp || 0) + '/' + (p.maxHp || 100));
  by += 18;
  bar(c, bx, by, 190, 12, (p.hunger || 0) / 100, '#e8a13a', null, 'Hunger');
  by += 16;
  bar(c, bx, by, 190, 12, (p.thirst || 0) / 100, '#4da3e8', null, 'Thirst');
  by += 16;
  bar(c, bx, by, 190, 12, (p.warmth || 0) / 100, '#e86a4d', null, 'Warmth');
  by += 16;
  bar(c, bx, by, 190, 12, (p.stamina || 0) / 100, '#7ac74d', null, 'Stamina');
  by += 16;
  bar(c, bx, by, 190, 6, (p.xp || 0) / (p.xpNext || 100), '#b07ae8');
  text(c, 'Lv ' + (p.level || 1), bx + 196, by + 6, 12, '#d8c8f0', 'left', 'bold');
  // Clock + day + weather, top-centre.
  const cx = W / 2;
  const cl = world.clock || 0;
  c.fillStyle = 'rgba(0,0,0,0.55)';
  rr(c, cx - 150, 10, 300, 44, 8);
  c.fill();
  // Clock dial.
  c.strokeStyle = '#fff';
  c.lineWidth = 2;
  c.beginPath();
  c.arc(cx - 118, 32, 14, 0, Math.PI * 2);
  c.stroke();
  const ang = -Math.PI / 2 + cl * Math.PI * 2;
  const sun = isNight(world);
  c.fillStyle = sun ? '#e8e8f0' : '#f7c948';
  c.beginPath();
  c.arc(cx - 118 + Math.cos(ang) * 9, 32 + Math.sin(ang) * 9, 5, 0, Math.PI * 2);
  c.fill();
  text(c, 'Day ' + (world.day || 1), cx - 96, 28, 16, '#fff', 'left', 'bold');
  const wmeta = (WEATHER || []).find((w) => w.id === world.weather);
  text(c, (wmeta ? wmeta.name : world.weather || 'Clear') + '  ·  ' + (sun ? 'Night' : 'Day'), cx - 96, 46, 12, '#d8e0f0');
  const modeName = (CONFIG.MODES && CONFIG.MODES[world.mode] && CONFIG.MODES[world.mode].name) || world.mode || 'Survive';
  text(c, modeName, cx + 146, 28, 12, '#fff', 'right');
  text(c, 'Seed ' + (world.seed || 1), cx + 146, 46, 11, '#b8c0d0', 'right');
  // Quest line under the clock.
  const quests = QUESTS || [];
  const qi = (world.quests && world.quests.idx) || 0;
  const q = quests[qi];
  if (q) {
    c.fillStyle = 'rgba(0,0,0,0.45)';
    rr(c, cx - 190, 60, 380, 24, 6);
    c.fill();
    text(c, 'Quest: ' + q.name, cx, 77, 13, '#ffe14d', 'center', 'bold');
  }
  // Event banner.
  if (world.msg && (world.msgT || 0) > 0) {
    c.fillStyle = 'rgba(20,16,8,0.8)';
    const bw = Math.min(560, 40 + (world.msg.length || 0) * 8);
    rr(c, cx - bw / 2, 92, bw, 30, 8);
    c.fill();
    c.strokeStyle = '#f7c948';
    c.lineWidth = 1.5;
    rr(c, cx - bw / 2, 92, bw, 30, 8);
    c.stroke();
    text(c, world.msg, cx, 112, 14, '#ffe9a8', 'center', 'bold');
  }
  // Boss bar.
  const boss = (world.enemies || []).find((e) => e.kind === 'gloomfang' || e.kind === 'emberfiend');
  if (boss) {
    const bname = boss.kind === 'emberfiend' ? 'The Emberfiend' : 'Gloomfang, the Great Alpha';
    text(c, bname, cx, 138, 15, '#ff6a5a', 'center', 'bold');
    bar(c, cx - 160, 144, 320, 12, boss.hp / boss.maxHp, '#a83a30');
  }
  // Minimap, top-right, + relics beneath it.
  const mmH = drawMinimap(world, c, W - 190, 14, 170);
  text(c, 'M — map', W - 20, 14 + mmH + 22, 11, '#d8e0f0', 'right');
  const relics = world.relics || [];
  relics.forEach((rid, i) => {
    const rm = (RELICS || []).find((r) => r.id === rid);
    const rx = W - 190 + i * 30;
    const ry = 14 + mmH + 30;
    c.fillStyle = '#2a2438';
    rr(c, rx, ry, 26, 26, 5);
    c.fill();
    c.strokeStyle = '#e8b64d';
    c.lineWidth = 1.5;
    rr(c, rx, ry, 26, 26, 5);
    c.stroke();
    text(c, rm ? rm.name.slice(0, 1) : '?', rx + 13, ry + 18, 14, '#e8b64d', 'center', 'bold');
  });
  // Inventory strip, bottom-left.
  const inv = world.inv || {};
  const ids = Object.keys(inv).filter((id) => inv[id] > 0);
  let ix = 16;
  const iy = H - 44;
  text(c, 'Pack', ix, iy - 6, 11, '#fff', 'left', 'bold');
  for (const id of ids.slice(0, 12)) {
    const m = itemMeta(id);
    c.fillStyle = 'rgba(0,0,0,0.55)';
    rr(c, ix, iy, 52, 30, 5);
    c.fill();
    c.fillStyle = m.color;
    c.beginPath();
    c.arc(ix + 10, iy + 15, 6, 0, Math.PI * 2);
    c.fill();
    text(c, String(inv[id]), ix + 20, iy + 19, 12, '#fff', 'left', 'bold');
    ix += 56;
  }
  // Hotbar, bottom-centre.
  const hb = world.hotbar || [];
  const sel = world.sel || 0;
  const slotW = 58;
  const totalW = slotW * 5 + 8 * 4;
  let hx = cx - totalW / 2;
  const hy = H - 74;
  for (let i = 0; i < 5; i++) {
    const id = hb[i];
    const isSel = i === sel;
    c.fillStyle = isSel ? 'rgba(247,201,72,0.35)' : 'rgba(0,0,0,0.6)';
    rr(c, hx, hy, slotW, slotW, 8);
    c.fill();
    c.strokeStyle = isSel ? '#f7c948' : 'rgba(255,255,255,0.4)';
    c.lineWidth = isSel ? 3 : 1.5;
    rr(c, hx, hy, slotW, slotW, 8);
    c.stroke();
    text(c, String(i + 1), hx + 6, hy + 14, 10, '#c8d0e0');
    if (id) {
      const m = itemMeta(id);
      c.fillStyle = m.color;
      c.beginPath();
      c.arc(hx + slotW / 2, hy + 28, 10, 0, Math.PI * 2);
      c.fill();
      const n = inv[id] || 0;
      text(c, n > 0 ? String(n) : '—', hx + slotW / 2, hy + 52, 11, '#fff', 'center', 'bold');
    }
    hx += slotW + 8;
  }
  const selId = hb[sel];
  if (selId) {
    const m = itemMeta(selId);
    text(c, m.name + (m.desc ? ' — ' + m.desc : ''), cx, hy - 8, 12, '#ffe9a8', 'center');
  }
  // Crafting progress.
  if (world.crafting) {
    const cr = world.crafting;
    const f = cr.total ? 1 - cr.t / cr.total : 1;
    text(c, 'Crafting…', cx, hy - 28, 12, '#fff', 'center', 'bold');
    bar(c, cx - 110, hy - 24, 220, 10, f, '#f7c948');
  }
  // Low-HP vignette.
  if ((p.hp || 0) > 0 && (p.hp || 0) / (p.maxHp || 100) < 0.25) {
    const pulse = 0.25 + Math.sin((world.t || 0) * 5) * 0.1;
    c.strokeStyle = 'rgba(255,40,30,' + pulse + ')';
    c.lineWidth = 10;
    c.strokeRect(5, 5, W - 10, H - 10);
  }
  // Controls hint, bottom-right.
  text(c, 'WASD move · Space attack · E interact · Q use · Tab craft · B build · J journal · H help', W - 16, H - 14, 11, 'rgba(255,255,255,0.75)', 'right');
}

// --------------------------------------------------------------- screens ---

function dim(c, a) {
  c.fillStyle = 'rgba(4,8,18,' + (a == null ? 0.72 : a) + ')';
  c.fillRect(0, 0, W, H);
}

function panel(c, x, y, w, h, title) {
  c.fillStyle = 'rgba(12,14,24,0.94)';
  rr(c, x, y, w, h, 12);
  c.fill();
  c.strokeStyle = '#f7c948';
  c.lineWidth = 2;
  rr(c, x, y, w, h, 12);
  c.stroke();
  if (title) text(c, title, x + w / 2, y + 32, 22, '#ffe9a8', 'center', 'bold');
}

function drawTitle(c, world, best) {
  dim(c, 0.55);
  text(c, 'EMBERWILD', W / 2, 130, 72, '#ffe9a8', 'center', 'bold');
  text(c, 'Survive the Long Night', W / 2, 170, 26, '#f7c948', 'center');
  const lore = (LORE && LORE[0]) || 'Ash, the last ember-keeper, is stranded on a wild island. Keep the fire alive.';
  text(c, lore, W / 2, 210, 15, '#e8e0d0', 'center');
  const modes = (CONFIG.MODES) || {};
  TITLE_BUTTONS.forEach((b, i) => {
    const key = ['survive', 'story', 'trials'][i];
    const m = modes[key] || {};
    c.fillStyle = 'rgba(20,24,40,0.92)';
    rr(c, b.x, b.y, b.w, b.h, 12);
    c.fill();
    c.strokeStyle = '#f7c948';
    c.lineWidth = 2;
    rr(c, b.x, b.y, b.w, b.h, 12);
    c.stroke();
    text(c, (i + 1) + ' — ' + (m.name || b.label), b.x + b.w / 2, b.y + 40, 19, '#fff', 'center', 'bold');
    const desc = m.desc || (key === 'survive' ? 'Endless days. How long can you last?'
      : key === 'story' ? 'Rekindle the Great Ember in seven days.'
      : 'Three short timed challenges.');
    wrapText(c, desc, b.x + 18, b.y + 66, b.w - 36, 13, '#d8d0c0');
    const bv = best ? best[key === 'trials' ? 'trials' : key] : 0;
    if (bv) text(c, 'Best: ' + bv, b.x + b.w / 2, b.y + b.h - 16, 12, '#f7c948', 'center');
  });
  text(c, 'Trials: gather 20 wood before nightfall · survive a storm night with no fire · defeat a wolf pack with only a spear', W / 2, 545, 13, '#c8d0e0', 'center');
  text(c, 'WASD / arrows move · Shift sprint · Space or click attack · E interact · Q use · Tab craft · B build · J journal · M map · P pause', W / 2, 585, 13, '#e8e0d0', 'center');
  text(c, 'Press 1, 2 or 3 — or click a card — to begin. Audio starts after your first click or key press.', W / 2, 615, 13, '#b8c0d0', 'center');
  const tip = (TIPS && TIPS[Math.floor((world.t || 0) / 8) % TIPS.length]) || '';
  if (tip) text(c, 'Tip: ' + tip, W / 2, 660, 13, '#ffe14d', 'center');
}

function wrapText(c, s, x, y, maxW, size, color) {
  const words = String(s).split(' ');
  let line = '';
  let yy = y;
  c.font = size + 'px system-ui, sans-serif';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (c.measureText(test).width > maxW && line) {
      text(c, line, x, yy, size, color);
      line = w;
      yy += size + 5;
    } else {
      line = test;
    }
  }
  if (line) text(c, line, x, yy, size, color);
}

function drawPaused(c, world) {
  dim(c, 0.6);
  panel(c, W / 2 - 260, H / 2 - 150, 520, 300, 'Paused');
  text(c, 'Day ' + (world.day || 1) + ' · ' + ((world.stats && world.stats.kills) || 0) + ' kills · ' + ((world.stats && world.stats.gathered) || 0) + ' gathered', W / 2, H / 2 - 80, 15, '#e8e0d0', 'center');
  text(c, 'P / Esc — resume', W / 2, H / 2 - 30, 16, '#fff', 'center');
  text(c, 'H — help      R — restart run', W / 2, H / 2 + 4, 16, '#fff', 'center');
  text(c, 'X — mute sound', W / 2, H / 2 + 38, 16, '#fff', 'center');
  text(c, 'Your run is saved in this browser when it ends.', W / 2, H / 2 + 90, 12, '#b8c0d0', 'center');
}

function drawHelp(c) {
  dim(c, 0.75);
  panel(c, W / 2 - 330, 60, 660, 600, 'How to Play');
  const rows = [
    ['Move', 'WASD or arrow keys (mouse hold = click-to-move)'],
    ['Sprint', 'Hold Shift (drains stamina)'],
    ['Attack / gather', 'Space, or click toward a tree, rock or creature'],
    ['Interact / pick up', 'E near a bush, pond, campfire or bedroll'],
    ['Use hotbar item', 'Q — eats food, lights a torch, uses a bandage'],
    ['Hotbar', 'Keys 1–5'],
    ['Crafting', 'Tab or C — pick a recipe, Enter to craft'],
    ['Build', 'B — place a crafted campfire, wall, or bedroll'],
    ['Journal', 'J — quest chain and rewards'],
    ['Minimap', 'M — toggle the large map'],
    ['Pause', 'P or Esc'],
    ['Restart', 'R after game over'],
    ['Mute', 'X'],
    ['Goal', 'Survive: last as many days as you can. Story: rekindle'],
    ['', 'the Great Ember at the ruin circle on night 7.'],
    ['Warmth', 'Stay near a lit campfire at night or in the cold north.'],
    ['Rain', 'Standing in rain slowly refills thirst.'],
  ];
  let y = 120;
  for (const [k, v] of rows) {
    text(c, k, W / 2 - 300, y, 14, '#f7c948', 'left', 'bold');
    text(c, v, W / 2 - 180, y, 14, '#e8e0d0');
    y += 30;
  }
  text(c, 'Press H or Esc to close', W / 2, 630, 14, '#fff', 'center');
}

function drawCraftPanel(c, world) {
  dim(c, 0.45);
  panel(c, CRAFT.x, CRAFT.y, CRAFT.w, CRAFT.h, 'Crafting');
  text(c, 'Enter crafts the selected recipe · ↑↓ or 1–9 to pick · Tab to close · B places a crafted campfire, wall, or bedroll', CRAFT.x + CRAFT.w / 2, CRAFT.y + 56, 12, '#b8c0d0', 'center');
  const recipes = RECIPES || [];
  const inv = world.inv || {};
  const sel = clamp(world.craftSel || 0, 0, Math.max(0, recipes.length - 1));
  const rows = Math.min(recipes.length, Math.floor((CRAFT.h - 80) / CRAFT.row));
  for (let i = 0; i < rows; i++) {
    const r = recipes[i];
    if (!r) continue;
    const y = CRAFT.y + 70 + i * CRAFT.row;
    const afford = Object.entries(r.cost || {}).every(([id, n]) => (inv[id] || 0) >= n);
    if (i === sel) {
      c.fillStyle = 'rgba(247,201,72,0.25)';
      rr(c, CRAFT.x + 10, y - 2, CRAFT.w - 20, CRAFT.row - 4, 6);
      c.fill();
    }
    const out = itemMeta(r.out);
    c.fillStyle = out.color;
    c.beginPath();
    c.arc(CRAFT.x + 30, y + 13, 8, 0, Math.PI * 2);
    c.fill();
    text(c, r.name + '  ×' + (r.qty || 1), CRAFT.x + 48, y + 17, 14, afford ? '#fff' : '#9a94a8', 'left', i === sel ? 'bold' : '');
    const cost = Object.entries(r.cost || {}).map(([id, n]) => itemMeta(id).name + ' ' + n + '/' + (inv[id] || 0)).join('  ');
    text(c, cost, CRAFT.x + CRAFT.w - 20, y + 17, 12, afford ? '#c8e8a8' : '#c88a7a', 'right');
  }
  if (!recipes.length) text(c, 'No recipes known yet.', CRAFT.x + CRAFT.w / 2, CRAFT.y + 120, 14, '#fff', 'center');
  const r = recipes[sel];
  if (r) {
    text(c, r.desc || '', CRAFT.x + CRAFT.w / 2, CRAFT.y + CRAFT.h - 24, 12, '#d8d0c0', 'center');
  }
}

function drawJournal(c, world) {
  dim(c, 0.45);
  panel(c, W / 2 - 310, 70, 620, 580, 'Journal — The Ember Path');
  const quests = QUESTS || [];
  const done = (world.quests && world.quests.done) || [];
  const idx = (world.quests && world.quests.idx) || 0;
  let y = 130;
  quests.forEach((q, i) => {
    const isDone = done.includes(q.id) || i < idx;
    const isCur = i === idx;
    c.fillStyle = isCur ? 'rgba(247,201,72,0.2)' : 'rgba(255,255,255,0.04)';
    rr(c, W / 2 - 290, y - 18, 580, 34, 6);
    c.fill();
    text(c, (isDone ? '✓ ' : isCur ? '► ' : '· ') + (i + 1) + '. ' + q.name, W / 2 - 278, y + 4, 14, isDone ? '#8ad88a' : isCur ? '#ffe14d' : '#c8c0d0', 'left', isCur ? 'bold' : '');
    if (q.reward) text(c, '+' + (q.reward.xp || 0) + ' XP' + (q.reward.item ? ' · ' + itemMeta(q.reward.item).name : ''), W / 2 + 278, y + 4, 12, '#b8c0d0', 'right');
    y += 40;
  });
  const relics = world.relics || [];
  text(c, 'Relics found: ' + relics.length + ' / 8', W / 2, 620, 13, '#e8b64d', 'center');
  if (relics.length) {
    text(c, relics.map((id) => {
      const rm = (RELICS || []).find((r) => r.id === id);
      return rm ? rm.name : id;
    }).join(' · '), W / 2, 640, 12, '#d8d0c0', 'center');
  }
  text(c, 'Press J to close', W / 2, 668, 12, '#b8c0d0', 'center');
}

function drawLevelUp(c, world) {
  dim(c, 0.65);
  text(c, 'Level Up!', W / 2, 150, 44, '#ffe9a8', 'center', 'bold');
  text(c, 'The ember burns brighter. Choose one blessing — press 1, 2 or 3, or click.', W / 2, 190, 15, '#e8e0d0', 'center');
  const choices = world.levelChoices || [];
  LEVEL_CARDS.forEach((card, i) => {
    const id = choices[i];
    const meta = UPGRADE_META[id] || { name: id || '???', desc: '' };
    c.fillStyle = 'rgba(20,24,40,0.95)';
    rr(c, card.x, card.y, card.w, card.h, 12);
    c.fill();
    c.strokeStyle = '#b07ae8';
    c.lineWidth = 2;
    rr(c, card.x, card.y, card.w, card.h, 12);
    c.stroke();
    text(c, String(i + 1), card.x + card.w / 2, card.y + 44, 22, '#b07ae8', 'center', 'bold');
    text(c, meta.name, card.x + card.w / 2, card.y + 84, 20, '#fff', 'center', 'bold');
    wrapText(c, meta.desc, card.x + 20, card.y + 116, card.w - 40, 14, '#d8d0c0');
  });
}

function drawOver(c, world, best) {
  dim(c, 0.7);
  const victory = world.victory || world.screen === 'victory';
  text(c, victory ? 'THE EMBER BURNS AGAIN' : 'THE LONG NIGHT CLAIMS YOU', W / 2, 150, 40, victory ? '#ffe9a8' : '#ff8a7a', 'center', 'bold');
  text(c, world.overReason || (victory ? 'You rekindled the Great Ember. Dawn breaks over Emberwild.' : 'Ash falls silent beneath the cold stars.'), W / 2, 195, 16, '#e8e0d0', 'center');
  const s = world.stats || {};
  panel(c, W / 2 - 280, 240, 560, 220, 'Run Statistics');
  const rows = [
    ['Days survived', String(world.day || 1)],
    ['Kills', String(s.kills || 0)],
    ['Gathered', String(s.gathered || 0)],
    ['Crafted', String(s.crafted || 0)],
    ['Built', String(s.built || 0)],
    ['Quests completed', String(s.quests || 0)],
    ['Bosses defeated', String(s.bosses || 0)],
  ];
  let y = 300;
  for (const [k, v] of rows) {
    text(c, k, W / 2 - 240, y, 15, '#d8d0c0');
    text(c, v, W / 2 + 240, y, 15, '#fff', 'right', 'bold');
    y += 26;
  }
  if (best) {
    const mode = world.mode || 'survive';
    text(c, 'Best ' + mode + ': ' + (best[mode] || 0) + '  ·  Survive best: ' + (best.survive || 0) + '  ·  Story best: ' + (best.story || 0), W / 2, 500, 13, '#f7c948', 'center');
  }
  text(c, 'Press R to run again — or Enter for the title screen', W / 2, 540, 16, '#fff', 'center');
}

export function craftRowAt(x, y) {
  if (x < CRAFT.x || x > CRAFT.x + CRAFT.w) return -1;
  const rel = y - (CRAFT.y + 70);
  if (rel < 0) return -1;
  const row = Math.floor(rel / CRAFT.row);
  const max = Math.min((RECIPES || []).length, Math.floor((CRAFT.h - 80) / CRAFT.row));
  return row >= 0 && row < max ? row : -1;
}

export function levelChoiceAt(x, y) {
  for (let i = 0; i < LEVEL_CARDS.length; i++) {
    const cd = LEVEL_CARDS[i];
    if (x >= cd.x && x <= cd.x + cd.w && y >= cd.y && y <= cd.y + cd.h) return i;
  }
  return -1;
}

export function titleHit(x, y) {
  for (const b of TITLE_BUTTONS) {
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b.action;
  }
  return null;
}

// Main entry: draw everything for the current screen.
export function draw(world, screen, best) {
  const c = getCtx();
  if (!c || !world) return;
  const scr = screen || world.screen || 'play';
  c.clearRect(0, 0, W, H);
  // World backdrop behind the title too, so the title never sits on black.
  const cam = camFor(world);
  drawWorldLayer(c, world, cam);
  if (scr !== 'title') drawLighting(c, world, cam);
  if (scr === 'title') {
    drawTitle(c, world, best);
    return;
  }
  drawHUD(c, world, best);
  const panelName = world.panel || null;
  if (panelName === 'craft') drawCraftPanel(c, world);
  else if (panelName === 'journal') drawJournal(c, world);
  else if (panelName === 'help' || scr === 'help') drawHelp(c);
  if (scr === 'paused') drawPaused(c, world);
  else if (scr === 'levelup') drawLevelUp(c, world);
  else if (scr === 'over' || scr === 'victory') drawOver(c, world, best);
}

// Re-exported for main.js convenience (minimap overlay toggle uses it).
export { drawMinimap };
