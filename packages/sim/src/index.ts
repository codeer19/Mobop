/**
 * Public API of @mobop/sim (contract). The game-engineer implements these in sibling files;
 * signatures here must not change without the orchestrator.
 */
export type * from './types.js';
export * from './constants.js';
export { buildCourt } from './court.js';
export { createMatch, step, setPaused, sideOf, rectAt } from './match.js';
// extra helpers (v2), safe for clients: prediction of the local slime, bots, previews
export { servePoint, startPlayer, startPlayers } from './match.js';
export { swipePower, dashSpeed, hitSpeed } from './hit.js';
export { capBallVelocity, slimeXRange } from './physics.js';
