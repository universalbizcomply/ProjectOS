/**
 * Governed proof run 18 (PROJECTOS-GOVERNED-PROOF-RUN18).
 *
 * A pure test that pins two existing constants of the plan intake. No product behaviour changes.
 */
import { describe, test, expect } from 'vitest';

import { MIN_OBJECTIVE_CHARS, OBJECTIVES_REL } from '../src/planIntake.js';

describe('governed proof run 18: plan intake constants', () => {
  test('MIN_OBJECTIVE_CHARS is 20', () => {
    expect(MIN_OBJECTIVE_CHARS).toBe(20);
  });

  test("OBJECTIVES_REL is '.projectops/objectives'", () => {
    expect(OBJECTIVES_REL).toBe('.projectops/objectives');
  });
});
