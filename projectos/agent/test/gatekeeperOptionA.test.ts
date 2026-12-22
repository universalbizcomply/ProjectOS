/**
 * CARD 4 OPTION A — the metered gatekeeper route is withdrawn; the interactive relay is kept.
 *
 * THE OWNER'S APPROVAL, verbatim: "Card 4 — Gatekeeper: Option A. Forbid the metered label, withdraw
 * plan-authoring permission (authored drafting refuses), remove metered gatekeeper role, keep
 * interactive ChatGPT-subscription relay." Relayed on issue #14 comment 7943371226, 22 Dec 2026.
 *
 * WHAT THIS PROVES, AND HOW.
 *   1. A withdrawn plan-authoring permission (committed deletion) refuses with a plain reason, and the
 *      brokered author port makes NO post when that refusal is wired in as its policy.
 *   2. The committed role registry names no metered gatekeeper, `projectos roles` reports none, and
 *      nothing selects the metered transport.
 *   3. The committed project configuration forbids the metered label and no longer allows it, and no
 *      label is both allowed and forbidden.
 *   4. The committed gatekeeper mode stays `interactive`, and the interactive mode still resolves.
 *
 * No network, no provider, no credential. Git fixtures run real `git`; nothing else is spawned.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseRoleRegistry, selectForRole, type KnownRoleSources } from '@projectos/core';
import { checkPlanAuthoringPermission, PLAN_AUTHORING_PERMISSION_REL } from '../src/planAuthoringPermission.js';
import { brokeredAuthorPort, authoringObjectiveDigest, deriveAuthoringRequestId, type AuthorRequest, type BrokeredAuthorDeps } from '../src/planAuthoring.js';
import type { BrokeredCall, BrokeredTransport } from '../src/loop/transports/brokeredHttpPort.js';
import type { HttpResponse } from '../src/loop/transports/openaiResponses.js';
import { resolveGatekeeperMode } from '../src/loop/gatekeeperHandoff.js';
import { roles, ROLE_REGISTRY_REL } from '../src/commands/roles.js';
import { nodeSystem } from '../src/system.js';

const REPO = resolve(__dirname, '../../..');
const COMMITTED_ROLES = join(REPO, '.projectops', 'provider-roles.json');
const CONFIG = join(REPO, '.projectops', 'project-config.json');
const GATEKEEPER = join(REPO, '.projectops', 'gatekeeper.json');
const PROJECT = 'projectos';
const REF = 'OPENAI_GATEKEEPER_KEY';
const METERED_TRANSPORT = 'openai-primary';

const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A governed fixture repo. Files named in `files` are committed; `withdraw` removes the permission and commits that. */
function fixtureRepo(files: Record<string, string>, withdraw = false): string {
  const root = mkdtempSync(join(tmpdir(), 'projectos-optiona-'));
  made.push(root);
  const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'Test');
  git('config', 'commit.gpgsign', 'false');
  for (const [rel, text] of Object.entries(files)) {
    const abs = join(root, ...rel.split('/'));
    mkdirSync(join(abs, '..'), { recursive: true });
    writeFileSync(abs, text);
  }
  git('add', '-A');
  git('commit', '-q', '-m', 'fixture');
  if (withdraw) {
    git('rm', '-q', PLAN_AUTHORING_PERMISSION_REL);
    git('commit', '-q', '-m', 'withdraw plan-authoring permission');
  }
  return root;
}

const PERMISSION = JSON.stringify({
  schemaVersion: '1.0.0',
  permissionId: 'FIXTURE-PLAN-AUTHORING',
  capability: 'plan-authoring',
  projectId: PROJECT,
  credentialRef: REF,
  grantedBy: 'Murad',
  grantedAt: '2026-08-27T15:19:34+01:00',
  excludesProtectedActions: true,
});

