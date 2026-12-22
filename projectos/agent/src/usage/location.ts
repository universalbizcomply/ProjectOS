/**
 * Where usage records live: the ProjectOS installation state directory, OUTSIDE every governed checkout.
 *
 *   <installation state>/usage/<project key>/YYYY-MM-DD.jsonl
 *
 * WHY OUTSIDE THE CHECKOUT. A record written inside a governed checkout during a run changes the tree the reviewer and
 * the write-scope backstop judge. Card 8 asks that usage records stay local to the machine, not that they live in the
 * repository, so they sit beside the other installation state (tenant receipt, degraded-mode ledger).
 *
 * THE RESOLVER IS THE EXISTING ONE. `nodeInstallationStateDir()` reads LOCALAPPDATA, XDG_STATE_HOME or HOME. The test
 * suite already points those at a per-run directory (`projectos-suite-home-`), so tests are isolated without a new
 * environment variable.
 *
 * THE PROJECT KEY is the tenant id and the project id, joined. It is built from ids only, never a path: a value that
 * is not a plain identifier is replaced by a short hash of it. A project the tenant registry does not name is keyed
 * `no-tenant`, and a call with no project (research) is keyed `no-project`. Nothing is guessed.
 */
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { nodeInstallationStateDir, nodeProjectosRuntime } from '../nodeRuntimeRoot.js';
import { TENANT_REGISTRY_REL } from '../installation/tenantRegistry.js';
import type { System } from '../system.js';

export const USAGE_SUBDIR = 'usage';
export const NO_TENANT = 'no-tenant';
export const NO_PROJECT = 'no-project';

const PLAIN_ID = /^[A-Za-z0-9._-]{1,64}$/;

/** An identifier as it appears in a file name: itself when it is a plain identifier, else a hash of it. */
export function keyPart(value: string): string {
  return PLAIN_ID.test(value) ? value : `h-${createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 16)}`;
}

/** The folder name for one tenant and one project. */
export function projectKeyOf(tenantId: string | null, projectId: string | null): string {
  const tenant = tenantId === null || tenantId === '' ? NO_TENANT : keyPart(tenantId);
  const project = projectId === null || projectId === '' ? NO_PROJECT : keyPart(projectId);
  return `${tenant}__${project}`;
}

/** The usage root, or null when the platform gives no installation state location. Never guesses one. */
export function usageRootOf(): string | null {
  const state = nodeInstallationStateDir();
  return state === null ? null : join(state, USAGE_SUBDIR);
}

/**
 * The tenant that a project is registered under, read from the working-tree tenant registry with `readText` only (no
 * git spawn), or null when the registry does not name it.
 */
export function tenantOfProject(sys: System, projectId: string): string | null {
  const installRoot = nodeProjectosRuntime().installRoot;
  const text = sys.readText(join(installRoot, TENANT_REGISTRY_REL));
  if (text === null) return null;
  try {
    const parsed = JSON.parse(text) as { projects?: unknown };
    if (!Array.isArray(parsed.projects)) return null;
    for (const entry of parsed.projects as { projectId?: unknown; tenant?: unknown }[]) {
      if (entry.projectId === projectId && typeof entry.tenant === 'string') return entry.tenant;
    }
    return null;
  } catch {
    return null;
  }
}

/** Where one call's records go: the project directory and its key, or null when no installation state location is known. */
export function usageTargetOf(sys: System, projectId: string | null): { readonly dir: string; readonly projectKey: string } | null {
  const root = usageRootOf();
  if (root === null) return null;
  const tenant = projectId === null || projectId === '' ? null : tenantOfProject(sys, projectId);
  const projectKey = projectKeyOf(tenant, projectId);
  return { dir: join(root, projectKey), projectKey };
}

/** The day file inside a project directory. A timestamp that is not an ISO date goes to `undated.jsonl`. */
export function dayFileIn(dir: string, ts: string): string {
  const day = /^\d{4}-\d{2}-\d{2}/.test(ts) ? ts.slice(0, 10) : 'undated';
  return join(dir, `${day}.jsonl`);
}

