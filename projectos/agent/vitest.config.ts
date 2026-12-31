import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // At most six test processes. vitest's default is about one per logical CPU, which on a memory-starved machine made
    // wall-clock-limit tests miss their limits. The loop's required checks run these suites, so the cap applies there too.
    // The pool is named so that the cap below keeps applying if the tool's default pool ever changes.
    pool: 'forks',
    poolOptions: { forks: { maxForks: 6, minForks: 1 } },
    // Composes the governance engines and the process root, exactly as the CLI entrypoint does.
    // The library refuses to resolve either for itself; see src/governanceEngines.ts.
    setupFiles: ['test/setup.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/index.ts', 'src/system.ts'],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
      },
    },
  },
});