const OBJECTIVE = 'Perform one bounded read-only governance proof.';
const DIGEST = authoringObjectiveDigest(OBJECTIVE);
const REQUEST: AuthorRequest = {
  objective: OBJECTIVE,
  projectId: PROJECT,
  repository: 'github.com/local/fixture',
  contextSourcePaths: [],
  objectiveDigest: DIGEST,
  requestId: deriveAuthoringRequestId(PROJECT, DIGEST),
};

/** The real committed known-sources a `projectos roles` run would judge against, for the workers the project authorises. */
const KNOWN: KnownRoleSources = {
  workers: [
    { workerId: 'claude-local', grants: ['Write(.projectops/execution/*.findings.json)'], canImplement: true, canReview: false, canResearch: false },
    { workerId: 'codex-reviewer', grants: [], canImplement: false, canReview: true, canResearch: false },
    { workerId: 'antigravity-seat', grants: [], canImplement: false, canReview: false, canResearch: true },
  ],
  gatekeeperTransportId: METERED_TRANSPORT,
  rateCards: {},
};

describe('Card 4 option A: a withdrawn plan-authoring permission refuses authored drafting', () => {
  it('a permission committed and then withdrawn is refused, with a plain reason, and only git is run', () => {
    const root = fixtureRepo({ '.projectops/authority/plan-authoring-permission.json': PERMISSION }, true);
    const calls: string[] = [];
    const sys = {
      ...nodeSystem,
      exec: (cmd: string, args: readonly string[], opts?: unknown) => {
        calls.push(cmd);
        return nodeSystem.exec(cmd, args, opts as never);
      },
    };
    const decision = checkPlanAuthoringPermission(sys, root, { projectId: PROJECT, credentialRef: REF });
    expect(decision.allowed).toBe(false);
    expect(decision.maxCallsPerProject).toBeNull();
    expect(decision.reasons[0]).toContain('commits no plan-authoring permission');
    expect(decision.reasons.join(' ')).toContain('NON-AUTHORITATIVE');
    expect(calls.every((c) => c === 'git')).toBe(true);
  });

  it('a permission that exists only in the working tree, after withdrawal, still refuses', () => {
    const root = fixtureRepo({ '.projectops/authority/plan-authoring-permission.json': PERMISSION }, true);
    mkdirSync(join(root, '.projectops', 'authority'), { recursive: true });
    writeFileSync(join(root, PLAN_AUTHORING_PERMISSION_REL), PERMISSION);
    expect(checkPlanAuthoringPermission(nodeSystem, root, { projectId: PROJECT, credentialRef: REF }).allowed).toBe(false);
  });

  it('the authored author port makes NO post and admits NO spend once the withdrawn permission is its policy', () => {
    const root = fixtureRepo({ '.projectops/authority/plan-authoring-permission.json': PERMISSION }, true);
    const posts: BrokeredCall[] = [];
    const transport: BrokeredTransport = {
      post(call: BrokeredCall): HttpResponse {
        posts.push(call);
        return { kind: 'response', status: 200, body: '{}' };
      },
    };
    const released: string[] = [];
    const deps: BrokeredAuthorDeps = {
      transport,
      permitted: () => {
        const d = checkPlanAuthoringPermission(nodeSystem, root, { projectId: PROJECT, credentialRef: REF });
        return d.allowed ? { allowed: true, reasons: [] } : { allowed: false, reasons: d.reasons };
      },
      releaseUndispatched: (id) => released.push(id),
      admitSpend: () => {
        throw new Error('spend must not be admitted when the permission has been withdrawn');
      },
    };
    const outcome = brokeredAuthorPort(
      { model: 'gpt-5.6-terra', credentialRef: REF, projectId: PROJECT, governedRoot: root },
      deps,
    ).author(REQUEST);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.code).toBe('AUTHOR_UNAVAILABLE');
    expect(outcome.detail).toContain('commits no plan-authoring permission');
    expect(posts).toHaveLength(0);
    expect(released).toEqual([REQUEST.requestId]);
  });

  it('the control: the same fixture WITHOUT withdrawal is permitted, so the refusal above is the withdrawal', () => {
    const root = fixtureRepo({ '.projectops/authority/plan-authoring-permission.json': PERMISSION });
    expect(checkPlanAuthoringPermission(nodeSystem, root, { projectId: PROJECT, credentialRef: REF }).allowed).toBe(true);
  });

  it('the withdrawn permission is not in the working tree of this checkout', () => {
    expect(existsSync(join(REPO, PLAN_AUTHORING_PERMISSION_REL))).toBe(false);
  });
});

