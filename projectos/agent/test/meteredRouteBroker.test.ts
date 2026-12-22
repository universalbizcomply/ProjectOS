/**
 * GK-01 — THE TRUSTED BROKER REFUSES THE METERED ROUTE WHILE ITS LABEL IS NOT POSITIVELY ALLOWED.
 *
 * WHY. Card 4 option A forbids `use-openai-gatekeeper-api`. Before this check the broker still paid for a
 * gatekeeper call from an existing committed receipt, whatever the committed configuration said. The check
 * reads the governed project's committed `.projectops/project-config.json` on the side that spends, and refuses
 * BOTH kinds (gatekeeper and plan-authoring) before any spend reservation or credential use.
 *
 * HOW "NO CREDENTIAL, NO SPEND" IS OBSERVED. The fixture has no committed credential adapter, so a request that
 * clears every gate reaches the credential stage and stops there with an adapter message. A refusal before that
 * stage writes no spend ledger at all. Both are checked. No real credential, vault or network is used.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { nodeSystem } from '../src/system.js';
import { nodeBrokeredTransport, TRANSPORT_BROKER_REL } from '../src/loop/transports/brokeredHttpPort.js';
import { brokerRegistryText, TENANT_REGISTRY_FIXTURE_REL } from './support/tenantWorld.js';
import type { ProjectosRuntime } from '../src/nodeRuntimeRoot.js';

const PROJECT = 'projectos';
const PHASE = 'PROJECTOS-BROKER-FIXTURE1A';
const REF = 'OPENAI_GATEKEEPER_KEY';
const LABEL = 'use-openai-gatekeeper-api';
const REFUSAL = 'does not allow the metered gatekeeper route (use-openai-gatekeeper-api), so no credential is used';
const REAL_CONFIG = resolve(__dirname, '../../../.projectops/project-config.json');
const GATE_REL = `.projectops/gates/${PHASE}.secrets-handling.json`;
const PERMISSION = JSON.stringify({
  schemaVersion: '1.0.0',
  permissionId: 'FIXTURE-PLAN-AUTHORING',
  capability: 'plan-authoring',
  projectId: PROJECT,
  credentialRef: REF,
  grantedBy: 'Owner',
  grantedAt: '2026-08-27T00:00:00+01:00',
  excludesProtectedActions: true,
});
const DIGEST = `sha256:${'c'.repeat(64)}`;
const AUTH_REQUEST = 'PAREQ-meteredroute000001';
const GK_REQUEST = 'GKREQ-meteredroute0000001';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const allowingConfig = (): string =>
  JSON.stringify({ projectId: PROJECT, allowedActions: ['inspect-repository', LABEL], forbiddenActions: ['use-anthropic-api'] });
const forbiddingConfig = (): string =>
  JSON.stringify({ projectId: PROJECT, allowedActions: ['inspect-repository', LABEL], forbiddenActions: ['use-anthropic-api', LABEL] });
const bothConfig = forbiddingConfig;
const notAllowingConfig = (): string =>
  JSON.stringify({ projectId: PROJECT, allowedActions: ['inspect-repository'], forbiddenActions: ['use-anthropic-api'] });

interface World {
  readonly root: string;
  readonly stateDir: string;
  readonly head: string;
}

/**
 * An installation that is also the governed project. `config` is the committed project configuration (null for
 * none); `dirtyConfig` is written after the commit and left uncommitted; `withPermission` commits the authoring
 * permission; the gate receipt is always committed.
 */
