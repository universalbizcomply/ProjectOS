/**
 * The Connectors section (UI-6d), on real files in scratch folders through the real narrowed System. Every fixed sentence has a
 * test. The registry text is hand-written raw JSON (not JSON.stringify), so what is tested is the text a person would see in the
 * file. The registries the parser needs (actions and tenants) are the committed ones, read from the repository. Every allowance
 * check has its own test. Example names only: every connector id and domain here is an example.
 */
import { readFileSync, linkSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { parseActionRegistry, parseTenantRegistry, type ActionRegistry, type TenantRegistry } from '@projectos/core';
import type { PlatformStopRead } from '../src/loop/platformStop.js';
import type { System } from '../src/system.js';
import { renderPage, type PageView } from '../src/ui/render.js';
import { Budget, DEFAULT_LIMITS, MAX_READ_BYTES, uiSystem, type NarrowedSystem } from '../src/ui/narrow.js';
import {
  ALWAYS_NOT_LISTED,
  ALWAYS_REGISTERED,
  CONNECTOR_SHOWN,
  CONNECTORS_INTRO,
  DOMAIN_HIDDEN,
  ID_HIDDEN,
  NONE_REGISTERED,
  NO_REGISTRY_FILE,
  NOT_IDENTIFIED,
  REGISTRY_LINK,
  REGISTRY_NOT_ACCEPTED,
  REGISTRY_TOO_LARGE,
  REGISTRY_UNREADABLE,
  connectorsBlock,
  connectorsIncomplete,
  connectorsSectionOf,
  type ConnectorsSection,
} from '../src/ui/connectors.js';
import { canonicalPath, cleanupScratch, confirmInstallation, fixedClock, makeInstallation, makeProjectCheckout, NOW, PROJECT, scratch, TENANT, type Installation } from './support/uiWorld.js';
import { createPage } from '../src/ui/page.js';
import { startUiServer } from '../src/ui/server.js';

afterAll(cleanupScratch);

const REG_REL = 'projectos/connectors/registry.json';
const CANARY_SECRET = 'CANARY-SECRET-REF-7731';
const CANARY_THROWN = 'CANARY-THROWN-7731';
const PARSER_WORDS = 'connector registry declares no connectors list';
const ALLOWANCE_LEAD = 'Connector registry not read in full: ';

/** The committed action and tenant registries, as the gather holds them. Read from the repository, not built here. */
const securityFile = (name: string): unknown => JSON.parse(readFileSync(fileURLToPath(new URL(`../../security/${name}`, import.meta.url)), 'utf8'));
const REGISTRIES: { actions: ActionRegistry; tenants: TenantRegistry } = (() => {
  const actions = parseActionRegistry(securityFile('action-registry.json'));
  const tenants = parseTenantRegistry(securityFile('tenant-registry.json'));
  if (!actions.ok || !tenants.ok) throw new Error('the committed registries do not parse');
  return { actions: actions.registry, tenants: tenants.registry };
})();

/** A checkout root with the given files (relative paths, raw text). */
function rootWith(files: Record<string, string>): string {
  const root = scratch('connectors-root');
  for (const [rel, text] of Object.entries(files)) {
    const abs = join(root, ...rel.split('/'));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  }
  return root;
}

/** One connector entry, written by hand as the committed registry writes it. `id` and `domain` are the only things that vary. */
const entryText = (id: string, domain = 'business', tenant = 'agency-business'): string => `{
      "connectorId": "${id}",
      "version": "1.0.0",
      "tenant": "${tenant}",
      "domain": "${domain}",
      "scopes": ["mail.read"],
      "secretReference": "ProjectOS/tenant.agency-business/production/google/${CANARY_SECRET}",
      "dataCategories": ["enquiry-text"],
      "idempotency": "read-only",
      "actions": ["bridge-read"],
      "lastAcceptanceDate": "2026-10-15T09:00:00.000Z",
      "releaseRecord": {
        "connectorId": "${id}",
        "version": "1.0.0",
        "tenant": "${tenant}",
        "result": "passed",
        "acceptedAt": "2026-10-15T09:00:00.000Z",
        "checklist": ["provider-identity", "actions-and-scopes-documented", "authentication-and-revocation", "tenant-and-resource-bound", "read-and-write-verified", "denied-actions-fail", "rate-limits-and-retries", "provider-receipts", "audit-logs", "operational-owner"],
        "scenarios": ["cross-tenant-denial", "duplicate-webhook-delivery", "expired-approval", "token-revocation", "prompt-injection-in-retrieved-content", "process-crash-after-write", "cancellation", "missing-evidence", "provider-outage"],
        "evidence": "docs/finish/FIXTURE-CONNECTOR.md"
      }
    }`;

/** A whole registry file around a list of entries, written by hand. */
const registryOf = (...entries: string[]): string => `{
  "schemaVersion": "1.0.0",
  "policy": "connector-registry",
  "note": "Fixture.",
  "authority": "owner",
  "authorisedBy": "example-owner",
  "provenance": "Fixture.",
  "trustBasis": "Fixture.",
  "connectors": [${entries.length === 0 ? '' : `\n    ${entries.join(',\n    ')}\n  `}]
}
`;
const EMPTY_REGISTRY = registryOf();
const ONE_REGISTRY = registryOf(entryText('example-mail'));
const LISTING_OVER = registryOf(...Array.from({ length: CONNECTOR_SHOWN + 1 }, (_, i) => entryText(`example-${i + 1}`)));

type Hook = { before?: (path: string) => void; text?: (path: string, real: string | null) => string | null };
/** A System that reports each look and read to the hooks, and can change what a read returns. Everything else is the real System. */
function hookedSys(h: Hook, seen: string[] = []): System {
  const base = fixedClock();
  return {
    ...base,
    statWithin: base.statWithin
      ? (root: string, path: string) => {
          seen.push(`stat ${path}`);
          h.before?.(path);
          return base.statWithin!(root, path);
        }
      : undefined,
    readText: (path: string) => {
      seen.push(`read ${path}`);
      const real = base.readText(path);
      return h.text ? h.text(path, real) : real;
    },
  } as System;
}

/** The clock the allowance is measured by. Spending it moves the clock past the allowance at once. */
const clockAt = (): { now: number; read: () => number } => {
  const c = { now: 0, read: () => c.now };
  return c;
};
const spend = (clock: { now: number }): void => {
  clock.now = 1e9;
};

/** The Connectors section for a root, as the gather builds it. */
function sectionOf(root: string, over: { sys?: System; budget?: Budget; nar?: NarrowedSystem } = {}): ConnectorsSection {
  const sys = over.sys ?? fixedClock();
  const budget = over.budget ?? new Budget();
  const nar = over.nar ?? uiSystem(sys, [root], budget);
  return connectorsSectionOf({ nar, root, budget, registries: REGISTRIES });
}

/** The page text with its HTML escapes undone, so a sentence is compared as the owner reads it (an apostrophe is written as an entity). */
const html = (s: ConnectorsSection | undefined): string => connectorsBlock(s).replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
/** The words that say something was not read in full or left out. The pill's rule must agree with their presence. */
const NOT_READ_MARKERS = [REGISTRY_LINK, REGISTRY_TOO_LARGE, REGISTRY_UNREADABLE, REGISTRY_NOT_ACCEPTED, 'not read in full', 'left out'];

describe('the registry file: each check, and each check alone', () => {
  it('no registry file: the fixed sentence, not amber, and the always lines stay', () => {
    const root = rootWith({});
    const s = sectionOf(root);
    expect(s).toEqual({ kind: 'absent' });
    expect(html(s)).toContain(NO_REGISTRY_FILE);
    expect(html(s)).toContain(ALWAYS_REGISTERED);
    expect(html(s)).toContain(ALWAYS_NOT_LISTED);
    expect(connectorsIncomplete(s)).toBe(false);
  });

  it('the allowance spent BEFORE the look: the registry is not looked at, and the section says the allowance ran out', () => {
    const root = rootWith({ [REG_REL]: ONE_REGISTRY });
    const clock = clockAt();
    spend(clock);
    const seen: string[] = [];
    const budget = new Budget(DEFAULT_LIMITS, clock.read, 0);
    const s = sectionOf(root, { sys: hookedSys({}, seen), budget });
    expect(seen.filter((x) => x.includes('registry.json'))).toEqual([]);
    expect(s.kind).toBe('unread');
    expect(html(s)).toContain(`${ALLOWANCE_LEAD}the page ran out of its time allowance`);
    expect(html(s)).not.toContain(NO_REGISTRY_FILE);
    expect(connectorsIncomplete(s)).toBe(true);
  });

  it('the allowance spent DURING the look at an ABSENT file: "not read in full", never "No connector registry file is recorded"', () => {
    const root = rootWith({});
    const clock = clockAt();
    const budget = new Budget(DEFAULT_LIMITS, clock.read, 0);
    const s = sectionOf(root, { sys: hookedSys({ before: (p) => p.endsWith('registry.json') && spend(clock) }), budget });
    expect(html(s)).not.toContain(NO_REGISTRY_FILE);
    expect(html(s)).toContain(ALLOWANCE_LEAD);
    expect(connectorsIncomplete(s)).toBe(true);
  });

  it('the allowance spent DURING the look at a PRESENT file: the file is not read', () => {
    const root = rootWith({ [REG_REL]: ONE_REGISTRY });
    const clock = clockAt();
    const budget = new Budget(DEFAULT_LIMITS, clock.read, 0);
    const seen: string[] = [];
    const s = sectionOf(root, { sys: hookedSys({ before: (p) => p.endsWith('registry.json') && spend(clock) }, seen), budget });
    expect(seen.some((x) => x.startsWith('read ') && x.endsWith('registry.json'))).toBe(false);
    expect(html(s)).toContain(ALLOWANCE_LEAD);
    expect(html(s)).not.toContain('example-mail');
    expect(connectorsIncomplete(s)).toBe(true);
  });

  it('the allowance spent DURING the read: the text is not judged, and the section says the allowance ran out', () => {
    const root = rootWith({ [REG_REL]: ONE_REGISTRY });
    const clock = clockAt();
    const budget = new Budget(DEFAULT_LIMITS, clock.read, 0);
    const s = sectionOf(root, { sys: hookedSys({ text: (p, real) => (p.endsWith('registry.json') ? (spend(clock), real) : real) }), budget });
    expect(html(s)).toContain(ALLOWANCE_LEAD);
    expect(html(s)).not.toContain('example-mail');
    expect(connectorsIncomplete(s)).toBe(true);
  });

  it('a link to the registry (a hard link, two names): not a plain file with one name, so it is not read', () => {
    const root = rootWith({ [REG_REL]: ONE_REGISTRY });
    linkSync(join(root, REG_REL), join(root, 'projectos', 'connectors', 'second-name.json'));
    const s = sectionOf(root);
    expect(html(s)).toContain(REGISTRY_LINK);
    expect(html(s)).not.toContain('example-mail');
    expect(connectorsIncomplete(s)).toBe(true);
  });

  it('a folder where the file should be: not a plain file, so it is not read', () => {
    const root = rootWith({});
    mkdirSync(join(root, REG_REL), { recursive: true });
    const s = sectionOf(root);
    expect(html(s)).toContain(REGISTRY_LINK);
    expect(connectorsIncomplete(s)).toBe(true);
  });

  it('a file larger than the bound before the read: refused, and never read', () => {
    const root = rootWith({ [REG_REL]: 'x'.repeat(MAX_READ_BYTES + 1) });
    const seen: string[] = [];
    const s = sectionOf(root, { sys: hookedSys({}, seen) });
    expect(html(s)).toContain(REGISTRY_TOO_LARGE);
    expect(seen.some((x) => x.startsWith('read ') && x.endsWith('registry.json'))).toBe(false);
    expect(connectorsIncomplete(s)).toBe(true);
  });

  it('a file reported small, then read larger than the bound: refused after the read (the byte count is checked)', () => {
    const root = rootWith({ [REG_REL]: ONE_REGISTRY });
    const s = sectionOf(root, { sys: hookedSys({ text: (p) => (p.endsWith('registry.json') ? 'x'.repeat(MAX_READ_BYTES + 1) : null) }) });
    expect(html(s)).toContain(REGISTRY_TOO_LARGE);
    expect(html(s)).not.toContain('example-mail');
    expect(connectorsIncomplete(s)).toBe(true);
  });

  it('a file read back as nothing: unreadable, with the fixed sentence', () => {
    const root = rootWith({ [REG_REL]: ONE_REGISTRY });
    const s = sectionOf(root, { sys: hookedSys({ text: (p) => (p.endsWith('registry.json') ? null : null) }) });
    expect(html(s)).toContain(REGISTRY_UNREADABLE);
    expect(connectorsIncomplete(s)).toBe(true);
  });

  it('a look that the narrowed System refuses (a path outside the allowed folders): "could not be confirmed", never "absent"', () => {
    const root = rootWith({});
    const nar = uiSystem(fixedClock(), [scratch('connectors-elsewhere')], new Budget());
    const s = connectorsSectionOf({ nar, root, budget: new Budget(), registries: REGISTRIES });
    expect(html(s)).toContain(REGISTRY_LINK);
    expect(html(s)).not.toContain(NO_REGISTRY_FILE);
  });

  it('a throw from the look is not shown, and the rest of the section still renders', () => {
    const root = rootWith({ [REG_REL]: ONE_REGISTRY });
    const sys = hookedSys({
      before: (p) => {
        if (p.endsWith('registry.json')) throw new Error(CANARY_THROWN);
      },
    });
    const s = sectionOf(root, { sys });
    // A look that throws is a look that did not confirm the file: the narrowed System reports it as a failed look (the link sentence).
    expect(html(s)).toContain(REGISTRY_LINK);
    expect(html(s)).not.toContain(CANARY_THROWN);
    expect(html(s)).toContain(ALWAYS_REGISTERED);
  });

  it('a throw from the read is not shown', () => {
    const root = rootWith({ [REG_REL]: ONE_REGISTRY });
    const sys = hookedSys({
      text: (p) => {
        if (p.endsWith('registry.json')) throw new Error(CANARY_THROWN);
        return null;
      },
    });
    const s = sectionOf(root, { sys });
    expect(html(s)).toContain(REGISTRY_UNREADABLE);
    expect(html(s)).not.toContain(CANARY_THROWN);
  });

  it('a throw from the look while the allowance is spent: the allowance sentence, not the unreadable one', () => {
    const root = rootWith({ [REG_REL]: ONE_REGISTRY });
    const clock = clockAt();
    const budget = new Budget(DEFAULT_LIMITS, clock.read, 0);
    const sys = hookedSys({
      before: (p) => {
        if (!p.endsWith('registry.json')) return;
        spend(clock);
        throw new Error(CANARY_THROWN);
      },
    });
    const s = sectionOf(root, { sys, budget });
    expect(html(s)).toContain(ALLOWANCE_LEAD);
    expect(html(s)).not.toContain(REGISTRY_UNREADABLE);
    expect(html(s)).not.toContain(CANARY_THROWN);
  });

  it('a throw from the read while the allowance is spent (the catch branch): the allowance sentence, not the unreadable one', () => {
    const root = rootWith({ [REG_REL]: ONE_REGISTRY });
    const clock = clockAt();
    const budget = new Budget(DEFAULT_LIMITS, clock.read, 0);
    const sys = hookedSys({
      text: (p) => {
        if (!p.endsWith('registry.json')) return null;
        spend(clock);
        throw new Error(CANARY_THROWN);
      },
    });
    const s = sectionOf(root, { sys, budget });
    expect(html(s)).toContain(ALLOWANCE_LEAD);
    expect(html(s)).not.toContain(REGISTRY_UNREADABLE);
    expect(html(s)).not.toContain(CANARY_THROWN);
  });

  it('the byte allowance refuses the read (readText returns null): the allowance sentence, checked before the null answer', () => {
    const root = rootWith({ [REG_REL]: ONE_REGISTRY });
    const budget = new Budget({ ...DEFAULT_LIMITS, readBytes: 10 }, () => 0, 0);
    const s = sectionOf(root, { budget });
    expect(html(s)).toContain(ALLOWANCE_LEAD);
    expect(html(s)).toContain('of reads for this refresh');
    expect(html(s)).not.toContain(REGISTRY_UNREADABLE);
    expect(connectorsIncomplete(s)).toBe(true);
  });

  it('exception safety: a clock that throws in the look and again in the recovery check gives the fixed sentence, and nothing escapes', () => {
    const root = rootWith({ [REG_REL]: ONE_REGISTRY });
    let calls = 0;
    const clock = (): number => {
      calls += 1;
      if (calls > 1) throw new Error(CANARY_THROWN);
      return 0;
    };
    const budget = new Budget(DEFAULT_LIMITS, clock, 0);
    const s = sectionOf(root, { budget });
    expect(html(s)).toContain(REGISTRY_UNREADABLE);
    expect(html(s)).not.toContain(CANARY_THROWN);
    expect(html(s)).toContain(ALWAYS_NOT_LISTED);
  });
});

describe('what the registry says: the parser decides, and only the id and domain are shown', () => {
  it('an empty registry: "No connector is registered", not amber; the always lines stay', () => {
    const s = sectionOf(rootWith({ [REG_REL]: EMPTY_REGISTRY }));
    expect(s).toEqual({ kind: 'read', total: 0, listed: [] });
    expect(html(s)).toContain(NONE_REGISTERED);
    expect(html(s)).toContain(ALWAYS_REGISTERED);
    expect(connectorsIncomplete(s)).toBe(false);
  });

  it('one connector: the singular sentence, the id and the domain', () => {
    const s = sectionOf(rootWith({ [REG_REL]: ONE_REGISTRY }));
    expect(html(s)).toContain("1 connector is registered in this checkout's connector registry.");
    expect(html(s)).toContain('example-mail, domain business.');
    expect(connectorsIncomplete(s)).toBe(false);
  });

  it('positive control: the secret reference, scope, action, data category and tenant are in the file but NOT on the page', () => {
    const h = html(sectionOf(rootWith({ [REG_REL]: ONE_REGISTRY })));
    expect(h).toContain('example-mail');
    for (const hidden of [CANARY_SECRET, 'mail.read', 'bridge-read', 'enquiry-text', 'agency-business', 'FIXTURE-CONNECTOR', 'mail-refresh']) {
      expect(h, hidden).not.toContain(hidden);
    }
  });

  it('two connectors: the plural sentence, and one line each', () => {
    const s = sectionOf(rootWith({ [REG_REL]: registryOf(entryText('example-mail'), entryText('example-calendar')) }));
    expect(html(s)).toContain("2 connectors are registered in this checkout's connector registry.");
    expect(html(s)).toContain('example-calendar, domain business.');
  });

  it(`at most ${CONNECTOR_SHOWN} are listed: the rest are counted in a "left out" line, and the pill is amber`, () => {
    const entries = Array.from({ length: CONNECTOR_SHOWN + 2 }, (_, i) => entryText(`example-${i + 1}`));
    const s = sectionOf(rootWith({ [REG_REL]: registryOf(...entries) }));
    expect(html(s)).toContain(`${CONNECTOR_SHOWN + 2} connectors are registered`);
    expect(html(s)).toContain(`example-${CONNECTOR_SHOWN}, domain business.`);
    expect(html(s)).not.toContain(`example-${CONNECTOR_SHOWN + 1}, domain`);
    expect(html(s)).toContain(`2 connectors past the limit of ${CONNECTOR_SHOWN} are left out.`);
    expect(connectorsIncomplete(s)).toBe(true);
  });

  it(`exactly ${CONNECTOR_SHOWN} connectors: no "left out" line, and not amber`, () => {
    const entries = Array.from({ length: CONNECTOR_SHOWN }, (_, i) => entryText(`example-${i + 1}`));
    const s = sectionOf(rootWith({ [REG_REL]: registryOf(...entries) }));
    expect(html(s)).not.toContain('left out');
    expect(connectorsIncomplete(s)).toBe(false);
  });

  it('one connector past the limit: the singular left-out sentence', () => {
    const s = sectionOf(rootWith({ [REG_REL]: LISTING_OVER }));
    expect(html(s)).toContain(`1 connector past the limit of ${CONNECTOR_SHOWN} is left out.`);
    expect(connectorsIncomplete(s)).toBe(true);
  });

  it('an id the page does not accept is not printed: the fixed words stand in for it (a second check; the parser accepts only ids the page accepts)', () => {
    const h = connectorsBlock({ kind: 'read', total: 1, listed: [{ connectorId: 'example mail', domain: 'business' }] });
    expect(h).toContain(`${ID_HIDDEN}, domain business.`);
    expect(h).not.toContain('example mail');
  });

  it("an id of 80 characters is shown, and one of 81 is not (the page's shape, at its bound)", () => {
    const eighty = 'a'.repeat(80);
    const eightyOne = 'a'.repeat(81);
    const h80 = connectorsBlock({ kind: 'read', total: 1, listed: [{ connectorId: eighty, domain: 'business' }] });
    const h81 = connectorsBlock({ kind: 'read', total: 1, listed: [{ connectorId: eightyOne, domain: 'business' }] });
    expect(h80).toContain(`${eighty}, domain business.`);
    expect(h81).not.toContain(eightyOne);
    expect(h81).toContain(`${ID_HIDDEN}, domain business.`);
  });

  it('a domain the page does not accept is not printed: the fixed words stand in for it (a second check)', () => {
    const h = connectorsBlock({ kind: 'read', total: 1, listed: [{ connectorId: 'example-mail', domain: 'bad domain' }] });
    expect(h).toContain(`example-mail, domain ${DOMAIN_HIDDEN}.`);
    expect(h).not.toContain('bad domain');
  });

  it.each([
    ['not JSON (a byte order mark before the object)', '\uFEFF' + ONE_REGISTRY],
    ['not JSON at all', 'connectors: none'],
    ['connectors is not a list', '{ "schemaVersion": "1.0.0", "policy": "connector-registry", "note": "Fixture.", "authority": "owner", "authorisedBy": "example-owner", "provenance": "Fixture.", "trustBasis": "Fixture.", "connectors": {} }'],
    ['an id with a space (the parser refuses it)', registryOf(entryText('example mail'))],
    ['a domain the parser does not know', registryOf(entryText('example-mail', 'bad domain'))],
    ['the header is not the registry header', ONE_REGISTRY.replace('"policy": "connector-registry"', '"policy": "another-policy"')],
  ])('a registry the page does not read (%s): one fixed sentence, amber, the parser\'s words never shown', (_name, text) => {
    const s = sectionOf(rootWith({ [REG_REL]: text }));
    expect(html(s)).toContain(REGISTRY_NOT_ACCEPTED);
    expect(html(s)).not.toContain(PARSER_WORDS);
    expect(html(s)).not.toContain(NONE_REGISTERED);
    expect(html(s)).not.toContain('example-mail');
    expect(connectorsIncomplete(s)).toBe(true);
  });

  it('positive control: the same connector in a registry the parser accepts IS shown', () => {
    expect(html(sectionOf(rootWith({ [REG_REL]: ONE_REGISTRY })))).toContain('example-mail');
  });
});

describe('the intro and the always lines, and the section when the checkout is not identified', () => {
  it('every state carries the intro and the two always lines, in the fixed order', () => {
    const roots = [rootWith({}), rootWith({ [REG_REL]: EMPTY_REGISTRY }), rootWith({ [REG_REL]: 'not json' }), rootWith({ [REG_REL]: ONE_REGISTRY })];
    for (const root of roots) {
      const h = html(sectionOf(root));
      expect(h.indexOf(CONNECTORS_INTRO)).toBeGreaterThanOrEqual(0);
      expect(h.indexOf(ALWAYS_REGISTERED)).toBeGreaterThan(h.indexOf(CONNECTORS_INTRO));
      expect(h.indexOf(ALWAYS_NOT_LISTED)).toBeGreaterThan(h.indexOf(ALWAYS_REGISTERED));
    }
  });

  it('the section with no checkout identified: the fixed line, and the same rule as Workers (the page\'s own rule covers it)', () => {
    const h = connectorsBlock(undefined);
    expect(h).toContain(NOT_IDENTIFIED);
    // The line is flagged (the warn class), and the two Always lines are still given after it (PR139 G2, R5).
    expect(h).toContain(`<p class="warn">${NOT_IDENTIFIED}</p>`);
    expect(h.indexOf(NOT_IDENTIFIED)).toBeLessThan(h.indexOf(ALWAYS_REGISTERED));
    expect(h).toContain(ALWAYS_REGISTERED);
    expect(h).toContain(ALWAYS_NOT_LISTED);
    expect(h).toContain('<section id="connectors"><h2>Connectors</h2>');
    expect(connectorsIncomplete(undefined)).toBe(false);
  });
});

describe('every state combination: the file state against the allowance', () => {
  type FileCase = { readonly name: string; readonly make: () => string; readonly sentence: string; readonly flagged: boolean };
  const FILES: readonly FileCase[] = [
    { name: 'absent', make: () => '', sentence: NO_REGISTRY_FILE, flagged: false },
    { name: 'empty list', make: () => EMPTY_REGISTRY, sentence: NONE_REGISTERED, flagged: false },
    { name: 'one connector', make: () => ONE_REGISTRY, sentence: "1 connector is registered in this checkout's connector registry.", flagged: false },
    { name: 'over the limit', make: () => LISTING_OVER, sentence: `1 connector past the limit of ${CONNECTOR_SHOWN} is left out.`, flagged: true },
    { name: 'not JSON', make: () => 'not json', sentence: REGISTRY_NOT_ACCEPTED, flagged: true },
    { name: 'too large', make: () => 'x'.repeat(MAX_READ_BYTES + 1), sentence: REGISTRY_TOO_LARGE, flagged: true },
    { name: 'a link', make: () => ONE_REGISTRY, sentence: REGISTRY_LINK, flagged: true },
  ];
  const ALLOWANCE = ['none', 'before the look', 'during the look', 'during the read'] as const;

  it.each(FILES.flatMap((f) => ALLOWANCE.map((a) => [f.name, a] as const)))('%s, allowance %s', (name, allowance) => {
    const file = FILES.find((f) => f.name === name)!;
    let root: string;
    if (name === 'absent') root = rootWith({});
    else if (name === 'a link') {
      root = rootWith({ [REG_REL]: file.make() });
      linkSync(join(root, REG_REL), join(root, 'projectos', 'connectors', 'second-name.json'));
    } else root = rootWith({ [REG_REL]: file.make() });
    const clock = clockAt();
    const budget = new Budget(DEFAULT_LIMITS, clock.read, 0);
    let sys: System = fixedClock();
    if (allowance === 'before the look') spend(clock);
    if (allowance === 'during the look') sys = hookedSys({ before: (p) => p.endsWith('registry.json') && spend(clock) });
    if (allowance === 'during the read') sys = hookedSys({ text: (p, real) => (p.endsWith('registry.json') ? (spend(clock), real) : real) });
    const s = sectionOf(root, { sys, budget });
    const h = html(s);
    // A file that is absent, too large or a link is never read, so the read cannot spend the allowance: its own sentence stands.
    const reads = !(['absent', 'too large', 'a link'] as string[]).includes(name);
    if (allowance === 'none' || (allowance === 'during the read' && !reads)) {
      expect(h).toContain(file.sentence);
      expect(connectorsIncomplete(s)).toBe(file.flagged);
    } else {
      expect(h).toContain(ALLOWANCE_LEAD);
      expect(h).not.toContain(file.sentence);
      expect(connectorsIncomplete(s)).toBe(true);
    }
    // No contradiction: at most one of the empty, absent and listing sentences is present.
    const exclusive = [h.includes(NONE_REGISTERED), h.includes(NO_REGISTRY_FILE), />\d+ connectors? (is|are) registered/.test(h)];
    expect(exclusive.filter(Boolean).length, h).toBeLessThanOrEqual(1);
    // The pill rule: incomplete exactly when a not-read or left-out sentence is present.
    expect(connectorsIncomplete(s), h).toBe(NOT_READ_MARKERS.some((m) => h.includes(m)));
  });
});

describe('the page: where the section sits, the link, and the pill', () => {
  const absentStop: PlatformStopRead = { kind: 'absent', path: '/state/platform-stop.json' };
  const pageView = (over: Partial<PageView>): PageView => ({
    asOf: NOW,
    hour: 10,
    stop: absentStop,
    checkout: { ok: true, tenant: TENANT, project: PROJECT },
    integrity: { ok: true },
    cards: [],
    projects: [],
    ownProjects: { ok: true, projects: [], total: 0 },
    run: { kind: 'absent' },
    notes: { ok: true, newest: [], total: 0 },
    ...over,
  });
  const pillOf = (h: string): string => /<span class="pill ([a-z]+)">/.exec(h)?.[1] ?? '';

  it('the section is after Workers and before My projects, and the sidebar links to it', () => {
    const h = renderPage(pageView({ connectors: { kind: 'read', total: 0, listed: [] } }));
    expect(h).toContain('<li class="live"><a href="#connectors">Connectors</a></li>');
    const at = (s: string) => h.indexOf(s);
    expect(at('id="workers"')).toBeGreaterThanOrEqual(0);
    expect(at('id="connectors"')).toBeGreaterThanOrEqual(0);
    expect(at('id="projects"')).toBeGreaterThanOrEqual(0);
    expect(at('id="workers"')).toBeLessThan(at('id="connectors"'));
    expect(at('id="connectors"')).toBeLessThan(at('id="projects"'));
  });

  it('a registry not read makes the pill amber; the same page with the registry read is not amber for it (positive control)', () => {
    const calm = renderPage(pageView({ connectors: { kind: 'read', total: 0, listed: [] } }));
    const unread = renderPage(pageView({ connectors: { kind: 'unread', sentence: REGISTRY_UNREADABLE } }));
    expect(pillOf(unread)).not.toBe(pillOf(calm));
    expect(unread).toContain(REGISTRY_UNREADABLE);
  });
});
describe('the gather: a registry the parser accepts, read through the real page', () => {
  it("the section lists the connector of this checkout's registry, with its id and domain, and nothing of its secret reference", async () => {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: '.projectops/current-state.json' });
    const inst: Installation = makeInstallation([{ projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) }]);
    confirmInstallation(inst);
    mkdirSync(join(root, 'projectos', 'connectors'), { recursive: true });
    writeFileSync(join(root, REG_REL), registryOf(entryText('example-mail')));
    const page = createPage({ sys: fixedClock(), root, source: { installRoot: inst.root, stateDir: inst.stateDir }, refreshMs: 0 });
    const h = await startUiServer({ port: 0, app: page });
    let text: string;
    try {
      text = await (await fetch(h.url, { headers: { Authorization: `Basic ${Buffer.from(`owner:${h.key}`, 'utf8').toString('base64')}` } })).text();
    } finally {
      await h.close();
    }
    const section = text.slice(text.indexOf('<section id="connectors">'), text.indexOf('</section>', text.indexOf('<section id="connectors">')));
    expect(section).toContain("1 connector is registered in this checkout&#39;s connector registry.");
    expect(section).toContain('example-mail, domain business.');
    expect(section).not.toContain(CANARY_SECRET);
    expect(section).not.toContain(REGISTRY_NOT_ACCEPTED);
  });
});
