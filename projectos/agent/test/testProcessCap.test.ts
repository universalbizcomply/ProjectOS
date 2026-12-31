/**
 * This package's test run uses at most six processes (PROJECTOS-CHECK-CAPACITY1A). The loop runs `npm test` as a required
 * check, so this setting is what keeps that check inside a memory-starved machine. Removing it fails here, not in a slow run.
 */
import { describe, it, expect } from 'vitest';
import config from '../vitest.config.js';

describe('vitest process cap', () => {
  it('runs at most six test processes, and at least one', () => {
    expect(config.test?.pool).toBe('forks');
    expect(config.test?.poolOptions?.forks).toEqual({ maxForks: 6, minForks: 1 });
  });
});