function world(opts: { config: string | null; dirtyConfig?: string; withPermission?: boolean }): World {
  const root = mkdtempSync(join(tmpdir(), 'projectos-metered-'));
  const stateDir = mkdtempSync(join(tmpdir(), 'projectos-metered-state-'));
  dirs.push(root, stateDir);
  const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'Test');
  git('config', 'commit.gpgsign', 'false');
  git('remote', 'add', 'origin', 'https://github.com/local/fixture.git');
  const write = (rel: string, text: string) => {
    const abs = join(root, ...rel.split('/'));
    mkdirSync(join(abs, '..'), { recursive: true });
    writeFileSync(abs, text);
  };
  write(TRANSPORT_BROKER_REL, readFileSync(join(process.cwd(), '..', 'security', 'gatekeeper-transport-broker.cjs'), 'utf8'));
  write(
    'projectos/security/installation-project-allowlist.json',
    JSON.stringify({
      schemaVersion: '1.0.0',
      projects: [{ projectId: PROJECT, repository: 'github.com/local/fixture', governedRoot: root.split(String.fromCharCode(92)).join('/') }],
    }),
  );
  write(TENANT_REGISTRY_FIXTURE_REL, brokerRegistryText(PROJECT, root));
  write(GATE_REL, JSON.stringify({ gateName: 'secrets-handling', phaseId: PHASE, ownerChoice: 'APPROVE' }));
  if (opts.withPermission === true) write('.projectops/authority/plan-authoring-permission.json', PERMISSION);
  if (opts.config !== null) write('.projectops/project-config.json', opts.config);
  git('add', '-A');
  git('commit', '-q', '-m', 'fixture');
  const head = git('rev-parse', 'HEAD').trim();
  if (opts.dirtyConfig !== undefined) write('.projectops/project-config.json', opts.dirtyConfig);
  return { root, stateDir, head };
}

const runtimeAt = (root: string): ProjectosRuntime => ({
  installRoot: root.split(String.fromCharCode(92)).join('/'),
  adapterRelPath: 'projectos/credentials/windows-credential-store.ps1',
});

/** The real broker, inside a temporary installation state directory. Returns the broker's answer. */
function post(w: World, kind: 'gatekeeper' | 'plan-authoring'): string {
  const previous = process.env['LOCALAPPDATA'];
  process.env['LOCALAPPDATA'] = w.stateDir;
  try {
    const transport = nodeBrokeredTransport(nodeSystem, runtimeAt(w.root));
    const body =
      kind === 'gatekeeper'
        ? JSON.stringify({
            model: 'gpt-5.6-terra',
            instructions: [
              'You are the ProjectOS governance gatekeeper.',
              `  project: ${PROJECT}`,
              `  phase:   ${PHASE}`,
              `  subject: ${w.head}`,
              '  ask:     security-review',
            ].join('\n'),
            input: [{ role: 'user', content: [{ type: 'input_text', text: `requestId: ${GK_REQUEST}\nrequestDigest: sha256:${'b'.repeat(64)}` }] }],
          })
        : JSON.stringify({
            model: 'gpt-5.6-terra',
            instructions: [
              'You author a PROPOSED plan for one bounded workstream.',
              `  project:    ${PROJECT}`,
              '  repository: github.com/local/fixture',
              `  objective: ${DIGEST}`,
            ].join('\n'),
            input: [{ role: 'user', content: [{ type: 'input_text', text: `requestId: ${AUTH_REQUEST}\nsome objective` }] }],
          });
    const r = transport.post({
      kind,
      governedRoot: w.root,
      projectId: PROJECT,
      credentialRef: REF,
      body,
      requestId: kind === 'gatekeeper' ? GK_REQUEST : AUTH_REQUEST,
      ...(kind === 'gatekeeper'
        ? { phaseId: PHASE, subjectCommit: w.head, ask: 'security-review' }
        : { objectiveDigest: DIGEST }),
    } as Parameters<ReturnType<typeof nodeBrokeredTransport>['post']>[0]);
    return r.kind === 'response' ? r.body : JSON.stringify(r);
  } finally {
    if (previous === undefined) delete process.env['LOCALAPPDATA'];
    else process.env['LOCALAPPDATA'] = previous;
  }
}

/** No spend row was written: the ledger is created only once a call clears every gate before the credential. */
const noSpendRow = (w: World): boolean => !existsSync(join(w.stateDir, 'ProjectOS', 'installation-state', 'gatekeeper-spend.json'));

