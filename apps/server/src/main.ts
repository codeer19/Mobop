import { startGameServer } from './game-server.js';
import { consoleLogger } from './deps.js';

const port = Number.parseInt(process.env.PORT ?? '3001', 10);
const corsEnv = process.env.CORS_ORIGIN?.trim();
const corsOrigin = corsEnv ? corsEnv.split(',').map((s) => s.trim()) : '*';

const server = await startGameServer({
  port: Number.isFinite(port) ? port : 3001,
  host: process.env.HOST,
  corsOrigin,
  log: consoleLogger,
});
consoleLogger.info(`listening on :${server.port}`, { cors: corsOrigin });

const shutdown = (): void => {
  consoleLogger.info('shutting down');
  void server.close().then(() => process.exit(0));
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
