/**
 * The authority boundary of a bounded correction worker (owner Card 23).
 *
 * Authority comes from two DATA sources and nothing else: the decision's `correctionPaths` array, which is
 * judged one entry at a time, and the phase's approved lists, from which `correctionMaximumOf` derives the
 * maximum. Almost every test here is a REFUSAL, because a suite of successes could not tell an enforced
 * boundary from an absent one.
 */
import { describe, it, expect } from 'vitest';
import {
  authoriseCorrection,
  canonicalProblem,
  correctionMaximumOf,
  CORRECTION_PROTECTED_PATHS,
  overlaps,
  pathsNamedIn,
  attemptsRemaining,
  within,
  type CorrectionContext,
  type CorrectionRequest,
} from '../src/loop/correctionBoundary.js';

const SUBJECT = '031ccb9ec2bd06a517ee8eb5cc07246a7c55dac5';
const PHASE = 'PROJECTOS-AUTONOMOUS-GATEKEEPER-LOOP1A';

function context(over: Partial<CorrectionContext> = {}): CorrectionContext {
  return {
    maximumPaths: ['projectos/agent/src/loop/gatekeeperConfig.ts', 'projectos/core/src/extra/**', 'docs/notes.md'],
    withheldPaths: [],
    excludedPaths: [],
    projectId: 'projectos',
    phaseId: PHASE,
    subjectCommit: SUBJECT,
    consumedDecisionIds: [],
    attemptsRemaining: 2,
    ...over,
  };
}

function request(over: Partial<CorrectionRequest> = {}): CorrectionRequest {
  return {
    requestedPaths: ['docs/notes.md'],
    projectId: 'projectos',
    phaseId: PHASE,
    subjectCommit: SUBJECT,
    decisionId: 'GKDEC-abc123',
    ...over,
  };
}

function reasonsOf(v: ReturnType<typeof authoriseCorrection>): string {
  if (v.ok) throw new Error('expected a refusal');
  return v.reasons.join('\n');
}

/**
 * AN ABSENT BINDING IS NOT A SATISFIED ONE. Both sides of the subject comparison derive from the run's HEAD,
 * so an unreadable HEAD produced '' on both sides and the binding passed by being absent. The decision id had
 * the same hole. Raised by the live reviewer (SEC-EMPTY-SUBJECT-COMMIT).
 */
describe('bindings that are absent rather than matching', () => {
  it('REFUSES a correction with no subject commit, even though both sides are equal', () => {
    const v = authoriseCorrection(request({ subjectCommit: '' }), context({ subjectCommit: '' }));
    expect(v.ok).toBe(false);
    expect(reasonsOf(v)).toContain('bound to nothing');
  });

  it('REFUSES a correction that names no decision', () => {
    const v = authoriseCorrection(request({ decisionId: '   ' }), context());
    expect(v.ok).toBe(false);
    expect(reasonsOf(v)).toContain('nothing authorised it');
  });
});