/** The credential stage was not reached: the fixture's adapter message, and no adapter output, never appears. */
const noCredentialStage = (out: string): boolean => !/adapter is not committed|credential adapter|powershell|vault/i.test(out);

describe('GK-01: the real committed configuration forbids the label, and the broker refuses both kinds', () => {
  const realBytes = readFileSync(REAL_CONFIG, 'utf8');

  it('the real repository configuration forbids the label and does not allow it', () => {
    const cfg = JSON.parse(realBytes) as { allowedActions: string[]; forbiddenActions: string[] };
    expect(cfg.forbiddenActions).toContain(LABEL);
    expect(cfg.allowedActions).not.toContain(LABEL);
  });

  it('a GATEKEEPER request with a valid secrets-handling receipt is refused, with no spend row and no credential use', () => {
    const w = world({ config: realBytes });
    const out = post(w, 'gatekeeper');
    expect(out).toContain(REFUSAL);
    expect(out).toContain('the label is forbidden');
    expect(noSpendRow(w)).toBe(true);
    expect(noCredentialStage(out)).toBe(true);
  });

  it('a PLAN-AUTHORING request with a committed permission is refused, with no spend row and no credential use', () => {
    const w = world({ config: realBytes, withPermission: true });
    const out = post(w, 'plan-authoring');
    expect(out).toContain(REFUSAL);
    expect(noSpendRow(w)).toBe(true);
    expect(noCredentialStage(out)).toBe(true);
  });
});

describe('GK-01: the label must be positively allowed, and never both allowed and forbidden', () => {
  it('the label listed in BOTH lists refuses, for the gatekeeper and for plan-authoring', () => {
    for (const kind of ['gatekeeper', 'plan-authoring'] as const) {
      const w = world({ config: bothConfig(), withPermission: kind === 'plan-authoring' });
      const out = post(w, kind);
      expect(out).toContain(REFUSAL);
      expect(noSpendRow(w)).toBe(true);
    }
  });

  it('a configuration that does not mention the label at all refuses: the label must be allowed, not merely not forbidden', () => {
    for (const kind of ['gatekeeper', 'plan-authoring'] as const) {
      const w = world({ config: notAllowingConfig(), withPermission: kind === 'plan-authoring' });
      const out = post(w, kind);
      expect(out).toContain('the label is not in allowedActions');
      expect(noSpendRow(w)).toBe(true);
    }
  });
});

describe('GK-01: an absent, unreadable or dirty configuration refuses (fail closed)', () => {
  it('no committed configuration at all refuses', () => {
    for (const kind of ['gatekeeper', 'plan-authoring'] as const) {
      const w = world({ config: null, withPermission: kind === 'plan-authoring' });
      const out = post(w, kind);
      expect(out).toContain(REFUSAL);
      expect(out).toContain('absent, uncommitted, dirty or unreadable');
      expect(noSpendRow(w)).toBe(true);
    }
  });

  it('a committed configuration that is not JSON refuses', () => {
    const w = world({ config: '{ not json' });
    const out = post(w, 'gatekeeper');
    expect(out).toContain('is not JSON');
    expect(noSpendRow(w)).toBe(true);
  });

  it('a committed configuration that is a list, not a record, refuses', () => {
    const w = world({ config: '["use-openai-gatekeeper-api"]' });
    expect(post(w, 'gatekeeper')).toContain('is not a record');
  });

  it('a configuration with an uncommitted edit (dirty working copy) refuses, even when the committed copy allows the label', () => {
    const w = world({ config: allowingConfig(), dirtyConfig: notAllowingConfig() });
    const out = post(w, 'gatekeeper');
    expect(out).toContain('absent, uncommitted, dirty or unreadable');
    expect(noSpendRow(w)).toBe(true);
  });

  it('forbiddenActions that is present but not a list refuses, rather than being read as "not forbidden"', () => {
    const w = world({ config: JSON.stringify({ allowedActions: [LABEL], forbiddenActions: 'use-openai-gatekeeper-api' }) });
    expect(post(w, 'gatekeeper')).toContain('forbiddenActions is not a non-empty list of non-empty strings');
  });
});

