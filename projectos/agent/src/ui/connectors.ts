/**
 * "Connectors" on the owner's page (UI-6d, Standard tier): the connectors registered in THIS checkout's connector registry, as the
 * file is on disk. READ-ONLY. The registry is read through the page's narrowed System and the shared Budget, exactly as the project
 * configuration is read for Workers (workers.ts): the allowance before the look, after the look and after the read; a plain file with
 * one name; at most MAX_READ_BYTES, checked again after the read; a throw is never shown.
 *
 * WHICH FILE. `projectos/connectors/registry.json` under the checkout root. The core reads this file nowhere in code (the committed
 * registry is read by tests at the same relative path), so the page uses that path as the file's place in a checkout.
 *
 * WHAT IS JUDGED. The text is parsed by the core's own `parseConnectorRegistry`, with the installation's action and tenant registries
 * the gather has already read and judged (the page does not read them again). A registry the parser refuses shows NO connector and one
 * fixed sentence; the parser's own words are never shown. Of each connector the page shows its `connectorId` and its `domain`, each
 * only when it matches ID_SHAPE, and nothing else: no scope, secret reference, data category, action, release record or note.
 *
 * WHAT IS NOT SAID. A listed connector is registered in the file. The page does not check whether it is signed in or working, and it
 * does not list connectors that are not registered.
 */
import { join } from 'node:path';
import { parseConnectorRegistry, type ActionRegistry, type TenantRegistry } from '@projectos/core';
import { MAX_READ_BYTES, type Budget, type NarrowedSystem } from './narrow.js';
import { shown } from './text.js';

/** The connectors the page lists, at most. Past this, the rest are counted as left out. */
export const CONNECTOR_SHOWN = 20;
/** An id or domain the page will print. Anything else is replaced by fixed words. */
const ID_SHAPE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;

/** The registry's place in a checkout, relative to the checkout root. */
export const REGISTRY_PATH: readonly string[] = ['projectos', 'connectors', 'registry.json'];

/** The fixed sentences. Each is the whole of its reason; none carries file text, a parser message or a path. */
export const CONNECTORS_INTRO = "The connectors registered in this checkout's connector registry, as the file is on disk.";
export const NO_REGISTRY_FILE = 'No connector registry file is recorded in this checkout.';
export const NONE_REGISTERED = "No connector is registered in this checkout's connector registry.";
export const REGISTRY_LINK = 'The connector registry could not be confirmed as a plain file with one name (it may be a link, a junction, a folder or shared with another name), so it is not read.';
export const REGISTRY_TOO_LARGE = 'The connector registry is larger than this page reads, so it is not read.';
export const REGISTRY_UNREADABLE = 'The connector registry could not be read, so no connector is shown.';
export const REGISTRY_NOT_ACCEPTED = 'The connector registry is not in the form this page reads, so no connector is shown.';
export const ID_HIDDEN = 'a connector whose id this page cannot show';
export const DOMAIN_HIDDEN = 'a domain this page cannot show';
export const NOT_IDENTIFIED = 'Not read: this page could not identify its checkout.';
export const ALWAYS_REGISTERED = 'A connector listed here is registered in the file. This page does not check whether it is signed in or working.';
export const ALWAYS_NOT_LISTED = 'Possible connectors that are not registered are not shown.';
const inFull = (why: string): string => `Connector registry not read in full: ${why}.`;

/** One listed connector, as the page keeps it: the two fields it may show, as the parser gives them. */
export interface ListedConnector {
  readonly connectorId: string;
  readonly domain: string;
}

/** What the page read of the registry: an absent file, a registry that is judged, or the one reason it is not read. */
export type ConnectorsSection =
  | { readonly kind: 'absent' }
  | { readonly kind: 'unread'; readonly sentence: string }
  /** `total` counts every connector the parser accepted; `listed` holds at most CONNECTOR_SHOWN of them, in file order. */
  | { readonly kind: 'read'; readonly total: number; readonly listed: readonly ListedConnector[] };

export interface ConnectorsInput {
  /** The page's own checkout, through its narrowed System. */
  readonly nar: NarrowedSystem;
  readonly root: string;
  readonly budget: Budget;
  /** The installation's registries, as the gather read and judged them. */
  readonly registries: { readonly actions: ActionRegistry; readonly tenants: TenantRegistry };
}

const unreadAt = (sentence: string): ConnectorsSection => ({ kind: 'unread', sentence });
const spentReason = (budget: Budget): string | null => {
  budget.checkTime();
  return budget.spentReason();
};

/** The registry text, judged by the core's parser. Anything the parser does not accept shows no connector, in one fixed sentence. */
function judgeText(text: string, registries: ConnectorsInput['registries']): ConnectorsSection {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return unreadAt(REGISTRY_NOT_ACCEPTED);
  }
  const parsed = parseConnectorRegistry(raw, { actions: registries.actions, tenants: registries.tenants });
  if (!parsed.ok) return unreadAt(REGISTRY_NOT_ACCEPTED);
  const connectors = parsed.registry.connectors;
  return {
    kind: 'read',
    total: connectors.length,
    listed: connectors.slice(0, CONNECTOR_SHOWN).map((c) => ({ connectorId: c.connectorId, domain: c.domain })),
  };
}

