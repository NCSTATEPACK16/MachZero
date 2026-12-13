import { defineConfig, devices } from '@playwright/test';

// Read CI from Node's env without pulling Node types into the (browser) project tsconfig.
const CI = Boolean((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CI);

/**
 * Smoke test against the production build (`vite preview`). WebGL runs on SwiftShader (CPU), which on a
 * GitHub runner renders the full post-FX chain at ~1 fps at 1280×720. The loop clamps each frame to
 * MAX_FRAME_DT / MAX_SUBSTEPS, so simulated time then crawls at a few percent of real time. A small
 * viewport keeps SwiftShader fill cost down; the spec waits on simulated progress, not wall-clock time.
 */
export default defineConfig({
  testDir: 'e2e',
  // Ceiling for every test: 2 minutes (most take 15–35 s on CI). The three world-race smokes set their own 8 minutes (WORLD_RACE_TIMEOUT).
  timeout: 120_000,
  retries: CI ? 1 : 0,
  // Each worker is a SwiftShader (CPU) browser; more than two starve each other on a laptop.
  workers: CI ? undefined : 2,
  reporter: CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /touch\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 480, height: 270 },
        deviceScaleFactor: 1,
        launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
      },
    },
    {
      // Touch controls (IMPLEMENTATION §M7b): an iPhone-sized landscape touch screen. It used to wait for the desktop
      // project (`dependencies`), because a touch race beside a world-race smoke pushed the smoke past a 2-minute cap.
      // Those smokes now set their own 4.5 minutes, and CI runs the suite as two shards (ci.yml), where a dependency
      // would either hold touch behind its whole shard or pull every desktop test into the shard that has touch.
      name: 'touch',
      testMatch: /touch\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 956, height: 440 },
        deviceScaleFactor: 1,
        hasTouch: true,
        isMobile: true,
        launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
      },
    },
  ],
  webServer: {
    // `--bypass-lock`: Vite 8.4 refuses to start while its last preview is still alive, and a run started right after
    // another (the two shards back to back) can find the old server still shutting down. `--strictPort` already stops
    // two servers sharing the port.
    command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort --bypass-lock',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !CI,
    timeout: 60_000,
  },
});
