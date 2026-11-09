import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // Test files run one after another: the lag-compensation integration test measures real socket timing
    // (RTT 100 ms against a 150 ms rewind cap) and is sensitive to CPU contention from parallel files.
    fileParallelism: false,
  },
});
