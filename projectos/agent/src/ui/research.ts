/**
 * "Research Centre" on the owner's page (UI-6d, Standard tier): the research call records in the usage day files, and nothing else.
 * READ-ONLY. It takes the research read of the gather (researchUsageOf, in usage.ts), which the gather makes LAST, and makes no read
 * of its own.
 *
 * WHERE THE RECORDS ARE. A research call is metered with role `researcher` and NO project and NO tenant (`researchCallMeta` in
 * usage/record.ts), so its day file sits in the folder keyed `no-tenant__no-project`, not in any project's folder. The figures
 * therefore cover this INSTALLATION's research usage folder, not only this checkout's (INSTALLATION_SCOPE), and only the newest
 * USAGE_DAY_FILES day files of that folder are read (newestOnly).
 *
 * WHAT IS COUNTED. Records with the research role, a strict UTC start time and the no-project key (COUNTED). The section counts
 * records, not runs: a record is one line of a day file, and a repeated record is a second record. Prompts, answers, session ids,
 * worker ids, model names and money are never shown. A failure is never shown as a zero: each reason has its own sentence and
 * turns the pill amber.
 */
import { shown } from './text.js';
import { USAGE_DAY_FILES, utcStamp, type ResearchTally, type ResearchUsage, type UsageProject } from './usage.js';

export const RESEARCH_INTRO = 'The research call records in the usage day files this page reads, as the files are on disk.';
export const NOT_IDENTIFIED = 'Not read: this page could not identify its checkout.';
export const NO_DAY_FILE = 'No usage day file was read for research call records.';
export const NO_RUN_RECORDED = 'No research call record is in the day files read.';
export const NO_RUN_IN_PART = 'No research call record was found in the day files read.';
export const LOWER_BOUND = 'Day files not read in full, so every research figure is a lower bound.';
export const INSTALLATION_SCOPE = "Research calls are recorded without a project or a tenant, so these figures cover this installation's research usage folder, not only this checkout's.";
export const newestOnly = (n: number): string => `Only the newest ${n} day files of that folder are read.`;
export const COUNTED = 'Counted: records with the research role, a strict UTC start time and no project.';
export const ALWAYS_COUNTS = 'This counts recorded calls only. Research questions and answers are not shown here.';

/** The research section's state: the research read is not available (or the page did not identify its checkout), or it is read. */
export type ResearchSection =
  | { readonly kind: 'none' }
  | { readonly kind: 'unread'; readonly sentence: string }
  | { readonly kind: 'read'; readonly project: UsageProject; readonly research: ResearchTally };

/** The research section, from the research read of the gather. A read that is not available gives its failure line. */
export function researchSectionOf(usage: ResearchUsage | undefined): ResearchSection {
  if (usage === undefined) return { kind: 'none' };
  if (!usage.ok) return { kind: 'unread', sentence: failLine(usage.reason) };
  return { kind: 'read', project: usage.project, research: usage.research };
}

/** A read reason, as one failure line that names its part ("Research calls not read: ..."). The reader's leading "not read" is taken off once. */
function failLine(reason: string): string {
  const full = reason.startsWith('not read in full: ');
  const rest = reason.replace(/^not read( in full)?: /, '');
  return `Research calls not read${full ? ' in full' : ''}: ${rest}${rest.endsWith('.') ? '' : '.'}`;
}

const noneSelected = (n: number): string => (n === 1 ? 'The one usage day file selected could not be read.' : `None of the ${n} usage day files selected could be read.`);
/** Names in the folder that are not day files: counted and stated, not amber (outside what is read, not a partial read of the day files). */
const ignoredSentence = (n: number): string =>
  n === 1
    ? '1 name in that folder is not a day file of today or earlier; this page reads day files only.'
    : `${n} names in that folder are not day files of today or earlier; this page reads day files only.`;
/** A count of the records found: complete, or "found in the day files read" for a partial read (the lower bound line says so). */
const countSentence = (n: number, partial: boolean): string =>
  partial
    ? n === 1
      ? '1 research call record found in the day files read.'
      : `${n} research call records found in the day files read.`
    : n === 1
      ? '1 research call record is in the day files read.'
      : `${n} research call records are in the day files read.`;
const how = (ok: boolean | null): string => (ok === true ? 'it ended without an error' : ok === false ? 'it ended with an error' : 'how it ended is not recorded');

/** One line of the section: its words, and whether it says something was not read in full or left out (the pill's rule). */
interface Line {
  readonly text: string;
  readonly incomplete: boolean;
}
const line = (text: string, incomplete = false): Line => ({ text, incomplete });

/** The lines of the section, in order. ONE function builds them, so the words and the pill's flag cannot disagree. */
function linesOf(section: ResearchSection | undefined): Line[] {
  const out: Line[] = [line(RESEARCH_INTRO)];
  const s = section ?? { kind: 'none' as const };
  if (s.kind === 'none') out.push(line(NOT_IDENTIFIED, true));
  else if (s.kind === 'unread') out.push(line(s.sentence, true));
  else {
    const p = s.project;
    if (p.state === 'unread') out.push(line(failLine(p.reason), true));
    else if (p.state === 'absent' || p.dayFiles === 0) out.push(line(NO_DAY_FILE));
    else if (p.filesRead === 0) out.push(line(noneSelected(p.dayFiles), true));
    else {
      const partial = p.unreadFiles + p.skipped + p.capped > 0;
      const r = s.research;
      if (partial) out.push(line(LOWER_BOUND, true));
      if (r.calls === 0 || r.lastAt === null) out.push(line(partial ? NO_RUN_IN_PART : NO_RUN_RECORDED));
      else {
        out.push(line(countSentence(r.calls, partial)));
        const lead = partial ? 'Latest research call record found in the day files read started' : 'Latest research call record found started';
        out.push(line(`${lead} ${utcStamp(r.lastAt)}; ${how(r.lastOk)}.`));
      }
    }
    if (p.ignored > 0) out.push(line(ignoredSentence(p.ignored)));
  }
  out.push(line(INSTALLATION_SCOPE), line(newestOnly(USAGE_DAY_FILES)), line(COUNTED), line(ALWAYS_COUNTS));
  return out;
}

function renderResearch(section: ResearchSection | undefined): { readonly html: string; readonly incomplete: boolean } {
  const lines = linesOf(section);
  const body = lines.map((l) => `<p class="${l.incomplete ? 'warn' : 'muted'}">${shown(l.text)}</p>`).join('');
  // A section the page did not identify (no usage read) is covered by the page's own checkout rule, as Workers is.
  const identified = section !== undefined && section.kind !== 'none';
  return { html: `<section id="research"><h2>Research Centre</h2>${body}</section>`, incomplete: identified && lines.some((l) => l.incomplete) };
}

/** True when the Research Centre says something was not read in full or left out (the page's amber pill). Same lines as the section's own text. */
export function researchIncomplete(section: ResearchSection | undefined): boolean {
  return renderResearch(section).incomplete;
}

/** The Research Centre section. Its words are the same on the owner's page and the phone copy. */
export function researchBlock(section: ResearchSection | undefined): string {
  return renderResearch(section).html;
}
