import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    setupFiles: ['tests/setup.js'],
    // Integration tests share one Postgres test database, so run files serially.
    fileParallelism: false,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.js'],
      // Entry points and one-off CLI scripts: they only wire things together and are exercised by hand / in CI smoke tests.
      exclude: ['src/server.js', 'src/seeds/run.js', 'src/db/init-db.js'],
      reporter: ['text', 'text-summary', 'lcov', 'json-summary'],
      // CI fails if coverage drops below these floors.
      thresholds: { statements: 90, lines: 90, functions: 90, branches: 80 },
    },
  },
});
