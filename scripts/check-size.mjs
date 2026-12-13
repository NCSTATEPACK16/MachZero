// Size budget gate (CI). Three budgets:
//  - app JS (our code + three.js), gzipped
//  - Rapier, gzipped: its JS chunk plus its .wasm file (separate since 2026-12-10; the app build aliases the compat
//    package, which embedded the WASM as base64 at ~1.6 MB gz, to @dimforge/rapier3d: see src/physics/rapierWeb.ts)
//  - game content in public/game/ (GLB models, audio, ghosts), raw bytes
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';

const root = new URL('..', import.meta.url).pathname;
const APP_JS_GZIP_BUDGET = 600 * 1024;
const RAPIER_GZIP_BUDGET = 1.2 * 1024 * 1024;
// Rapier's JS alone (the bindings, ~54 KB gz). Over this, the base64 WASM has crept back into the bundle.
const RAPIER_JS_GZIP_MAX = 100 * 1024;
const CONTENT_BUDGET = 15 * 1024 * 1024;
// M6 (IMPLEMENTATION §M6.5): app JS may grow by at most 45 KB gzip (raised from 25 KB by the owner on M6b, once the synthesiser and the first songs were measured) over the build before M6, the render Worker
// included. Chunks loaded only on demand are reported but not counted against it (the owner's size call on M6b):
// SOUND TEST (a jukebox screen) and the render fallback (loaded only when the Worker fails). They still count
// toward the 600 KB app budget.
const PRE_M6_APP_GZIP = 375.0 * 1024;
const M6_BUDGET = 45 * 1024;
// G, the Hangar Bay garage (IMPLEMENTATION §G rules): app JS (all of it, on-demand chunks included) may grow by at most
// 12 KB gzip over the build before G while the old and the new garage both shipped; 8 KB since G3 step 5 removed the
// old one.
const PRE_G_APP_GZIP = 440.9 * 1024;
const G_BUDGET = 8 * 1024;
// S, the scenery pass on the five 2.0 worlds (IMPLEMENTATION §S budgets), over the build before it (main after #63,
// 458,707 bytes gzip measured). Designed at 3 KB; built at 3.7 KB, and the owner raised the line to 4 KB (2026-12-10).
const PRE_S_APP_GZIP = 458707;
const S_BUDGET = 4 * 1024;
// BF, the beta feedback fixes (IMPLEMENTATION §BF): app JS (all of it, on-demand chunks included) may grow by at most
// 7.5 KB gzip over main before it (462,503 bytes gzip measured). Designed at 3 KB; built at 7.0 KB (the wall sound code
// ships in both the audio worker and the render fallback), and the owner raised the line to 7.5 KB (2026-12-12).
const PRE_BF_APP_GZIP = 462503;
const BF_BUDGET = 7.5 * 1024;
// The world looks (IMPLEMENTATION §X4–X6 step 8) count from main with BF merged (#69, edec7be: 470,126 bytes gzip):
// BF's line stops there. No per-look line was designed, so theirs only reports; the 600 KB total holds (the owner,
// 2026-12-11).
const PRE_LOOKS_APP_GZIP = 470126;
const ON_DEMAND = /[\\/](SoundTest|fallback|presets)-[^\\/]*\.js$/;

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const dist = join(root, 'dist');
if (!existsSync(dist)) {
  console.error('dist/ not found — run `npm run build` first.');
  process.exit(1);
}

let appGzip = 0;
let onDemandGzip = 0;
let rapierGzip = 0;
let rapierJsGzip = 0;
let rapierWasmGzip = 0;
for (const f of walk(dist).filter((f) => /[\\/]rapier_wasm3d_bg-[^\\/]*\.wasm$/.test(f))) {
  rapierWasmGzip += gzipSync(readFileSync(f)).length;
  console.log(`  rapier ${relative(root, f).padEnd(46)} ${kb(rapierWasmGzip)} gz`);
}
for (const f of walk(dist).filter((f) => f.endsWith('.js'))) {
  const gz = gzipSync(readFileSync(f)).length;
  const isRapier = /[\\/]rapier-[^\\/]*\.js$/.test(f);
  const onDemand = !isRapier && ON_DEMAND.test(f);
  if (isRapier) rapierJsGzip += gz;
  else appGzip += gz;
  if (onDemand) onDemandGzip += gz;
  console.log(`  ${isRapier ? 'rapier' : onDemand ? 'lazy  ' : 'app   '} ${relative(root, f).padEnd(46)} ${kb(gz)} gz`);
}
rapierGzip = rapierJsGzip + rapierWasmGzip;
const content = walk(join(root, 'public', 'game')).reduce((sum, f) => sum + statSync(f).size, 0);

