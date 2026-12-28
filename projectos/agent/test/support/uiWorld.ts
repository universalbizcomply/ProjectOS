/**
 * Shared fixtures for the decision-inbox page (`projectos ui serve`). Everything is GENUINE, never a look-alike:
 *
 *   * cards go through the store's own creation path (`submitCard`) into a real temporary git checkout;
 *   * the installation is a real temporary git repository holding the committed tenant and action registries, with the
 *     real owner-receipt writer (`writeTenantReceipt`) and the real admission line, so the page's receipt check is the
 *     one production runs;
 *   * the project's own files are the real project-config shape, and origin is a real git remote.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inbox as core } from '@projectos/core';
import { nodeSystem } from '../../src/system.js';
import { submitCard } from '../../src/inboxStore.js';
import { TENANT_CHANGE_RECORDS_FILENAME, writeTenantReceipt, TENANT_REGISTRY_REL, ACTION_REGISTRY_REL, tenantReceiptPath } from '../../src/installation/tenantRegistry.js';
import type { CommandContext } from '../../src/context.js';

export const TENANT = 'owner-personal';
export const PROJECT = 'projectos';
/** The fixed "now" the tests read the page at. */
export const NOW = '2026-12-27T10:00:00Z';
export const REPOSITORY = 'github.com/universalbizcomply/ProjectOS';
export const ORIGIN_URL = 'https://github.com/universalbizcomply/ProjectOS.git';

/** The agent package's own folder, and the worktree it sits in (the committed registries are read from there). */
const AGENT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const REPO = resolve(AGENT, '..', '..');

const made: string[] = [];
export function scratch(label: string): string {
  const d = mkdtempSync(join(tmpdir(), `ui1-${label}-`));
  made.push(d);
  return d;
}
export function cleanupScratch(): void {
  // Windows holds a browser profile for a moment after its process ends, so a removal is retried before it is given up.
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
}

const IDENTITY = ['-c', 'user.name=test', '-c', 'user.email=test@test.invalid'];

