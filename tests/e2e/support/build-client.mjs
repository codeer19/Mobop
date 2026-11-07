// Builds the web client for e2e into tests/e2e/.dist (git-ignored via tests/e2e/.gitignore).
// NODE_ENV=development is required in addition to --mode development: Vite derives
// import.meta.env.DEV from NODE_ENV, and the online debug hook (window.__mobop) is gated on DEV.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const client = path.join(root, 'apps/client');
const vite = path.join(root, 'node_modules/vite/bin/vite.js');
const outDir = path.join(root, 'tests/e2e/.dist');

if (process.env.E2E_SKIP_BUILD === '1' && existsSync(path.join(outDir, 'index.html'))) {
  console.log('[e2e] E2E_SKIP_BUILD=1: reusing', outDir);
  process.exit(0);
}

const res = spawnSync(process.execPath, [vite, 'build', '--mode', 'development', '--outDir', outDir, '--emptyOutDir'], {
  cwd: client,
  stdio: ['ignore', 'pipe', 'pipe'],
  encoding: 'utf8',
  env: { ...process.env, NODE_ENV: 'development' },
});
if (res.status !== 0) {
  console.error('[e2e] client build failed\n', res.stdout, res.stderr);
  process.exit(res.status ?? 1);
}
