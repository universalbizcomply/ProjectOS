/**
 * The closure evidence report lists the credited reviews by their source (PR109-01). A self-review is the worker's own claim from
 * the bound findings record; an independent review is credited only from the bound reviewer record. The report must never list
 * the independent reviewer's review under the worker-attested label.
 */
import { describe, it, expect } from 'vitest';
import { closureReportText, splitCreditedReviews } from '../src/commands/closure.js';

const EVIDENCE = { validatorsPass: true, checksPass: true, unresolvedCriticalOrHigh: 0, unresolvedLowFindings: [] };
const SELF = 'Claude self-review';
const INDEPENDENT = 'ECC CODE review';

function lineStartingWith(text: string, prefix: string): string {
  const line = text.split('\n').find((l) => l.startsWith(prefix));
  if (line === undefined) throw new Error(`no report line starts with '${prefix}'`);
  return line;
}

describe('the closure report lists reviews by their source (PR109-01)', () => {
  it('lists one self-review under the worker-attested label and one independent review under the reviewer record label', () => {
    const required = [SELF, INDEPENDENT];
    const split = splitCreditedReviews([SELF, INDEPENDENT]);
    expect(split).toEqual({ selfReviews: [SELF], independentReviews: [INDEPENDENT] });

    const text = closureReportText('PHASE-X', 'abc123', EVIDENCE, [], required, split.selfReviews, split.independentReviews);
    const workerLine = lineStartingWith(text, '- Self-reviews recorded by the worker (worker-attested');
    const reviewerLine = lineStartingWith(text, "- Independent reviews credited from the independent reviewer's record");

    expect(workerLine).toContain(SELF);
    expect(workerLine).not.toContain(INDEPENDENT);
    expect(reviewerLine).toContain(INDEPENDENT);
    expect(reviewerLine).not.toContain(SELF);
    // The independent review is never under the worker-attested label, anywhere in the report.
    expect(text.split('\n').filter((l) => l.includes('worker-attested')).join('\n')).not.toContain(INDEPENDENT);
  });

  it('says none for a source with no credited review', () => {
    const text = closureReportText('PHASE-X', 'abc123', EVIDENCE, [], [INDEPENDENT], [], [INDEPENDENT]);
    expect(lineStartingWith(text, '- Self-reviews recorded by the worker (worker-attested')).toMatch(/: none$/);
    expect(lineStartingWith(text, "- Independent reviews credited from the independent reviewer's record")).toContain(INDEPENDENT);
  });

  it('splits only by the review name: a review that is not a self-review is independent', () => {
    expect(splitCreditedReviews(['Claude self-review', 'worker self review', 'independent review'])).toEqual({
      selfReviews: ['Claude self-review', 'worker self review'],
      independentReviews: ['independent review'],
    });
  });
});
