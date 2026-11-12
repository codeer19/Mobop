import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, defineConfig } from '@playwright/test';

export const E2E_PORT = 3917;
export const E2E_BASE_URL = `http://127.0.0.1:${E2E_PORT}`;
/** Second server with shortened rules (HOLD_MS, POINTS_TO_WIN) for the hold-expiry and results specs. */
export const E2E_SHORT_PORT = 3918;
/** Third server: first to 99, for specs that need many swipes in one match. */
export const E2E_LONG_PORT = 3919;
/** Fourth server: Bumper Bash matches of 15 s before overtime (BASH_SECONDS=15). */
export const E2E_BASH_SHORT_PORT = 3920;

/** Playwright's pinned chromium, or else the newest chromium / headless shell installed locally. */
function chromiumExecutable(): string | undefined {
  try {
    const pinned = chromium.executablePath();
    if (pinned && existsSync(pinned)) return undefined; // the pinned build is installed: use it
  } catch {
    // fall through to the search
  }
  const dir =
    process.env.PLAYWRIGHT_BROWSERS_PATH ??
    path.join(process.env.LOCALAPPDATA ?? path.join(process.env.HOME ?? '', '.cache'), 'ms-playwright');
  if (!existsSync(dir)) return undefined;
  return readdirSync(dir)
    .filter((d) => d.startsWith('chromium'))
    .sort()
    .reverse()
    .flatMap((d) => [
      path.join(dir, d, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
      path.join(dir, d, 'chrome-win64', 'chrome.exe'),
      path.join(dir, d, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
      path.join(dir, d, 'chrome-linux', 'chrome'),
    ])
    .find((p) => existsSync(p));
}

const executablePath = chromiumExecutable();

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.ts',
  outputDir: 'tests/e2e/.output',
  // All specs share one game server and measure timing, so they run one after another.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 150_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['json', { outputFile: 'tests/e2e/.output/results.json' }]],
  use: {
    baseURL: E2E_BASE_URL,
    trace: 'off',
    launchOptions: { ...(executablePath ? { executablePath } : {}) },
  },
  webServer: [
    {
      // Production rules (30 s hold, first to 5). Builds the client first (VITE_DEBUG_HOOK=1, see build-client.mjs).
      // Playwright starts the entries in order, so the short server below finds the finished build.
      command: 'node tests/e2e/support/build-client.mjs && node node_modules/tsx/dist/cli.mjs apps/server/src/main.ts',
      url: `${E2E_BASE_URL}/health`,
      reuseExistingServer: false,
      timeout: 240_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: { PORT: String(E2E_PORT), HOST: '127.0.0.1', CLIENT_DIST: 'tests/e2e/.dist' },
    },
    {
      // Shortened rules: 6 s seat hold, first to 3.
      command: 'node node_modules/tsx/dist/cli.mjs apps/server/src/main.ts',
      url: `http://127.0.0.1:${E2E_SHORT_PORT}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: { PORT: String(E2E_SHORT_PORT), HOST: '127.0.0.1', CLIENT_DIST: 'tests/e2e/.dist', HOLD_MS: '6000', POINTS_TO_WIN: '3' },
    },
    {
      // Long rules: first to 99 (input measurements that must not hit match end).
      command: 'node node_modules/tsx/dist/cli.mjs apps/server/src/main.ts',
      url: `http://127.0.0.1:${E2E_LONG_PORT}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: { PORT: String(E2E_LONG_PORT), HOST: '127.0.0.1', CLIENT_DIST: 'tests/e2e/.dist', POINTS_TO_WIN: '99' },
    },
    {
      // Bumper Bash short match: 15 s before overtime (timer, most-lives and overtime specs). Two lives (sim default).
      command: 'node node_modules/tsx/dist/cli.mjs apps/server/src/main.ts',
      url: `http://127.0.0.1:${E2E_BASH_SHORT_PORT}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: { PORT: String(E2E_BASH_SHORT_PORT), HOST: '127.0.0.1', CLIENT_DIST: 'tests/e2e/.dist', BASH_SECONDS: '15' },
    },
  ],
});