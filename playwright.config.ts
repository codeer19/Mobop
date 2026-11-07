import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, defineConfig } from '@playwright/test';

export const E2E_PORT = 3917;
export const E2E_BASE_URL = `http://127.0.0.1:${E2E_PORT}`;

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
  webServer: {
    // Build the client in development mode (debug hook on), then run the real server entry point.
    command: 'node tests/e2e/support/build-client.mjs && node node_modules/tsx/dist/cli.mjs apps/server/src/main.ts',
    url: `${E2E_BASE_URL}/health`,
    reuseExistingServer: false,
    timeout: 240_000,
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      PORT: String(E2E_PORT),
      HOST: '127.0.0.1',
      CLIENT_DIST: 'tests/e2e/.dist',
    },
  },
});
