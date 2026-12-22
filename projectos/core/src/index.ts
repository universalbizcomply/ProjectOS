/**
 * ProjectOS Core Engine — public API surface.
 *
 * Surfaces (Local Agent CLI, Control Center, Cloud Dashboard) import from here only.
 * Everything exported is pure and deterministic except EventBus (an edge helper).
 */
export * from './types.js';
export * from './phase.js';
export * from './task.js';
export * from './permissions.js';
export * from './risk.js';
export * from './approval.js';
export * from './events.js';
export * from './config.js';
export * from './hostIdentityDigests.js';
export * from './hostReviewWire.js';
export * from './hostReviewEnvelope.js';
export * from './candidateEvidence.js';
export * from './closureAuthority.js';
export * from './closureDecision.js';
export * from './closureEligibility.js';
export * from './closureTransport.js';
export * from './gatekeeperDecision.js';
export * from './gatekeeperTransport.js';
export * from './gatekeeperCostLedger.js';
export * from './gatekeeperDegradedMode.js';
export * from './gatekeeperThread.js';
export * from './gatekeeperBridge.js';
export * from './gatekeeperModelPolicy.js';
export * from './gatekeeperMode.js';
export * from './ownerGateReceipt.js';
export * from './ownerOnlyActions.js';
export * from './technicalContinuation.js';
export * from './tenant.js';
export * from './actionRegistry.js';
export * from './taskEnvelope.js';
export * from './connectorContract.js';
export * from './approvals/index.js';
export * from './discovery.js';
export * from './plugins.js';
export * from './plugin-catalog.js';
export * from './workflow.js';
export * from './workers.js';
export * from './orchestration.js';
export * from './execution/index.js';
export * from './search/index.js';
export * from './memory/index.js';
export * from './memory/provenance.js';
export { isCommittedProof, type CommittedProof, type CommittedProofKind } from './memory/committedProof.js';
export * from './memory/committedBytes.js';
export * from './memory/retention.js';
export * from './memory/deletionLedger.js';
export { isGitObjectId } from './memory/memoryShapes.js';
export * from './skills/index.js';
export * from './context/index.js';
export * from './context/managerKey.js';
export * from './context/managerItems.js';
export * from './context/managerLedger.js';
export * from './context/resumePaths.js';
export * from './context/resumeRecord.js';
export * from './context/resumeRender.js';
export * from './routines/index.js';
export * from './modelBroker/index.js';
export * from './mcpConnectors/index.js';
export * from './agents/index.js';
export * from './research/index.js';
export * from './computer/index.js';

/** The decision inbox, under its own name so its card words do not crowd the engine namespace. */
export * as inbox from './inbox/index.js';

/** Engine version — bump on breaking changes to the public API. */
export const CORE_VERSION = '0.1.0';