describe('Card 4 option A: the metered gatekeeper role is removed and nothing routes to it', () => {
  it('the committed registry parses against the real sources and names no gatekeeper role', () => {
    const parsed = parseRoleRegistry(readFileSync(COMMITTED_ROLES, 'utf8'), KNOWN);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.registry.roles.map((r) => r.role)).toEqual(['implementer', 'reviewer', 'researcher']);
    expect(selectForRole(parsed.registry, 'gatekeeper')).toBeNull();
  });

  it('no committed role names the metered transport, and no role is metered', () => {
    const parsed = parseRoleRegistry(readFileSync(COMMITTED_ROLES, 'utf8'), KNOWN);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    for (const entry of parsed.registry.roles) {
      expect(entry.transportId).toBeUndefined();
      expect(entry.cost.class).toBe('unmetered');
    }
    expect(readFileSync(COMMITTED_ROLES, 'utf8')).not.toContain(METERED_TRANSPORT);
  });

  it('`projectos roles` reports the gatekeeper as not assigned and never names the metered route', () => {
    const root = fixtureRepo({ [ROLE_REGISTRY_REL]: readFileSync(COMMITTED_ROLES, 'utf8') });
    const r = roles({ sys: nodeSystem, root }, {}, [], () => ({ ok: true, known: KNOWN, lines: [] }));
    const text = r.lines.join('\n');
    expect(r.code).toBe(0);
    expect(text).toContain('gatekeeper: not assigned');
    expect(text).toContain('implementer: worker claude-local');
    expect(text).not.toContain(METERED_TRANSPORT);
    // The report prints a metered cost as "metered, model <name>" and a gatekeeper route as "gatekeeper route <id>".
    expect(text).not.toMatch(/metered, model/);
    expect(text).not.toContain('gatekeeper route');
  });
});

describe('Card 4 option A: the committed configuration forbids the metered label and allows none of it', () => {
  const config = JSON.parse(readFileSync(CONFIG, 'utf8')) as { allowedActions: string[]; forbiddenActions: string[] };

  it('the metered gatekeeper label is forbidden and is not allowed', () => {
    expect(config.forbiddenActions).toContain('use-openai-gatekeeper-api');
    expect(config.allowedActions).not.toContain('use-openai-gatekeeper-api');
  });

  it('no label is both allowed and forbidden in the committed configuration', () => {
    const both = config.allowedActions.filter((a) => config.forbiddenActions.includes(a));
    expect(both).toEqual([]);
  });

  it('the existing forbidden labels are all still forbidden', () => {
    for (const label of ['use-anthropic-api', 'force-push', 'production-deploy', 'payment-or-live-charge']) {
      expect(config.forbiddenActions).toContain(label);
    }
  });
});

describe('Card 4 option A: the interactive ChatGPT-subscription relay is kept', () => {
  it('the committed gatekeeper mode is interactive', () => {
    const gk = JSON.parse(readFileSync(GATEKEEPER, 'utf8')) as { mode: string };
    expect(gk.mode).toBe('interactive');
  });

  it('the committed interactive mode still resolves, with source committed, from a real committed copy', () => {
    const root = fixtureRepo({ '.projectops/gatekeeper.json': readFileSync(GATEKEEPER, 'utf8') });
    expect(resolveGatekeeperMode(nodeSystem, root)).toEqual({ ok: true, mode: 'interactive', source: 'committed' });
  });
});
