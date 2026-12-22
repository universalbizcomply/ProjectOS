/**
 * Decision inbox core API (docs/decision-inbox-design.md §10).
 * Phase 1: card core. Phase 2: batch assembly and the audit chain; the
 * persistence and the `inbox` command live in the agent (inboxStore.ts,
 * commands/inbox.ts). Phase 3: internal producers (producers.ts).
 */
export * from './card.js';
export * from './plainEnglish.js';
export * from './batch.js';
export * from './audit.js';
export * from './producers.js';