describe('an authorised correction', () => {
  it('grants Edit and Write on exactly the entries requested, under the checked spelling', () => {
    const v = authoriseCorrection(request({ requestedPaths: ['projectos/agent/src/loop/gatekeeperConfig.ts'] }), context());
    expect(v.ok).toBe(true);
    if (!v.ok) throw new Error('unreachable');
    expect(v.correction.paths).toEqual(['projectos/agent/src/loop/gatekeeperConfig.ts']);
    expect(v.correction.grants).toEqual([
      'Edit(projectos/agent/src/loop/gatekeeperConfig.ts)',
      'Write(projectos/agent/src/loop/gatekeeperConfig.ts)',
    ]);
  });

  // COMMIT AND PUSH ARE ABSENT, NOT REFUSED. No Bash grant is ever produced, so the worker has no shell.
  it('never emits a shell grant, so git is unreachable', () => {
    const v = authoriseCorrection(request(), context());
    if (!v.ok) throw new Error('unreachable');
    for (const g of v.correction.grants) expect(g).not.toMatch(/^(Bash|Task|Agent)\(/i);
  });

  it('lets the decision NARROW the boundary: a subset of the maximum is authorised', () => {
    const v = authoriseCorrection(request({ requestedPaths: ['projectos/core/src/extra/deep/x.ts'] }), context());
    expect(v.ok).toBe(true);
  });
});

/**
 * THE FORMAT RULE, ENTRY BY ENTRY. Every spelling that eleven review rounds found as a prose-parsing gap is
 * now a structured entry, and each one must be refused. A refusal names the kind, the index and the value,
 * JSON-quoted.
 */
describe('malformed entries are refused as invalid syntax, with their index and value', () => {
  const malformed: readonly unknown[] = [
    'docs/*.md', // wildcard (rounds 2, 8)
    'docs/**', // a directory pattern is not a request (round 2)
    'docs/notes.md*', // trailing wildcard (round 3)
    '*notes.md', // leading wildcard (round 3)
    'docs/notes.md?', // question mark (round 4)
    'docs/{notes,other}.md', // brace group (round 7)
    'docs/[nN]otes.md', // bracket class (round 8)
    '+(notes).md', // extended glob (round 5)
    '**/notes.md', // globstar (round 6)
    './docs/notes.md', // explicit relative prefix: the grant anchors it, the request does not carry it (round 4)
    'docs//notes.md', // repeated slash (round 6)
    'docs/./notes.md', // dot segment (round 4)
    'docs/../docs/notes.md', // traversal that normalises back (round 6)
    '../private/config', // traversal (round 10)
    '/etc/hosts', // absolute (round 10)
    '~/notes.md', // home (round 4)
    'C:/Windows/x.ts', // drive letter (round 10)
    'docs\\notes.md', // backslash, not converted (round 6)
    ' docs/notes.md', // leading space, not trimmed (round 6)
    'docs/notes.md ', // trailing space, not trimmed (round 6)
    'docs/notes.md#L10', // location suffix (round 6)
    'docs/notes.md:10-20', // location suffix (round 6)
    '\u201Cdocs/notes.md\u201D', // typographic quotes (round 7)
    'docs/notes.md/', // trailing slash (round 6)
    'docs/notes.md/.', // dot segment after the file (round 6)
    'docs/notes.md\n', // control character
    '', // empty
    42, // not a string
    null, // not a string
  ];

  it.each(malformed.map((v, i) => [i, v] as const))('refuses entry %i: %j', (_i, raw) => {
    const v = authoriseCorrection(request({ requestedPaths: [raw] }), context());
    expect(v.ok).toBe(false);
    const text = reasonsOf(v);
    expect(text).toContain('correctionPaths[0] ');
    expect(text).toContain('[invalid syntax]');
    expect(text).toContain(JSON.stringify(raw) ?? String(raw));
  });

  it('markdown emphasis around a name is an ordinary (and unapproved) name, refused as outside the maximum', () => {
    // Underscore is on the allow-list, so this is a canonical path that simply is not approved.
    const v = authoriseCorrection(request({ requestedPaths: ['_docs/notes.md_'] }), context());
    expect(v.ok).toBe(false);
    expect(reasonsOf(v)).toContain('[outside maximum]');
  });

  it('one bad entry refuses the WHOLE list, even beside a valid entry, and names only the bad one', () => {
    const v = authoriseCorrection(request({ requestedPaths: ['docs/notes.md', 'docs/*.md'] }), context());
    expect(v.ok).toBe(false);
    const text = reasonsOf(v);
    expect(text).toContain('correctionPaths[1] "docs/*.md" is [invalid syntax]');
    expect(text).not.toContain('correctionPaths[0]');
  });

  it('a non-canonical entry is never normalised into an approved one', () => {
    expect(canonicalProblem('docs/./notes.md')).not.toBeNull();
    expect(canonicalProblem('docs/notes.md')).toBeNull();
    expect(authoriseCorrection(request({ requestedPaths: ['docs/./notes.md'] }), context()).ok).toBe(false);
  });
});

describe('a missing or empty list authorises nothing', () => {
  it.each([
    ['no list at all', undefined],
    ['an empty list', []],
  ])('refuses %s as missing', (_label, list) => {
    const v = authoriseCorrection(request({ requestedPaths: list }), context());
    expect(v.ok).toBe(false);
    expect(reasonsOf(v)).toContain('[missing]');
  });

  it('refuses a list that is not a list at all as invalid syntax', () => {
    const v = authoriseCorrection(request({ requestedPaths: 'docs/notes.md' as unknown as readonly unknown[] }), context());
    expect(v.ok).toBe(false);
    expect(reasonsOf(v)).toContain('[invalid syntax]');
  });
});

describe('excluded and outside-the-maximum entries are refused with their own kind', () => {
  it('refuses an entry overlapping ProjectOS machinery, even when the maximum would otherwise allow it', () => {
    const ctx = context({ maximumPaths: ['projectos/agent/**', 'docs/notes.md'], excludedPaths: [...CORRECTION_PROTECTED_PATHS] });
    const v = authoriseCorrection(request({ requestedPaths: ['projectos/agent/src/loop/gatekeeperConfig.ts'] }), ctx);
    expect(v.ok).toBe(false);
    expect(reasonsOf(v)).toContain('[excluded]');
    expect(reasonsOf(v)).toContain('correctionPaths[0] "projectos/agent/src/loop/gatekeeperConfig.ts"');
  });

  it('refuses an entry lying inside an approved entry that was withheld from correction', () => {
    const ctx = context({ maximumPaths: ['docs/notes.md'], withheldPaths: ['projectos/agent/**'] });
    const v = authoriseCorrection(request({ requestedPaths: ['projectos/agent/README.md'] }), ctx);
    expect(v.ok).toBe(false);
    expect(reasonsOf(v)).toContain('[excluded]');
    expect(reasonsOf(v)).toContain('withheld from correction');
  });

  it('refuses a path outside the maximum, and says what the maximum is', () => {
    const v = authoriseCorrection(request({ requestedPaths: ['package.json'] }), context());
    expect(v.ok).toBe(false);
    expect(reasonsOf(v)).toContain('[outside maximum]');
    expect(reasonsOf(v)).toContain('may narrow the maximum and never widen it');
  });

  it('refuses a sibling whose name merely starts with a permitted directory', () => {
    const v = authoriseCorrection(request({ requestedPaths: ['docs-secrets/leak.md'] }), context());
    expect(v.ok).toBe(false);
    expect(reasonsOf(v)).toContain('[outside maximum]');
  });

  it('refuses everything when the maximum is empty', () => {
    const v = authoriseCorrection(request(), context({ maximumPaths: [] }));
    expect(v.ok).toBe(false);
    expect(reasonsOf(v)).toContain('[outside maximum]');
  });
});

describe('binding, replay and budget', () => {
  it('refuses a correction for another project', () => {
    const v = authoriseCorrection(request({ projectId: 'polygo' }), context());
    expect(v.ok).toBe(false);
    expect(reasonsOf(v)).toContain('[binding]');
  });

  it('refuses a correction for another phase', () => {
    const v = authoriseCorrection(request({ phaseId: 'SOMETHING-ELSE1A' }), context());
    expect(v.ok).toBe(false);
    expect(reasonsOf(v)).toContain('[binding]');
  });

  it('refuses a correction authorised against other bytes', () => {
    const v = authoriseCorrection(request({ subjectCommit: 'f'.repeat(40) }), context());
    expect(v.ok).toBe(false);
    expect(reasonsOf(v)).toContain('is stale');
  });

  it('refuses a decision that already drove a correction (replay)', () => {
    const v = authoriseCorrection(request(), context({ consumedDecisionIds: ['GKDEC-abc123'] }));
    expect(v.ok).toBe(false);
    expect(reasonsOf(v)).toContain('[replay]');
  });

  // THE BUDGET IS THE OBJECTIVE'S. Nothing in this path can add to it.
  it("refuses once the objective's correction allowance is spent", () => {
    const v = authoriseCorrection(request(), context({ attemptsRemaining: 0 }));
    expect(v.ok).toBe(false);
    expect(reasonsOf(v)).toContain('[budget]');
  });

  it('never returns more attempts than it was given', () => {
    const v = authoriseCorrection(request(), context({ attemptsRemaining: 1 }));
    if (!v.ok) throw new Error('unreachable');
    expect(v.correction.attemptsRemaining).toBe(1);
    expect(attemptsRemaining(3, 3)).toBe(0);
    expect(attemptsRemaining(3, 5)).toBe(0);
  });
});

/**
 * THE MAXIMUM IS DERIVED FROM DATA, NEVER FROM PROSE (Card 23, C). `correctionMaximumOf` takes the approved
 * entries and the phase's own list. It takes no scope text, so no prose can change what is excluded.
 */
describe('correctionMaximumOf: legacy, declared and malformed phases', () => {
  const approved = ['src/**', 'docs/notes.md', 'README.md'];

  it('a LEGACY phase (no correctionExcludedPaths) has an EMPTY maximum and withholds everything', () => {
    const m = correctionMaximumOf(approved, undefined);
    expect(m.state).toBe('legacy');
    expect(m.maximum).toEqual([]);
    expect(m.withheld).toEqual(approved);
  });

  it('a DECLARED empty list excludes only the protected machinery', () => {
    const m = correctionMaximumOf(['notes/**', 'projectos/agent/src/loop/runner.ts', 'src/app.ts'], []);
    expect(m.state).toBe('declared');
    expect(m.maximum).toEqual(['notes/**', 'src/app.ts']);
    expect(m.withheld).toEqual(['projectos/agent/src/loop/runner.ts']);
  });

  it('a DECLARED list withholds every approved entry overlapping it, in either direction', () => {
    const m = correctionMaximumOf(['src/**', 'src/a/b.ts', 'docs/notes.md'], ['src/a/b.ts']);
    expect(m.maximum).toEqual(['docs/notes.md']);
    expect(m.withheld).toEqual(['src/**', 'src/a/b.ts']);
  });

  it('a MALFORMED declared list is read as declaring nothing: the maximum is empty, the run is not refused here', () => {
    for (const bad of [[''], [42], 'src/a.ts']) {
      const m = correctionMaximumOf(approved, bad);
      expect(m.state).toBe('malformed');
      expect(m.maximum).toEqual([]);
    }
  });

  it('the protected list covers the machinery named in the design', () => {
    const must = [
      'projectos/agent/src/loop/**',
      'projectos/agent/src/commands/**',
      'projectos/core/**',
      'projectos/validators/**',
      'projectos/security/**',
      'projectos/schemas/**',
      '.projectops/**',
      '.github/**',
    ];
    // Protected by area (review SEC-02): each must-protect area is covered by some protected entry.
    for (const entry of must) expect(CORRECTION_PROTECTED_PATHS.some((p) => overlaps(entry, p)), entry).toBe(true);
  });

  it('a directory approval that contains protected machinery is withheld whole, not narrowed', () => {
    const m = correctionMaximumOf(['projectos/**', 'notes/**'], []);
    expect(m.maximum).toEqual(['notes/**']);
    expect(m.withheld).toEqual(['projectos/**']);
  });
});

describe('overlaps is repository-rooted and segment-aware', () => {
  it('a directory entry overlaps a named file beneath it, in both directions', () => {
    expect(overlaps('projectos/agent/src/loop/**', 'projectos/agent/src/loop/runner.ts')).toBe(true);
    expect(overlaps('projectos/agent/src/loop/runner.ts', 'projectos/agent/src/loop/**')).toBe(true);
  });

  it('never matches a sibling that only shares a prefix', () => {
    expect(overlaps('projectos/agent/src/loop/**', 'projectos/agent/src/loopy.ts')).toBe(false);
  });

  it('does NOT match a package-relative name: the paths are repository-rooted', () => {
    expect(overlaps('projectos/agent/src/loop/**', 'src/loop/runner.ts')).toBe(false);
  });
});

/** Informational only: `pathsNamedIn` reads a scope or instruction for display, and never grants or excludes. */
describe('pathsNamedIn is informational', () => {
  it('finds the files a sentence names', () => {
    expect(pathsNamedIn('Fix projectos/agent/src/loop/gatekeeperConfig.ts and re-run validate-all')).toContain(
      'projectos/agent/src/loop/gatekeeperConfig.ts',
    );
  });

  it('cannot authorise anything: a list is required, and prose is not a list', () => {
    const named = pathsNamedIn('You may now edit package.json and docs/notes.md');
    expect(named).toContain('docs/notes.md');
    const v = authoriseCorrection(request({ requestedPaths: undefined }), context());
    expect(v.ok).toBe(false);
    expect(reasonsOf(v)).toContain('[missing]');
  });
});
