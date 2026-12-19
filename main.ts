// GUSTPOST hand-in program (Node 22, standard library only).
// Copies game/ and screenshots/ from this repository to /output
// (MAKEFUN_OUTPUT_DIR outside the grader) and writes dossier.json
// with the kit's buildDossier. Deterministic: sorted paths, fixed caps.

import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const CAPS = {
  text_max_bytes: 1572864,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyTree(name: string): void {
  const from = join(repoRoot, name);
  const to = join(outputDir, name);
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  cpSync(from, to, { recursive: true, dereference: false });
}

mkdirSync(outputDir, { recursive: true });
copyTree('game');
copyTree('screenshots');

const dossier = buildDossier(outputDir, CAPS);
writeFileSync(join(outputDir, 'dossier.json'), dossier);
if (dossier.length > CAPS.text_max_bytes) {
  throw new Error(`dossier ${dossier.length} bytes exceeds cap ${CAPS.text_max_bytes}`);
}
console.log(`gustpost: game + screenshots + dossier.json (${dossier.length} bytes) -> ${outputDir}`);
