import { SEAT_HOLD_SECONDS } from '@mobop/protocol';
import { startGameServer } from './game-server.js';
import { matchConfig, parseEnvOverrides } from './env-config.js';
import { consoleLogger } from './deps.js';
import { lanUrls } from './lan.js';
import { clientDistFromEnv } from './static-files.js';

const port = Number.parseInt(process.env.PORT ?? '3001', 10);
const host = process.env.HOST?.trim() || '0.0.0.0';
const corsEnv = process.env.CORS_ORIGIN?.trim();
const corsOrigin = corsEnv ? corsEnv.split(',').map((s) => s.trim()) : '*';
const clientDist = clientDistFromEnv();
const { overrides, errors: envErrors } = parseEnvOverrides(process.env);
for (const e of envErrors) consoleLogger.warn(e);
const holdMs = overrides.holdMs ?? SEAT_HOLD_SECONDS * 1000;
// v2 rules: first to POINTS_TO_WIN (sim default 5), no time limit unless MATCH_SECONDS is set.
const match = matchConfig(overrides);

const server = await startGameServer({
  port: Number.isFinite(port) ? port : 3001,
  host,
  corsOrigin,
  clientDist,
  holdMs,
  match,
  ...(overrides.bash ? { bash: overrides.bash } : {}),
  log: consoleLogger,
});
consoleLogger.info(`listening on ${host}:${server.port}`, {
  cors: corsOrigin,
  clientDist,
  holdMs,
  pointsToWin: match.pointsToWin,
  matchSeconds: match.matchSeconds ?? 'no time limit',
  bash: overrides.bash ?? 'sim defaults',
});

const urls = host === '0.0.0.0' || host === '::' ? lanUrls(server.port) : [`http://${host}:${server.port}`];
if (urls.length === 0) console.log(`MOBOP server: http://localhost:${server.port} (no LAN IPv4 address found)`);
for (const u of urls) console.log(`MOBOP server: ${u}`);

const shutdown = (): void => {
  consoleLogger.info('shutting down');
  void server.close().then(() => process.exit(0));
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
