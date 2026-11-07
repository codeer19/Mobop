// Builds the web client for e2e into tests/e2e/.dist (git-ignored via tests/e2e/.gitignore).
// The online debug hook (window.__mobop) is installed only when the build sets VITE_DEBUG_HOOK=1;
// NODE_ENV and --mode no longer matter, so this is a normal production build plus that flag.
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

const env = { ...process.env, VITE_DEBUG_HOOK: '1' };
delete env.NODE_ENV;
const res = spawnSync(process.execPath, [vite, 'build', '--outDir', outDir, '--emptyOutDir'], {
  cwd: client,
  stdio: ['ignore', 'pipe', 'pipe'],
  encoding: 'utf8',
  env,
});
if (res.status !== 0) {
  console.error('[e2e] client build failed\n', res.stdout, res.stderr);
  process.exit(res.status ?? 1);
}
