import { defineConfig } from 'vitest/config';

// Unit and integration tests for the client network layer run in Node (no DOM is installed).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    testTimeout: 20_000,
  },
});
