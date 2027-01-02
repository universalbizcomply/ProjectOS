/**
 * "Research Centre" on the owner's page (UI-6d, Standard tier): the research runs RECORDED in the usage files, and nothing else.
 * READ-ONLY. It takes the usage read of the same gather and makes no read of its own.
 *
 * WHERE RESEARCH RUNS ARE RECORDED. A research call is metered with role `researcher` and NO project (`researchCallMeta` in
 * usage/record.ts), so its day file sits in the usage folder keyed `no-tenant__no-project`, not in any project's folder. The usage
 * read (usage.ts) reads that folder with the same bounded reader as a project's folder, and keeps the researcher records' count and
 * latest strict UTC start. A research run is recorded without a project or a tenant, so the count is installation-wide: it covers every
 * research run recorded on this installation, whoever made it, and the page says so (NOT_TIED). It is a count, a latest start and
 * its outcome only; no content is read into the page.
 *
 * WHAT IS SHOWN. A count of the records with role `researcher` and a strict UTC start; the latest such start; and that record's own
 * `ok`, or "how it ended is not recorded" when the record does not say. Prompts, answers, session ids, worker ids, model names and
 * money are never shown. A failure is never shown as a zero: each reason has its own sentence and turns the pill amber.
 */
import { shown } from './text.js';
import { utcStamp, type UsageProject, type UsageSection } from './usage.js';

export const RESEARCH_INTRO = 'The research runs recorded in the usage files this page reads, as the files are on disk.';
export const NOT_IDENTIFIED = 'Not read: this page could not identify its checkout.';
export const NO_DAY_FILE = 'No usage day file was read for research runs.';
export const NO_RUN_RECORDED = 'No research run is recorded in the usage files this page reads.';
export const NO_RUN_IN_PART = 'No research run was found in the files read.';
export const LOWER_BOUND = 'Day files not read in full, so every research figure is a lower bound.';
export const NOT_TIED = "Research runs are recorded without a project or a tenant, so this counts every research run recorded on this installation, not only this checkout's.";
export const ALWAYS_COUNTS = 'This counts recorded runs only. Research questions and answers are not shown here.';

/** The research section's state: the usage read is not available, the research folder is not read, or it is read (its own figures). */
export type ResearchSection = { readonly kind: 'none' } | { readonly kind: 'unread'; readonly sentence: string } | { readonly kind: 'read'; readonly project: UsageProject };

/** The research read of the gather. The usage read failed, or it is read: then the no-project folder's own figures, or the reason they are not read. */
export function researchSectionOf(usage: UsageSection | undefined): ResearchSection {
  if (usage === undefined) return { kind: 'none' };
  if (!usage.ok) return { kind: 'unread', sentence: failLine(usage.reason) };
  return { kind: 'read', project: usage.research };
}

/** A usage reason, as one failure line that names its part ("Research runs not read: ..."). The reader's leading "not read" is taken off once. */
function failLine(reason: string): string {
  const full = reason.startsWith('not read in full: ');
  const rest = reason.replace(/^not read( in full)?: /, '');
  return `Research runs not read${full ? ' in full' : ''}: ${rest}${rest.endsWith('.') ? '' : '.'}`;
}

const noneSelected = (n: number): string => (n === 1 ? 'The one usage day file selected could not be read.' : `None of the ${n} usage day files selected could be read.`);
const ignoredSentence = (n: number): string =>
  n === 1
    ? '1 name in the usage folder that holds research runs is not a day file of today or earlier, so it was not read.'
    : `${n} names in the usage folder that holds research runs are not day files of today or earlier, so they were not read.`;
/** A count of the runs found: "recorded" for a complete read, "found in the files read" for a partial one (the lower bound line says so). */
const countSentence = (n: number, partial: boolean): string =>
  partial
    ? n === 1
      ? '1 research run found in the files read.'
      : `${n} research runs found in the files read.`
    : n === 1
      ? '1 research run is recorded in the usage files this page reads.'
      : `${n} research runs are recorded in the usage files this page reads.`;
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
      const r = p.research;
      if (partial) out.push(line(LOWER_BOUND, true));
      if (r.calls === 0 || r.lastAt === null) out.push(line(partial ? NO_RUN_IN_PART : NO_RUN_RECORDED));
      else {
        out.push(line(countSentence(r.calls, partial)));
        const lead = partial ? 'Latest research run found in the files read started' : 'Latest research run found started';
        out.push(line(`${lead} ${utcStamp(r.lastAt)}; ${how(r.lastOk)}.`));
      }
    }
    // A name that is not a day file is not a partial read of the day files, so it is not amber (as Workers and Costs).
    if (p.ignored > 0) out.push(line(ignoredSentence(p.ignored)));
  }
  out.push(line(NOT_TIED), line(ALWAYS_COUNTS));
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
