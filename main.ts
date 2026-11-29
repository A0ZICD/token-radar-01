// Token Radar's entrypoint, radar-3.
//
// It reads the sealed snapshot at --input (default /input/snapshot.json) and
// writes the ranked board, the dashboard's data and the dossier to the output
// directory (MAKEFUN_OUTPUT_DIR, default /output):
//
//   /output/board.json     the ranked board, one row per protocol
//   /output/data.js        window.RADAR, the payload the dashboard reads
//   /output/dashboard/    a copy of this repository's dashboard/
//   /output/screenshots/  a copy of this repository's screenshots/
//   /output/dossier.json  buildDossier's dossier of dashboard/ + screenshots/
//
// It runs in a sandbox with no network, on Node 22, standard library only.
// The output is deterministic: the model is fitted from the snapshot at run
// time, every sort has an explicit comparator, and nothing reads a clock or
// a random source, so two runs write identical bytes.

import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';
import { MODEL_VERSION, buildBoard } from './lib/model.ts';
import type { Snapshot } from './lib/model.ts';

const here = dirname(fileURLToPath(import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR || '/output';

const inputFlag = process.argv.indexOf('--input');
const input = inputFlag >= 0 && process.argv[inputFlag + 1] ? process.argv[inputFlag + 1]! : '/input/snapshot.json';

const snapshot = JSON.parse(readFileSync(input, 'utf8')) as Snapshot;
const board = buildBoard(snapshot);

const watchlistSize = snapshot.watchlist.length;
const earlySize = board.rows.length - watchlistSize;

const live = board.live.map((p) => ({
  slug: p.slug,
  name: p.name,
  category: p.category || 'Other',
  chains: p.chains,
  tvl_usd: p.tvl_usd,
  change_7d: p.change_7d,
  mcap_usd: p.mcap_usd,
}));

const payload = {
  as_of: snapshot.as_of,
  floor_usd: snapshot.floor_usd,
  watchlist_size: watchlistSize,
  early_size: earlySize,
  board_size: board.rows.length,
  live_size: live.length,
  model_version: MODEL_VERSION,
  model: board.model,
  validation: board.validation,
  token_rates: board.token_rates,
  rows: board.rows,
  live,
};

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board.rows }, null, 2)}\n`, 'utf8');
writeFileSync(join(out, 'data.js'), `window.RADAR = ${JSON.stringify(payload)};\n`, 'utf8');

const dashboard = join(here, 'dashboard');
if (!existsSync(join(dashboard, 'index.html'))) throw new Error('no dashboard/index.html beside main.ts');
cpSync(dashboard, join(out, 'dashboard'), { recursive: true });
const screenshots = join(here, 'screenshots');
if (!existsSync(screenshots)) throw new Error('no screenshots/ beside main.ts');
cpSync(screenshots, join(out, 'screenshots'), { recursive: true });

writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: 65536 }));

console.log(
  `${MODEL_VERSION}: ${board.rows.length} rows (${watchlistSize} watchlist, ${earlySize} early), ` +
    `log-log fit n=${board.model.fit_n} alpha=${board.model.alpha.toFixed(3)} beta=${board.model.beta.toFixed(3)} ` +
    `R2=${board.model.r2.toFixed(3)}, LOO median |log err|=${board.validation.loo.median_abs_log_err.toFixed(3)}`,
);