console.log(`\napp JS (gzip): ${kb(appGzip)} / ${kb(APP_JS_GZIP_BUDGET)}`);
const inPlay = appGzip - onDemandGzip;
// M6 is done: its line stops at the build before G, so G's growth (its own line below) does not count against it.
const gGrowth = Math.max(0, appGzip - PRE_G_APP_GZIP);
const m6 = inPlay - gGrowth - PRE_M6_APP_GZIP;
console.log(`  in play:     ${kb(inPlay)} (on demand: ${kb(onDemandGzip)})`);
console.log(`  M6 so far:   ${m6 >= 0 ? '+' : ''}${kb(m6)} / +${kb(M6_BUDGET)} (left: ${kb(M6_BUDGET - m6)})`);
// Each finished line stops where the next begins: G's at the build before S, S's at the build before BF, BF's at the
// build before the world looks.
const looksGrowth = appGzip - PRE_LOOKS_APP_GZIP;
const bfGrowth = appGzip - Math.max(0, looksGrowth) - PRE_BF_APP_GZIP;
const sGrowth = appGzip - Math.max(0, looksGrowth) - Math.max(0, bfGrowth) - PRE_S_APP_GZIP;
const g = appGzip - Math.max(0, looksGrowth) - Math.max(0, bfGrowth) - Math.max(0, sGrowth) - PRE_G_APP_GZIP;
console.log(`  G so far:    ${g >= 0 ? '+' : ''}${kb(g)} / +${kb(G_BUDGET)} (left: ${kb(G_BUDGET - g)})`);
console.log(`  S so far:    ${sGrowth >= 0 ? '+' : ''}${kb(sGrowth)} / +${kb(S_BUDGET)} (left: ${kb(S_BUDGET - sGrowth)})`);
console.log(`  BF so far:   ${bfGrowth >= 0 ? '+' : ''}${kb(bfGrowth)} / +${kb(BF_BUDGET)} (left: ${kb(BF_BUDGET - bfGrowth)})`);
console.log(`  looks:       ${looksGrowth >= 0 ? '+' : ''}${kb(looksGrowth)} (X4–X6 world looks; reported, no line of their own)`);
console.log(`rapier (gzip): ${kb(rapierGzip)} / ${kb(RAPIER_GZIP_BUDGET)} (JS ${kb(rapierJsGzip)} + .wasm ${kb(rapierWasmGzip)})`);
console.log(`public/game:   ${kb(content)} / ${kb(CONTENT_BUDGET)}`);
let ok = true;
if (appGzip > APP_JS_GZIP_BUDGET) {
  console.error('✗ app JS over budget');
  ok = false;
}
if (m6 > M6_BUDGET) {
  console.error('✗ M6 over its 45 KB app JS budget');
  ok = false;
}
if (sGrowth > S_BUDGET) {
  console.error(`✗ S over its ${kb(S_BUDGET)} app JS budget`);
  ok = false;
}
if (bfGrowth > BF_BUDGET) {
  console.error(`✗ BF over its ${kb(BF_BUDGET)} app JS budget`);
  ok = false;
}
if (g > G_BUDGET) {
  console.error(`✗ G over its ${kb(G_BUDGET)} app JS budget`);
  ok = false;
}
if (rapierGzip === 0) {
  console.error('✗ no rapier chunk found — check build.rolldownOptions.output.codeSplitting in vite.config.ts');
  ok = false;
}
if (rapierWasmGzip === 0) {
  console.error('✗ no rapier_wasm3d_bg-*.wasm in dist/ — check the rapier-wasm plugin and the alias in vite.config.ts');
  ok = false;
}
if (rapierJsGzip > RAPIER_JS_GZIP_MAX) {
  console.error(`✗ rapier JS is ${kb(rapierJsGzip)} gz (over ${kb(RAPIER_JS_GZIP_MAX)}): is the compat package's base64 WASM back in the bundle?`);
  ok = false;
}
if (rapierGzip > RAPIER_GZIP_BUDGET) {
  console.error('✗ rapier (JS + .wasm) over budget');
  ok = false;
}
if (content > CONTENT_BUDGET) {
  console.error('✗ game content over budget');
  ok = false;
}
if (!ok) process.exit(1);
console.log('✓ size budgets OK');
