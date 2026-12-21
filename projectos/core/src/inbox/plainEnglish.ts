/**
 * Plain-English enforcement for decision cards.
 *
 * Murad's spec (21 December 2026): simple language, easy to read, no jargon
 * on a card, ever. This is enforced, not hoped for — card text is checked
 * against a banned-jargon list before a card can enter the inbox. A card
 * that fails never reaches the owner; it goes back to the producer to rewrite.
 *
 * See docs/decision-inbox-design.md §2.2 and §11 (Plain English test).
 */

/** Words that must never appear in owner-facing card text (what/why). */
export const BANNED_JARGON: readonly string[] = [
  'idempotent',
  'webhook',
  'payload',
  'endpoint',
  'api',
  'sdk',
  'json',
  'schema',
  'token',
  'oauth',
  'latency',
  'throughput',
  'deploy',
  'deployment',
  'rollback',
  'migration',
  'database',
  'server',
  'backend',
  'frontend',
  'runtime',
  'validator',
  'orchestration',
  'infrastructure',
  'provisioning',
  'rate limit',
  'rate-limit',
  'null',
  'undefined',
  'exception',
  'stack trace',
  'cron',
  'queue',
  'cache',
  'hash',
  'sha256',
  'tenant',
  'worktree',
  'commit',
  'repository',
  'repo',
  'branch',
  'merge',
  'ci',
  'cli',
  'sdk',
  'config',
  'configuration',
  'parameter',
  'instantiate',
  'asynchronous',
  'synchronous',
  'concurrency',
  'mutex',
  'deadlock',
  'serialization',
  'deserialization',
];

export interface PlainEnglishViolation {
  readonly field: string;
  readonly word: string;
  readonly message: string;
}

/** Maximum length for a card's What/Why sentence (one sentence, plain). */
export const MAX_CARD_SENTENCE_CHARS = 240;

function containsWord(text: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i').test(text);
}

/**
 * Check owner-facing card text. Returns every violation found; an empty
 * array means the text may reach the owner.
 */
export function checkPlainEnglish(
  fields: Readonly<Record<string, string>>,
): PlainEnglishViolation[] {
  const violations: PlainEnglishViolation[] = [];
  for (const [field, text] of Object.entries(fields)) {
    if (text.trim().length === 0) {
      violations.push({ field, word: '', message: `${field} must not be empty` });
      continue;
    }
    if (text.length > MAX_CARD_SENTENCE_CHARS) {
      violations.push({
        field,
        word: '',
        message: `${field} is too long (${text.length} chars, max ${MAX_CARD_SENTENCE_CHARS}); keep it to one short sentence`,
      });
    }
    for (const word of BANNED_JARGON) {
      if (containsWord(text, word)) {
        violations.push({
          field,
          word,
          message: `${field} contains jargon "${word}"; rewrite in plain English`,
        });
      }
    }
  }
  return violations;
}

export function isPlainEnglish(fields: Readonly<Record<string, string>>): boolean {
  return checkPlainEnglish(fields).length === 0;
}