/** The registry file of this checkout, read within the allowance. Absent is "recorded nowhere" only when the look completed and the allowance was not spent. */
function readRegistry(input: ConnectorsInput): ConnectorsSection {
  const { nar, budget } = input;
  const before = spentReason(budget);
  if (before !== null) return unreadAt(inFull(before));
  const path = join(input.root, ...REGISTRY_PATH);
  const st = nar.fileState(path);
  const afterLook = spentReason(budget);
  if (afterLook !== null) return unreadAt(inFull(afterLook));
  if (st.kind === 'nothing') return { kind: 'absent' };
  if (st.kind !== 'file' || st.links !== 1) return unreadAt(REGISTRY_LINK);
  if (st.size > MAX_READ_BYTES) return unreadAt(REGISTRY_TOO_LARGE);
  const text = nar.sys.readText(path);
  const afterRead = spentReason(budget);
  if (afterRead !== null) return unreadAt(inFull(afterRead));
  if (text === null) return unreadAt(REGISTRY_UNREADABLE);
  // The size was checked before the read; a file replaced by a larger one in between is refused here.
  if (Buffer.byteLength(text, 'utf8') > MAX_READ_BYTES) return unreadAt(REGISTRY_TOO_LARGE);
  return judgeText(text, input.registries);
}

/**
 * The Connectors section's state for this checkout. A throw is never shown: it gives the allowance's sentence when the allowance is
 * spent, otherwise the fixed unreadable sentence. The allowance is read again through its own guard, so a clock that throws again
 * still gives the fixed sentence.
 */
export function connectorsSectionOf(input: ConnectorsInput): ConnectorsSection {
  try {
    return readRegistry(input);
  } catch {
    try {
      const why = spentReason(input.budget);
      return unreadAt(why === null ? REGISTRY_UNREADABLE : inFull(why));
    } catch {
      return unreadAt(REGISTRY_UNREADABLE);
    }
  }
}

/** One line of the section: its words, and whether it says something was not read or left out (the pill's rule). */
interface Line {
  readonly text: string;
  readonly incomplete: boolean;
}
const line = (text: string, incomplete = false): Line => ({ text, incomplete });

/** The lines of the section, in their order. ONE function builds them, so the words and the pill's flag cannot disagree. */
function linesOf(section: ConnectorsSection | undefined): Line[] {
  const out: Line[] = [line(CONNECTORS_INTRO)];
  // An unidentified checkout says so (flagged, as Workers does), and the two Always lines are still given below.
  if (section === undefined) out.push(line(NOT_IDENTIFIED, true));
  else if (section.kind === 'absent') out.push(line(NO_REGISTRY_FILE));
  else if (section.kind === 'unread') out.push(line(section.sentence, true));
  else if (section.total === 0) out.push(line(NONE_REGISTERED));
  else {
    out.push(line(section.total === 1 ? "1 connector is registered in this checkout's connector registry." : `${section.total} connectors are registered in this checkout's connector registry.`));
    for (const c of section.listed) {
      const id = ID_SHAPE.test(c.connectorId) ? c.connectorId : ID_HIDDEN;
      const domain = ID_SHAPE.test(c.domain) ? c.domain : DOMAIN_HIDDEN;
      out.push(line(`${id}, domain ${domain}.`));
    }
    const left = section.total - section.listed.length;
    if (left > 0) out.push(line(`${left === 1 ? '1 connector' : `${left} connectors`} past the limit of ${CONNECTOR_SHOWN} ${left === 1 ? 'is' : 'are'} left out.`, true));
  }
  out.push(line(ALWAYS_REGISTERED), line(ALWAYS_NOT_LISTED));
  return out;
}

function renderConnectors(section: ConnectorsSection | undefined): { readonly html: string; readonly incomplete: boolean } {
  const lines = linesOf(section);
  const body = lines.map((l) => `<p class="${l.incomplete ? 'warn' : 'muted'}">${shown(l.text)}</p>`).join('');
  return { html: `<section id="connectors"><h2>Connectors</h2>${body}</section>`, incomplete: section !== undefined && lines.some((l) => l.incomplete) };
}

/** True when the Connectors section says something was not read or left out (the page's amber pill). Same lines as the section's own text. */
export function connectorsIncomplete(section: ConnectorsSection | undefined): boolean {
  return renderConnectors(section).incomplete;
}

/** The Connectors section. Its words are the same on the owner's page and the phone copy. */
export function connectorsBlock(section: ConnectorsSection | undefined): string {
  return renderConnectors(section).html;
}
