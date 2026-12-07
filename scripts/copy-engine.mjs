// Kopierar Stockfish (lite, enkeltrådad) från node_modules till public/engine
// så att den följer med i bygget och kan laddas som en web worker.
import { cpSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const from = join(root, 'node_modules', 'stockfish', 'bin');
const to = join(root, 'public', 'engine');

mkdirSync(to, { recursive: true });
for (const file of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
  cpSync(join(from, file), join(to, file));
}
