// Emberwild — input.js (Builder B, frontend)
// Keyboard + mouse state for the game. Written fresh for emberwild-survival.
// Exports per the module contract:
//   createInput(canvas) -> input state object
//   pollInput(input)    -> one fresh input object per fixed step, in the
//                          exact shape stepWorld expects (plus two harmless
//                          extras: `recipe` and `choice`, used by the
//                          crafting panel and the level-up screen).
//
// One field deserves a note: stepWorld crafts from the panel when the
// input carries `craftId` (a recipe id string), so pollInput maps the
// selected crafting row to its recipe id and sends both `craftId` and
// the row index (`craftSel`, synced onto world.craftSel by main.js so
// the renderer can highlight the row).

import { RECIPES } from './content.js';
// The input object carries a `cam` field ({x, y} = top-left of the camera
// in world coordinates) that main.js updates every frame; pollInput uses it
// to translate canvas clicks into world coordinates. `screen` is likewise
// set by main.js each frame so number keys can double as menu choices on
// the title / level-up screens.

const MOVE_KEYS = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

// Keys whose browser default (scroll / focus change) must not fire.
const PREVENT_KEYS = new Set([
  'Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
]);

export function createInput(canvas) {
  const input = {
    canvas,
    keys: new Set(),       // currently held physical codes
    pressed: [],           // edge queue: codes pressed since last poll
    mouse: { x: 640, y: 360, wx: 640, wy: 360, down: false, clicked: false },
    cam: { x: 0, y: 0 },   // set by main.js every frame
    player: null,          // {x, y} of the player, set by main.js (click-to-move)
    screen: 'title',       // set by main.js every frame
    panel: null,           // null | 'craft' | 'journal' | 'help'
    _click: null,          // pending click in world coords (consumed by poll)
    _clickScreen: null,    // pending click in canvas coords (for UI hits)
    _trialPending: false,  // after 'mode-trials' the next 1-3 picks a trial
    _craftSel: 0,          // selected recipe row while the craft panel is open
    _craftRecipe: null,    // recipe id chosen by click / Enter (extra field)
    _choice: -1,           // level-up choice 0..2 (extra field)
  };

  function canvasPos(ev) {
    const r = canvas.getBoundingClientRect();
    const sx = 1280 / Math.max(1, r.width);
    const sy = 720 / Math.max(1, r.height);
    return { x: (ev.clientX - r.left) * sx, y: (ev.clientY - r.top) * sy };
  }

  function toWorld(p) {
    return { x: p.x + input.cam.x, y: p.y + input.cam.y };
  }

  window.addEventListener('keydown', (ev) => {
    if (PREVENT_KEYS.has(ev.code)) ev.preventDefault();
    // Ignore key repeats: only the first press is an edge.
    if (!ev.repeat) {
      input.keys.add(ev.code);
      input.pressed.push(ev.code);
    } else {
      input.keys.add(ev.code);
    }
  });

  window.addEventListener('keyup', (ev) => {
    input.keys.delete(ev.code);
  });

  window.addEventListener('blur', () => {
    input.keys.clear();
    input.mouse.down = false;
  });

  canvas.addEventListener('mousemove', (ev) => {
    const p = canvasPos(ev);
    input.mouse.x = p.x;
    input.mouse.y = p.y;
    const w = toWorld(p);
    input.mouse.wx = w.x;
    input.mouse.wy = w.y;
  });

  canvas.addEventListener('mousedown', (ev) => {
    if (ev.button !== 0) return;
    const p = canvasPos(ev);
    input.mouse.x = p.x;
    input.mouse.y = p.y;
    input.mouse.down = true;
    const w = toWorld(p);
    input.mouse.wx = w.x;
    input.mouse.wy = w.y;
    input._click = w;
    input._clickScreen = p;
    input.mouse.clicked = true;
  });

  window.addEventListener('mouseup', (ev) => {
    if (ev.button === 0) input.mouse.down = false;
  });

  // Prevent the context menu from popping up over the game canvas.
  canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());

  return input;
}

