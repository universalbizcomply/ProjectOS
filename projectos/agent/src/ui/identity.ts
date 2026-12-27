/**
 * WHAT THIS CHECKOUT IS, for the page (UI-1 item B1, invariants 5, 6, 8). The same derivation the context manager and the
 * decide path use (`bindCheckout`, `declaredProjectId`, `readInstallationRegistries`), run through the page's own narrowed
 * Systems, never the raw one:
 *
 *   * the installation's committed registries are read ONCE per gather, through a System narrowed to the installation
 *     folder (git only, hardened, bounded);
 *   * the installation's OWNER RECEIPT is checked for exactly that registry blob (`receiptRefusal`). An unconfirmed
 *     registry is a refusal: the page shows no identity, no inbox and no project list. The page never writes a receipt
 *     and never mints an admission;
 *   * the checkout's own project file is read through the checkout's narrowed System; the checkout is then bound against
 *     the registries, with its origin and worktree listing read through the same System, limited to the folders named here;
 *   * the tenant and the project are validated as ids before anything is read with them.
 *
 * Nothing here takes a value from a request. The checkout and the installation come from the process, as the CLI already
 * takes them.
 */
import { join } from 'node:path';
import { isProjectId, isTenantId, registeredRootOf } from '@projectos/core';
import { bindCheckout, declaredProjectId, readInstallationRegistries, type InstallationRegistries } from '../governedContext.js';
import { canonicalCheckoutRoot, receiptRefusal, type TenantSource } from '../installation/tenantRegistry.js';
import type { System } from '../system.js';
import { Budget, folderState, gitShapeRefusal, uiSystem, type NarrowedSystem } from './narrow.js';
import { inertPlain } from './text.js';

export interface IdentityInput {
  /** The raw System. It is used only through the narrowed Systems built below and for read-only folder checks. */
  readonly sys: System;
  /** The checkout this page is served for. Never taken from a request. */
  readonly root: string;
  /** The installation folder that holds the committed registries, and the state folder that holds the receipt. */
  readonly source: TenantSource;
}

export type Identity =
  | {
      readonly ok: true;
      readonly tenant: string;
      readonly project: string;
      readonly registries: InstallationRegistries;
      /** The checkout's narrowed System: the checkout folder, and the registered folder for this project if it is real. */
      readonly checkout: NarrowedSystem;
    }
  | { readonly ok: false; readonly reason: string; readonly registries: InstallationRegistries | null };

const shortText = (value: string | undefined, fallback: string): string => inertPlain(value ?? fallback).slice(0, 240);

/**
 * A registered project folder is used only when it is its own real root and its git layout is the plain one: `.git` a real
 * folder, `.git/config` one regular file with one name, no worktree configuration (UI-1 item R2). A pointer file, a link or a
 * junction is not followed, so a sibling never reads as another repository.
 */
export function realRegisteredFolder(sys: System, path: string): boolean {
  if (folderState(sys, path).kind !== 'dir') return false;
  if (!canonicalCheckoutRoot(path).ok) return false;
  return gitShapeRefusal(sys, path) === null;
}

export function deriveIdentity(input: IdentityInput, budget: Budget): Identity {
  const install = uiSystem(input.sys, [input.source.installRoot], budget);
  const installRefusal = install.gitRefusal(input.source.installRoot);
  if (installRefusal !== null) {
    return { ok: false, registries: null, reason: `the installation repository cannot be read: ${shortText(installRefusal, 'refused')}` };
  }
  const regs = readInstallationRegistries(install.sys, input.source.installRoot);
  // A read the budget refused is said to be refused, never blamed on the registry being absent.
  if (!regs.ok) {
    const spent = budget.spentReason();
    if (spent !== null) return { ok: false, registries: null, reason: `the installation tenant registry could not be read in full: ${spent}` };
    return { ok: false, registries: null, reason: `the installation tenant registry could not be read (${shortText(regs.reasons[0], regs.code)})` };
  }
  const refuse = (reason: string): Identity => {
    const spent = budget.spentReason();
    return { ok: false, reason: shortText(spent ?? reason, 'this checkout could not be identified'), registries: regs };
  };

  if (input.source.stateDir === null) {
    return refuse('the installation tenant registry is not confirmed: no state folder can be established, so the owner receipt cannot be read');
  }
  if (folderState(input.sys, input.source.stateDir).kind === 'no') {
    return refuse('the installation state folder is a link or a junction, so the owner receipt is not read');
  }
  const state = uiSystem(input.sys, [input.source.stateDir], budget);
  const unconfirmed = receiptRefusal(state.sys, input.source, regs.blob);
  if (unconfirmed !== null) {
    return refuse(
      `the installation tenant registry is not confirmed by an owner receipt, so no project list and no inbox are shown (${shortText(unconfirmed.reasons[0], 'no receipt')}). A person confirms it in a terminal; this page writes no receipt`,
    );
  }

  const probe = uiSystem(input.sys, [input.root], budget);
  const projectId = declaredProjectId(probe.sys, input.root);
  if (projectId === null || !isProjectId(projectId)) {
    return refuse('this directory names no project: it has no readable project configuration');
  }

  const registered = registeredRootOf(regs.registry, projectId);
  const allowed = registered !== null && realRegisteredFolder(input.sys, registered) ? [input.root, registered] : [input.root];
  const checkout = uiSystem(input.sys, allowed, budget);
  const ownRefusal = checkout.gitRefusal(input.root);
  if (ownRefusal !== null) return refuse(`this checkout cannot be read by git: ${ownRefusal}`);
  const bound = bindCheckout(checkout.sys, input.root, projectId, regs);
  if (!bound.ok) return refuse(`the installation does not register this checkout for project ${projectId} (${shortText(bound.reasons[0], bound.code)})`);

  const tenant = bound.binding.tenant;
  const project = bound.binding.projectId;
  if (!isTenantId(tenant) || !isProjectId(project)) {
    return refuse('the installation names a tenant or a project id that is not a valid id');
  }
  return { ok: true, tenant, project, registries: regs, checkout };
}
