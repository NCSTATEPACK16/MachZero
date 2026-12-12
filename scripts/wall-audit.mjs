// The wall-contact audit (IMPLEMENTATION §BF.7 step 0): headless 8-ship races on every world, recording each wall
// contact's closing speed, slide speed, length and energy taken, for the player's autopilot and the AI apart. It sets
// the impact tiers of §BF.3. The races run in vitest (the sims are TypeScript): src/sim/wallAudit.sim.test.ts, which
// `npm test` skips.
//   node scripts/wall-audit.mjs            20 races per world (4 tiers × 5 grids)
//   node scripts/wall-audit.mjs --races 4  fewer, for a quick look
import { spawnSync } from 'node:child_process';

const i = process.argv.indexOf('--races');
const env = { ...process.env, WALL_AUDIT: '1' };
if (i > 0) env.WALL_AUDIT_RACES = process.argv[i + 1];
const r = spawnSync('npx', ['vitest', 'run', 'src/sim/wallAudit.sim.test.ts', '--silent=false'], { stdio: 'inherit', env, cwd: new URL('..', import.meta.url).pathname });
process.exit(r.status ?? 1);