// Build one input object for this fixed step and consume all edges queued
// since the last poll, so a key press fires exactly once.
export function pollInput(input) {
  let mx = 0;
  let my = 0;
  for (const code of input.keys) {
    const d = MOVE_KEYS[code];
    if (d) { mx += d[0]; my += d[1]; }
  }
  const len = Math.hypot(mx, my);
  if (len > 0) { mx /= len; my /= len; }

  const sprint = input.keys.has('ShiftLeft') || input.keys.has('ShiftRight');
  const attackHeld = input.keys.has('Space') || input.mouse.down;

  // Click-to-move: with no movement keys held, holding the mouse steers
  // the player toward the cursor (attack still fires toward the click).
  let click = null;
  if (input._click) {
    click = input._click;
    input._click = null;
    input._clickScreen = null;
  }
  // Click-to-move: with no movement keys held, holding the mouse steers
  // the player toward the cursor (attack still fires toward the click).
  // main.js keeps input.player updated to the player's position.
  if (!len && input.mouse.down && input.player) {
    const dx = input.mouse.wx - input.player.x;
    const dy = input.mouse.wy - input.player.y;
    const d = Math.hypot(dx, dy);
    if (d > 24) { mx = dx / d; my = dy / d; }
  }

  let action = null;
  let interact = false;
  let use = false;
  let hotbar = -1;
  let attack = attackHeld;
  let craftId = null;
  input._craftRecipe = null;
  input._choice = -1;

  // Consume edges in the order they arrived; only the first panel/menu
  // action wins per step, but interact/use/hotbar edges all apply.
  for (const code of input.pressed) {
    if (code === 'Space') {
      attack = true;
    } else if (code === 'KeyE') {
      interact = true;
    } else if (code === 'KeyQ') {
      use = true;
    } else if (code === 'KeyX') {
      if (!action) action = 'mute';
    } else if (code === 'KeyR') {
      if (!action) action = 'restart';
    } else if (code === 'Enter' || code === 'NumpadEnter') {
      if (!action) action = 'confirm';
      if (input.panel === 'craft') {
        const r = (RECIPES || [])[input._craftSel];
        if (r) craftId = r.id;
      }
    } else if (code === 'KeyP' || code === 'Escape') {
      if (!action) action = 'pause';
    } else if (code === 'KeyH') {
      if (!action) {
        action = 'help';
        input.panel = input.panel === 'help' ? null : 'help';
      }
    } else if (code === 'Tab' || code === 'KeyC') {
      if (!action) {
        action = 'craft';
        input.panel = input.panel === 'craft' ? null : 'craft';
        if (input.panel === 'craft') input._craftSel = 0;
      }
    } else if (code === 'KeyJ') {
      if (!action) {
        action = 'journal';
        input.panel = input.panel === 'journal' ? null : 'journal';
      }
    } else if (code === 'KeyM') {
      if (!action) action = 'map';
    } else if (code === 'KeyB') {
      // Build: place a crafted placeable (campfire, wall, bedroll, ...).
      // main.js resolves which one the player owns and sets input.build.
      if (!action) action = 'build';
    } else if (code.startsWith('Digit')) {
      const n = Number(code.slice(5));
      if (n >= 1 && n <= 5) {
        if (input.screen === 'title') {
          if (input._trialPending) {
            if (!action) action = 'trial-' + (n - 1);
            input._trialPending = false;
          } else if (!action) {
            if (n === 1) action = 'mode-survive';
            else if (n === 2) action = 'mode-story';
            else if (n === 3) { action = 'mode-trials'; input._trialPending = true; }
          }
        } else if (input.screen === 'levelup') {
          if (n >= 1 && n <= 3) {
            input._choice = n - 1;
            if (!action) action = 'confirm';
          }
        } else if (input.panel === 'craft') {
          // Number keys pick a recipe row while crafting is open and
          // craft it at once (stepWorld crafts from input.craftId).
          input._craftSel = n - 1;
          const r = (RECIPES || [])[input._craftSel];
          if (r) craftId = r.id;
        } else {
          hotbar = n - 1;
        }
      }
    } else if (code === 'ArrowUp' || code === 'ArrowDown') {
      // (Movement keys are handled above; here they also move the
      // crafting selection when that panel is open.)
      if (input.panel === 'craft') {
        input._craftSel += code === 'ArrowDown' ? 1 : -1;
        if (input._craftSel < 0) input._craftSel = 0;
      }
    }
  }
  input.pressed.length = 0;

  // Enter on the crafting panel confirms the selected recipe.
  if (action === 'confirm' && input.panel === 'craft') {
    input._craftRecipe = input._craftSel;
  }

  return {
    mx, my,
    sprint,
    attack,
    interact,
    use,
    hotbar,
    action,
    click,
    panel: input.panel,
    // Extras (ignored by stepWorld if unused): recipe row selected in the
    // crafting panel, the recipe id to craft, and level-up choice index.
    recipe: input._craftRecipe,
    craftId,
    craftSel: input._craftSel,
    choice: input._choice,
    // Mouse position in canvas coords, for UI hit-testing in main.js.
    mouseX: input.mouse.x,
    mouseY: input.mouse.y,
    clickScreen: click ? { x: input.mouse.x, y: input.mouse.y } : null,
  };
}