describe('GK-01: a label allowed and not forbidden is the one case that still proceeds past this check', () => {
  it('the gatekeeper path reaches the credential stage (the fixture has no adapter), so the metered check passed', () => {
    const w = world({ config: allowingConfig() });
    const out = post(w, 'gatekeeper');
    expect(out).not.toContain('metered gatekeeper route');
    expect(out.toLowerCase()).toMatch(/credential|vault|adapter|powershell/);
  });

  it('the plan-authoring path reaches the credential stage the same way', () => {
    const w = world({ config: allowingConfig(), withPermission: true });
    const out = post(w, 'plan-authoring');
    expect(out).not.toContain('metered gatekeeper route');
    expect(out).toContain('credential adapter is not committed');
  });
});

describe("GK-03: each list must be a non-empty array of non-empty strings, in both lists (fail closed)", () => {
  // The label is present and correctly placed in both lists, except for the one malformed list under test.
  const withLists = (allowed: unknown, forbidden: unknown): string =>
    JSON.stringify({ projectId: PROJECT, allowedActions: allowed, forbiddenActions: forbidden });
  const GOOD_ALLOWED = ["inspect-repository", LABEL];
  const GOOD_FORBIDDEN = ["use-anthropic-api"];
  const BAD_SHAPES: Array<[string, unknown]> = [
    ["an empty list", []],
    ["a list that is not an array", "use-openai-gatekeeper-api"],
    ["a non-string entry", ["use-openai-gatekeeper-api", 7]],
    ["an empty-string entry", ["use-openai-gatekeeper-api", ""]],
    ["a null entry", [null, "use-openai-gatekeeper-api"]],
  ];

  for (const [label, bad] of BAD_SHAPES) {
    it(`allowedActions as ${label} refuses, for the gatekeeper and for plan-authoring`, () => {
      for (const kind of ["gatekeeper", "plan-authoring"] as const) {
        const w = world({ config: withLists(bad, GOOD_FORBIDDEN), withPermission: kind === "plan-authoring" });
        const out = post(w, kind);
        expect(out).toContain(REFUSAL);
        expect(out).toContain("allowedActions is not a non-empty list of non-empty strings");
        expect(noSpendRow(w)).toBe(true);
        expect(noCredentialStage(out)).toBe(true);
      }
    });

    it(`forbiddenActions as ${label} refuses, for the gatekeeper and for plan-authoring`, () => {
      for (const kind of ["gatekeeper", "plan-authoring"] as const) {
        const w = world({ config: withLists(GOOD_ALLOWED, bad), withPermission: kind === "plan-authoring" });
        const out = post(w, kind);
        expect(out).toContain(REFUSAL);
        expect(out).toContain("forbiddenActions is not a non-empty list of non-empty strings");
        expect(noSpendRow(w)).toBe(true);
        expect(noCredentialStage(out)).toBe(true);
      }
    });
  }

  it("a missing allowedActions refuses", () => {
    const w = world({ config: JSON.stringify({ projectId: PROJECT, forbiddenActions: GOOD_FORBIDDEN }) });
    expect(post(w, "gatekeeper")).toContain("allowedActions is not a non-empty list of non-empty strings");
    expect(noSpendRow(w)).toBe(true);
  });

  it("a missing forbiddenActions refuses", () => {
    const w = world({ config: JSON.stringify({ projectId: PROJECT, allowedActions: GOOD_ALLOWED }) });
    expect(post(w, "gatekeeper")).toContain("forbiddenActions is not a non-empty list of non-empty strings");
    expect(noSpendRow(w)).toBe(true);
  });

  it("well-formed lists with the label allowed still proceed past the shape check", () => {
    const w = world({ config: withLists(GOOD_ALLOWED, GOOD_FORBIDDEN) });
    const out = post(w, "gatekeeper");
    expect(out).not.toContain("non-empty list");
    expect(out).not.toContain("metered gatekeeper route");
  });
});
