import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // At most six test processes. vitest's default is about one per logical CPU, which on a memory-starved machine made
    // wall-clock-limit tests miss their limits. The loop's required checks run these suites, so the cap applies there too.
    // The pool is named so that the cap below keeps applying if the tool's default pool ever changes.
    pool: 'forks',
    poolOptions: { forks: { maxForks: 6, minForks: 1 } },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/index.ts'],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
      },
    },
  },
});
