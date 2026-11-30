// Emberwild — random.js (Builder A, core simulation)
// Seeded random generation (mulberry32). Every random choice about world
// content must go through these helpers; nothing in the simulation may use
// the unseeded built-in random for world content.

export function createRng(seed) {
  let s = (seed >>> 0) || 1;
  return {
    s,
    next() {
      // mulberry32
      this.s = (this.s + 0x6d2b79f5) >>> 0;
      let t = this.s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

export function rngRange(rng, a, b) {
  return a + rng.next() * (b - a);
}

export function rngInt(rng, a, b) {
  return Math.floor(rngRange(rng, a, b + 1));
}

export function rngPick(rng, arr) {
  if (!arr || arr.length === 0) return undefined;
  return arr[Math.floor(rng.next() * arr.length)];
}

export function rngChance(rng, p) {
  return rng.next() < p;
}

export function rngShuffle(rng, arr) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}