export function git(root: string, args: readonly string[]): string {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/** The real path of a folder, with forward slashes: the form the registry names a folder in. */
export function canonicalPath(p: string): string {
  return realpathSync.native(p).split('\\').join('/');
}

/** A temporary checkout: a real git repository with one commit and nothing else. */
export function makeCheckout(): string {
  const root = scratch('checkout');
  git(root, ['init', '-q']);
  git(root, [...IDENTITY, 'commit', '-q', '--allow-empty', '-m', 'init']);
  return root;
}

export function commitInbox(root: string): void {
  git(root, ['add', '-A', '.projectops/inbox']);
  git(root, [...IDENTITY, 'commit', '-q', '--no-verify', '-m', 'inbox records']);
}

export interface CardSpec {
  readonly id: string;
  readonly what: string;
  readonly why?: string;
  readonly category: 'money' | 'client' | 'internal';
  readonly amountPence?: number;
  readonly reversible?: boolean;
  readonly createdAt: string;
  readonly expiresAt?: string;
  readonly body?: string;
}

/** Create one card through the store's own creation path. Throws if the store refuses it (a fixture bug). */
export function seedCard(root: string, spec: CardSpec): void {
  const money = spec.category === 'money';
  const amount = spec.amountPence ?? 0;
  const payload: core.ExactPayload = money
    ? { type: 'payment', amountPence: amount, payeeDisplay: 'Acme Supplies Ltd' }
    : spec.category === 'client'
      ? { type: 'message', channel: 'email', recipientDisplay: 'Sam Lee', body: spec.body ?? 'Hello Sam, the delivery is on Monday.' }
      : { type: 'change', summary: 'Update the project notes file' };
  const input: core.CreateCardInput = {
    id: spec.id,
    tenantId: TENANT,
    project: PROJECT,
    employee: 'fixture',
    category: spec.category,
    kind: money ? 'payment' : spec.category === 'client' ? 'client-message' : 'internal-change',
    what: spec.what,
    why: spec.why ?? 'It was asked for in the plan.',
    cost: { amountPence: money ? amount : 0, display: money ? core.formatPounds(amount) : 'no cost' },
    risk: 'low',
    reversible: spec.reversible ?? true,
    exactPayload: payload,
    sourceRef: { evidenceRefs: [] },
    createdAt: spec.createdAt,
    ...(spec.expiresAt === undefined ? {} : { expiresAt: spec.expiresAt }),
  };
  const made = submitCard(nodeSystem, root, input, 'ui-fixture');
  if (!made.ok) throw new Error(`fixture card ${spec.id} was refused by the store: ${made.error}`);
}

/** The standard three cards: a payment, an irreversible client message and a lapsed internal card. */
export const STANDARD_CARDS: readonly CardSpec[] = [
  { id: 'card_aaaaaa1', what: 'Pay the supplier invoice', category: 'money', amountPence: 24000, createdAt: '2026-12-27T08:00:00Z', expiresAt: '2027-01-10T00:00:00Z' },
  { id: 'card_bbbbbb2', what: 'Reply to a client about the delay', category: 'client', reversible: false, createdAt: '2026-12-27T09:00:00Z', expiresAt: '2027-01-10T00:00:00Z' },
  { id: 'card_cccccc3', what: 'Update the project notes', category: 'internal', createdAt: '2026-12-01T00:00:00Z', expiresAt: '2026-12-02T00:00:00Z' },
];

/** A checkout with the standard genuine records, committed. */
export function checkoutWithCards(): string {
  const root = makeCheckout();
  for (const spec of STANDARD_CARDS) seedCard(root, spec);
  commitInbox(root);
  return root;
}

/**
 * A project config: the real committed ProjectOS project-config (every required field, validated by the real parser), with
 * the identity, the path and the plan memory set for the fixture.
 */
export function writeProjectConfig(root: string, projectId: string, planMemory: { readonly currentStatePath?: string | null } | 'none' = { currentStatePath: '.projectops/current-state.json' }): void {
  const cfg = JSON.parse(readFileSync(join(REPO, '.projectops', 'project-config.json'), 'utf8')) as Record<string, unknown>;
  cfg['projectId'] = projectId;
  cfg['repo'] = REPOSITORY;
  cfg['localPath'] = root;
  if (planMemory === 'none') delete cfg['planMemory'];
  else {
    cfg['planMemory'] = {
      planPath: '.projectops/plan.json',
      ...(planMemory.currentStatePath === null || planMemory.currentStatePath === undefined ? {} : { currentStatePath: planMemory.currentStatePath }),
    };
  }
  mkdirSync(join(root, '.projectops'), { recursive: true });
  writeFileSync(join(root, '.projectops', 'project-config.json'), `${JSON.stringify(cfg, null, 2)}\n`);
}

/** A checkout for the project, with its origin set to the registered repository. */
export function makeProjectCheckout(projectId: string = PROJECT, planMemory?: { readonly currentStatePath?: string | null } | 'none'): string {
  const root = makeCheckout();
  writeProjectConfig(root, projectId, planMemory);
  git(root, ['remote', 'add', 'origin', ORIGIN_URL]);
  return root;
}

export interface RegisteredProject {
  readonly projectId: string;
  readonly tenant: string;
  readonly governedRoot: string;
  readonly repository?: string;
}

export interface Installation {
  /** The installation repository: holds the committed registries. */
  readonly root: string;
  /** The installation state folder: holds the owner receipt and the admission lines. */
  readonly stateDir: string;
  /** The committed tenant registry's blob, at HEAD. */
  readonly blob: string;
}

/** A real installation repository: the production registries, with the projects replaced by the given ones. */
export function makeInstallation(projects: readonly RegisteredProject[]): Installation {
  const root = scratch('install');
  const stateDir = scratch('state');
  git(root, ['init', '-q']);
  mkdirSync(join(root, 'projectos', 'security'), { recursive: true });
  const real = JSON.parse(readFileSync(join(REPO, TENANT_REGISTRY_REL), 'utf8')) as Record<string, unknown>;
  const registry = {
    ...real,
    projects: projects.map((p) => ({
      projectId: p.projectId,
      repository: p.repository ?? REPOSITORY,
      governedRoot: p.governedRoot,
      tenant: p.tenant,
      domain: 'develop',
      note: 'fixture',
    })),
  };
  writeFileSync(join(root, TENANT_REGISTRY_REL), `${JSON.stringify(registry, null, 2)}\n`);
  copyFileSync(join(REPO, ACTION_REGISTRY_REL), join(root, ACTION_REGISTRY_REL));
  git(root, ['add', '-A']);
  git(root, [...IDENTITY, 'commit', '-q', '-m', 'registries']);
  const blob = git(root, ['rev-parse', `HEAD:./${TENANT_REGISTRY_REL}`]).trim();
  return { root, stateDir, blob };
}

/**
 * Confirm the installation's registry the way the owner does: the real receipt writer, then the admission line the door
 * records. Without both, the page must refuse the registry.
 */
export function confirmInstallation(inst: Installation, envelopeId = 'env_fixturereceipt'): void {
  const at = NOW;
  if (!writeTenantReceipt(nodeSystem, inst.stateDir, inst.blob, at, envelopeId)) throw new Error('fixture receipt was not written');
  const line = {
    stage: 'admission',
    outcome: 'allowed',
    envelope: { action: 'tenant-registry-change', envelopeId, subjectHash: inst.blob },
  };
  appendFileSync(join(inst.stateDir, TENANT_CHANGE_RECORDS_FILENAME), `${JSON.stringify(line)}\n`);
}

/** The command context the real entrypoint builds, with the installation and the state folder injected for the test. */
export function ctxFor(root: string, inst: Installation, sys: CommandContext['sys'] = nodeSystem): CommandContext {
  return { sys, root, tenantInstallRoot: inst.root, platformStopStateDir: inst.stateDir } as unknown as CommandContext;
}

/** A System whose clock is the fixed NOW, and which is otherwise the real one. */
export const fixedClock = (base: CommandContext['sys'] = nodeSystem): CommandContext['sys'] => ({ ...base, now: () => NOW });

/** A digest of every file under a folder, names and bytes, recursively. Used to prove that nothing changed. */
export function treeDigest(dir: string): string {
  const h = createHash('sha256');
  const walk = (d: string): void => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      const st = statSync(p);
      h.update(`${p.slice(dir.length)}|${st.isDirectory() ? 'd' : 'f'}|`);
      if (st.isDirectory()) walk(p);
      else h.update(readFileSync(p));
    }
  };
  walk(dir);
  return h.digest('hex');
}

/** A digest of one file's bytes, or null when it does not exist. */
export function fileDigest(path: string): string | null {
  try {
    return createHash('sha256').update(readFileSync(path)).digest('hex');
  } catch {
    return null;
  }
}

export function receiptPathOf(inst: Installation): string {
  return tenantReceiptPath(inst.stateDir);
}

export function removeAll(): void {
  cleanupScratch();
}

export const AGENT_ROOT = AGENT;
