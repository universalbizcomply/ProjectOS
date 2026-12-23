/**
 * THE FIXTURE WORKERS' ACCOUNTS, WHERE THE BRIEF NOW NAMES THEM (owner Card 28a).
 *
 * These fixture workers were written when a session had one effects record, at `<session>.effects.json`. The runner now names
 * each attempt's own account in the brief (`<session>.attempt-NNN.effects.json`) and judges the attempt on that alone. This
 * wrapper keeps each fixture's meaning, "the worker attests what it did on every dispatch", by copying what the fake worker wrote
 * at the session path to the account the brief named, after each dispatch, when the worker did not write that account itself.
 * It never writes an account the worker did not attest, and it adds no records-only recovery.
 */
import type { System } from '../../src/system.js';
import type { AdapterRegistry, WorkerAdapter } from '../../src/loop/workers.js';

const sessionLevel = (account: string): string => account.replace(/\.attempt-\d+\.effects\.json$/, '.effects.json');

function copyToAccount(sys: System, account: string): void {
  if (sys.exists(account)) return;
  const written = sys.readText(sessionLevel(account));
  if (written !== null && sessionLevel(account) !== account) sys.writeText(account, written);
}

export function ownAccount<R extends AdapterRegistry>(registry: R): R {
  return Object.fromEntries(
    Object.entries(registry).map(([kind, a]) => [
      kind,
      {
        ...a,
        start: (s, w, b, p) => {
          const out = a.start(s, w, b, p);
          copyToAccount(s, b.records.effectsPath);
          return out;
        },
        rejoin: (s, w, session, b) => {
          const out = a.rejoin(s, w, session, b);
          copyToAccount(s, b.records.effectsPath);
          return out;
        },
      } satisfies WorkerAdapter,
    ]),
  ) as R;
}
