// Emberwild — entrypoint for the make.fun program/v1 harness.
//
// Run with `node main.ts` (Node 22+ runs this file as-is: standard library
// only, no build step, no install). It copies the playable game and the
// screenshots beside this file into the output directory, then writes the
// dossier the scorer reads. Nothing here touches the network, and nothing
// it writes depends on the time, the machine, or any absolute path, so two
// runs over the same tree produce byte-identical output.
//
// The output directory comes from MAKEFUN_OUTPUT_DIR, or /output when the
// variable is unset.

import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

const here = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

function ensureDir(path) {
  if (!existsSync(path)) mkdirSync(path, { recursive: true, mode: 0o755 });
}

function copyTree(name) {
  const from = join(here, name);
  const to = join(outDir, name);
  rmSync(to, { recursive: true, force: true });
  cpSync(from, to, { recursive: true });
}

function fixModes(path) {
  const st = statSync(path);
  if (st.isDirectory()) {
    chmodSync(path, 0o755);
    for (const entry of readdirSync(path)) fixModes(join(path, entry));
  } else if (st.isFile()) {
    chmodSync(path, 0o644);
  }
}

ensureDir(outDir);
copyTree('game');
copyTree('screenshots');
const dossier = buildDossier(outDir, CAPS);
writeFileSync(join(outDir, 'dossier.json'), dossier);
// Never chmod outDir itself: in the grader it is a mount owned by root,
// so chmod on it fails with EPERM for the unprivileged run user and the
// run exits 1. Fix the modes of everything inside it instead.
for (const entry of readdirSync(outDir)) fixModes(join(outDir, entry));
chmodSync(join(outDir, 'dossier.json'), 0o644);

console.log(`emberwild-survival: wrote ${outDir}/dossier.json (${dossier.length} bytes)`);
