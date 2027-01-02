# 03 — UI Spec (Control Center design system)

Source of truth: `projectos/control-center/src/styles.css`, lines 23–120 (2,961 lines in total; one
file; no Tailwind, no component library). The values below are quoted from it. Do not invent new
values; reuse these tokens.

## 1. Themes

`src/owner/ShellTheme.tsx` sets `data-shell` on the root element:
- `standard` (default, light) or `command` (dark HUD);
- stored in localStorage `projectos.shell-theme`.

"Softer motion" sets `data-calm="1"` (localStorage `projectos.calm-motion`). It and
`prefers-reduced-motion` both stop all animation. `backdrop-filter` is banned.

## 2. Colour tokens

| Token | Standard (`:root`) | Command (`[data-shell='command']`) |
|---|---|---|
| `--bg` | `#eceef0` | `#050914` |
| `--rail` | `#e4e7ea` | `#070c1c` |
| `--card` | `#ffffff` | `rgba(14,32,68,0.55)` |
| `--card-2` | `#f6f7f9` | `rgba(20,44,88,0.55)` |
| `--tile` | `#f0f2f4` | — |
| `--tab-on` | `#ffffff` | — |
| `--idle-soft` | `#e2e5e9` | — |
| `--line` | `rgba(17,24,31,0.14)` | `rgba(0,213,255,0.30)` |
| `--line-soft` | `rgba(17,24,31,0.085)` | `rgba(0,213,255,0.17)` |
| `--ink` | `#0f1519` | `#e2f7ff` |
| `--dim` | `#4a545d` | `#8fc0dd` |
| `--faint` | `#5e6772` (≥4.5:1 on all backgrounds) | `#6f9dbe` |
| `--acc` | `#2c6390` | `#00d5ff` |
| `--acc-hi` | `#35759f` | `#5ee6ff` |
| `--acc-ink` | `#ffffff` | `#02121c` |
| `--acc-soft` | `#e0e8f0` | — |
| `--acc-line` | `#a6bed4` | — |
| `--acc-grad` | `linear-gradient(180deg,#356f9d,#255579)` | `linear-gradient(180deg,#3ce4ff,#00a8d8)` |
| `--acc-edge` | `#1f4a6b` | — |
| `--ok` / `--ok-soft` | `#1c6543` / `#dfeae4` | `#00d5ff` / same at 0.14 alpha |
| `--warn` / `--warn-soft` | `#795009` / `#f3e9d6` | `#ff5ad9` / same at 0.14 alpha |
| `--crit` / `--crit-soft` | `#8b2e25` / `#f1dedb` | `#ff6f5e` / same at 0.14 alpha |
| `--badge-ink` | `#ffffff` | `#12021c` |
| `--hud` / `--hud-2` | — | `#00d5ff` / `#ff5ad9` |

**Shadows (standard):**
- `--shadow: 0 1px 1px rgba(15,21,25,0.04)`
- `--btn-shadow: 0 1px 1px rgba(15,21,25,0.10), inset 0 1px 0 rgba(255,255,255,0.22)`
- `--hero-shadow: 0 1px 1px rgba(15,21,25,0.05), 0 10px 28px rgba(15,21,25,0.07)`
- `--lift: none`

**Shadows (command):** glows, e.g.
`--btn-shadow: inset 0 1px 0 rgba(255,255,255,0.35), 0 0 22px rgba(0,213,255,0.45)`, and `--lift`
holds two radial gradients.

**Compatibility aliases** (for older screens only; do not use in new code): `--bg-panel`,
`--bg-elev`, `--text`, `--text-dim`, `--text-faint`, `--accent`, `--accent-dim`, `--mono`, `--sans`.

## 3. Typography

- **Fonts:** bundled, not loaded from the web (`public/fonts`): Barlow 400/500/700 and Barlow
  Condensed 400/600.
- **Families:**
  - `--font-body: Barlow, system-ui, -apple-system, 'Segoe UI', sans-serif`
  - `--font-heading: 'Barlow Condensed', …`
  - `--font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`
- **Rule:** all h1–h6 use `--font-body`. The condensed face was rejected on review.

| Style | Size / weight / tracking / line-height |
|---|---|
| Body | 15px / 400 / — / 1.6 |
| `h1.os-h1` | 36px / 600 / −0.035em / 1.12 |
| `.os-firstrun h1` | 40px / 600 / — / 1.08 |
| `.os-h2` | 22px / 600 / −0.028em |
| `.os-h3` | 14px / 600 |
| `.os-lede` | 15.5px |
| `.os-set-sub` | 14.5px |
| Dense UI text | 13px most common, then 12px and 14px; weight 600 most common |
| Command mode secondary, ghost and rail controls | mono, 11.5px, uppercase, tracking .13–.14em |

## 4. Spacing, radii, layout

- **No spacing tokens exist.** The values are hard-coded and must be reused as they are:
  - rail `308px`, padding `26px 18px`;
  - canvas padding `58px 72px 0`;
  - content column max `788px`, gap `42px`;
  - `.os-stack` gap `30px`;
  - `.os-plate` padding `32px`, radius `14px`.
- **Radii:** `--radius: 12px`, `--radius-sm: 8px`; also 999px (pills), 14, 10, 9 and 50%.
- **Breakpoints:** 1180, 1080, 900 (the rail stacks on top), 760, 640, 520.
- **Touch targets:** minimum 44px under `(pointer: coarse), (max-width: 520px)`.
- **Window:** 1200×820, minimum 900×600 (`src-tauri/tauri.conf.json`).

## 5. Core component states

| Component | Default | Hover / active | Disabled | Busy |
|---|---|---|---|---|
| `.os-pri` (primary button) | `--acc-grad` fill, `--btn-shadow`, 42–56px high depending on context, radius 8–12px | `filter: brightness(1.08)` / `translateY(1px)` | `opacity: .45` | label swaps ("Working…", "Storing…", "Stopping…"); an in-flight ref blocks double clicks; **no spinners** |
| `.os-sec` | transparent, `--line` border, radius 9px | — | `opacity: .45` | as above |
| `.os-ghost` | text only | — | `opacity: .45` | — |
| `.os-iconbtn` | 40×40, radius 9px, `.on` state | — | `opacity: .45` | — |
| `.os-input` / `.os-select` | 46px high | focus ring | — | — |
| `.os-tabs` / `.os-tab` | 36px high | `aria-selected` | — | — |
| Status dot | always next to a word: working `--ok`, waiting `--warn`, blocked `--crit`, done `--acc`, ready/paused `--faint` | — | — | — |
| Chips and badges | `.xw-chip` (10px uppercase pill: working / held / complete / blocked); `.ocp-badge` (ok / warn / crit / mut) | — | — | — |
| Confirmation | inline (`.ocp-confirm`, `.xw-confirm`, `OwnerActionInbox` `role="alertdialog"`). Focus moves to the confirm button; Escape cancels; **no modals** | — | — | — |
| Messages | `.os-refusal` (`.failed` = error, `role=alert`), `.os-empty`, `.xw-empty`, `.os-toast` (3,000 ms) | — | — | — |

## 6. Known UI debt (do not copy)

- **Variables used but never defined:** `--os-accent`, `--os-line`, `--os-ink`, `--os-ink-dim`,
  `--os-inset`, `--os-mono`, `--warn-ink`.
- **Hard-coded dark colours in older screens:** `#0e131d`, `#10261c`, `#ff9a9a`.
- **Duplicate rule:** `.ocp-btn` is defined twice (lines 526 and 693).
- **Unstyled class:** `os-primary` (Files tab, "Add a file") has no CSS rule.
- **Missing docs:** the design handoff and `IMPLEMENTATION_ORDER` docs cited in the code are absent
  from the repo. The README's view list is stale.

## 7. The page's sections, the Costs section (UI-6a), the Activity section (UI-6b), the Workers section (UI-6c), and the Connectors and Research Centre sections (UI-6d)

The owner's page is one server-rendered page with no script. Its sections, in order, are: the summary (the decision count), the tiles (projects, the run, the running cost today, the latest AI work), the note box, "Needs your decision", the approved cards, "Your notes", "Status", "Costs", "Activity", "Workers", "Connectors", "Research Centre", "My projects" and "Recent decisions". The sidebar links to Inbox, Projects, Workers, Costs, Activity, Connectors and Research Centre, which are in-page anchors, and the phone bar links to Inbox, Projects and Workers. Every other entry says "Not wired yet". The phone copy shows the same sections and the same words, with no terminal commands.

**Costs** (`projectos/agent/src/ui/costs.ts`) shows what the checkout's files record, and nothing else:

- **AI work, as recorded.** For each project the page shows usage for (this checkout, and up to five `--status` projects of the same tenant): the calls in the newest seven usage day files, split into Builder and Reviewer, with subscription and metered counts, and turns and tokens where the record carries them. A subscription call has no price, so no money figure is shown for one, zero included.
- **Metered spend, as recorded.** From `.projectops/gatekeeper-ledger.json` in the project's checkout: the number of entries (each request counted once), the first and last entry dates, the recorded total in US dollars, and the amount dated today (UTC). Each entry's time is read by the core's strict helper, the same rule as the Activity section's times below, so a date that does not exist, an offset, a time without `Z` or an entry time that is not a time makes the whole ledger malformed. From `.projectops/gatekeeper.json`: the total, per-phase and per-day hard stops, followed by a sentence that says what the page did not check. Both files are read as they are on disk. The gatekeeper takes its limits from the committed copy of the configuration and checks far more of it, so the page shows what the file says, not what the gatekeeper enforces.
- **What a figure promises.** A figure is shown only when the amount's own characters in the file are plain digits (no sign, fraction, exponent or leading zero) and its value is a whole number of micro-dollars that a number holds exactly. The characters are checked because the JSON reader rounds a number before any check on its value. A file with any other amount, or whose amounts add up past the exact range, gives no amount at all. A figure is cut by whole-number division, never rounded. The case this closes is a file edited by hand or damaged; the gatekeeper itself writes plain digits. When a file writes the same field twice in one object, the last one is the value read (as for the gatekeeper), and only that one's characters are checked; an earlier one that was overwritten is not.
- **What a sentence promises.** Each sentence says only what the read established. "Could not be confirmed as a plain file with one name" covers a link, a folder, a shared name and a look that failed, without saying which.
- **The tile "running cost today".** This checkout's metered amount dated today (UTC), shown only when its ledger was read whole. Otherwise the tile says why, and shows no figure.

Each part fails on its own, in these words:

| Case | Words on the page |
|---|---|
| No usage folder, or no day file in it | No usage day file is recorded for this project. |
| No day file, and names the usage read counted as not a day file of today or earlier | No usage day file is recorded for this project. 1 name in its usage folder is not a day file of today or earlier; this page reads day files only. / 2 names in its usage folder are not day files of today or earlier; this page reads day files only. (a plain line; not amber; not a lower bound) |
| A day file read in full, and names the usage read counted as not a day file of today or earlier | The figures are shown as usual, then: 1 name in its usage folder is not a day file of today or earlier; this page reads day files only. / 2 names ... are not day files ... (a plain line after the figures; not amber; not a lower bound; Costs' own incomplete check does not flag it) |
| The usage section itself was not read | Not read: (the usage reader's own reason, said once) |
| No ledger file | Ledger absent: no metered spend is recorded in this checkout. |
| An amount in the ledger is not written as plain digits | Not read: an amount in the ledger is not written as plain digits, or its characters could not be checked, so no amount is shown. |
| A hard stop is not written as plain digits | Not read: a hard stop in the gatekeeper configuration is not written as plain digits, or its characters could not be checked, so its hard stops are not shown. |
| Ledger cannot be read, is malformed, could not be confirmed as a plain file with one name, or is too large (before or after the read) | Not read: (the reason; the fixed sentences are the constants at the top of `costs.ts`) |
| An entry's time is not readable by the strict rule (30 February, 24:00, no `Z`, an offset, no seconds, a lower-case `z`, four fraction digits, or a number) | Not read: the ledger is malformed (not JSON, no entries list, or an entry with a missing or invalid field), so no amount is shown. |
| No entry dated today | No metered spend recorded today. |
| No configuration file | No gatekeeper configuration file is recorded, so no hard stops are shown. |
| Ledger amounts add up past the exact range | Not read: the amounts in the ledger add up to more than this page can show exactly, so no amount is shown. |
| Configuration cannot be read, or a stop is missing or not a whole exact number | Not read: the gatekeeper configuration could not be read, so its hard stops are not shown. |
| Configuration is not version 1.0.0 | Not read: the gatekeeper configuration is not version 1.0.0, so its hard stops are not shown. |
| Configuration is not enabled | The stops are shown, then: The gatekeeper is not enabled in that file. |
| The read allowance is spent, before, during or after a read, or while a `--status` project's folder is being looked at or bound (the allowance is said before "not a real checkout" or "not bound") | Not read in full: the page ran out of its allowance ... |
| A `--status` project whose folder is not bound to its registry line, or is not registered | Not read: ... (the reason is the constant in `costs.ts`) |

A project whose ledger or configuration is not read in full turns the status pill amber. Names in the usage folder that are not day files of today or earlier are outside the reading scope: Costs states them as a plain line, and does not count them as a lower bound. Costs' own incomplete check does not flag them. The page's status pill can still be amber for them, through the usage tile's rule (`usage.ts`, unchanged here: FU2-F1). Nothing in this section writes, and no money is converted.

**Activity** (`projectos/agent/src/ui/activity.ts`, UI-6b) lists what the records in this checkout's files say, newest first, at most 30 rows. It reads three sources and writes nothing:

- gatekeeper decision files in `.projectops/gatekeeper-decisions/`, one row each: the decision value and the phase id, at the decision's UTC time;
- governed run start files in `.projectops/execution/`, only names ending `.invocation.json` (other names there are other kinds and are ignored without a word): the phase id and the worker id, at the start's UTC time;
- the owner's notes, as the gather already read them (the notes folder is not read again): one row per note, "Owner note recorded.", at the note's time. A note's words are never shown.

Each row is a UTC time and one fixed sentence. No free text from a record is shown: not a decision's reason, a brief, a note's words or `decidedBy`, and no file name or path.

**What is checked in a record, and nothing more.** A decision record is read only if its `schemaVersion` is the core's decision schema version, its `recordKind` is `gatekeeper-decision-evidence`, and each of `decisionId`, `projectId`, `phaseId`, `decision`, `reason`, `decidedBy` and `decidedAt` is a string; its `projectId` must be this page's project, and its `decidedAt` a readable time. A run start record is read only if its `schemaVersion` is `1.0.0` and each of `invocationId`, `createdAt`, `projectId`, `phaseId`, `sessionId`, `workerId` and `workerKind` is a string; its `projectId` must be this page's project, and its `createdAt` a readable time. Of a note, only its time is read here (the gather checks the rest). No other field of a record is checked, and a record is not checked against the full shape its writer gives it.

**Times.** A time is read only by the core's strict helper, `utcInstantMs`: `YYYY-MM-DDTHH:MM:SS`, an optional fraction of one to three digits, then an uppercase `Z`, and a calendar date that exists. A date that does not exist (30 February, 31 April), `24:00:00`, an offset such as `+02:00`, a time without seconds, a lower-case `z` and a leading space are not readable: the record is counted as without a readable time.

**Raw text.** A record is read as the bytes on disk. In a record that writes a field twice, the last value is the one read. A key written with a unicode escape is read as the key it spells. A byte order mark, or any text after the object, makes the file not one JSON value, so it is counted as could not be read. The size limit is checked in bytes after the read, so a file that grows between the look and the read is refused.

An identifier is shown only when it matches `^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$`; otherwise the words "an id this page cannot show" stand in for it. The section says, under its heading, that these are the records in the files of this checkout as they are on disk, that a run start record does not say how the run ended, and that a decision record does not say the work was done. A source that was not read in full shows no rows at all, and says why; the other sources still show theirs. An exception raised while a source is read shows no rows for that source, and its own line says so in fixed words; the exception's text is never shown. When any source is not read in full, the section says the list is not complete, and the status pill turns amber.

**Counts.** Each source's count line says how many of its files were read (`Gatekeeper decision files: N read.`, `Run start files: N read.`), then one line for each kind of record left out. The notes count is the number of notes the section holds (`Owner notes: N read.`). There is no separate count of listed records: the rows are the listed records, and the limit line says how many of them are left out.

**Failure lines.** Every failure line names its source: `<source>: not read: <reason>.`, or `<source>: not read in full: <reason>.` for the allowance. The source names are `Gatekeeper decision files`, `Run start files` and `Owner notes`. No path and no file name is printed.

Each case has its own words on the page:

| Case | Words on the page |
|---|---|
| A decision record | A gatekeeper decision record says (the decision value) for phase (the phase id). |
| A decision value this page does not know | A gatekeeper decision record says a value this page does not know for phase (the phase id). |
| A phase or worker id that does not match the shape | (the id replaced by) an id this page cannot show |
| A run start record | A run start record names phase (the phase id) and worker (the worker id). |
| An owner note | Owner note recorded. |
| No decision folder, or no run start folder | No gatekeeper decision is recorded in this checkout. / No governed run start is recorded in this checkout. |
| The files read from each source, and the notes held | Gatekeeper decision files: N read. / Run start files: N read. / Owner notes: N read. |
| A record that is not JSON, not an object, lacks a field, has a field of the wrong type, or has another schema version or record kind | N records could not be read and are not listed. |
| A record of another project | N records of another project are not listed. |
| A record with no readable time (the time rule above) | N records without a readable time are not listed. |
| A decisions or run start folder whose look fails, or that is a link, a junction or a file | Gatekeeper decision files: not read: its folder could not be confirmed as a plain folder (it may be a link, a junction or not a folder), so it is not read. (Run start files for the run folder.) |
| A folder that cannot be listed | Gatekeeper decision files: not read: its folder could not be listed, so it is not read. |
| A folder the System refuses for its size (the System's own message, matched exactly) | Gatekeeper decision files: not read: its folder holds more than 2000 entries, so it is not read. |
| More than 400 names in the run folder end in `.invocation.json` | Run start files: not read: more than 400 names in the execution folder end in .invocation.json, so none is read. |
| A record file not confirmed as a plain file with one name, larger than 1 MiB, or not readable | Gatekeeper decision files: not read: a record file is not confirmed as a plain file with one name, is larger than this page reads, or could not be read, so this source shows no rows. (Run start files for the run folder.) |
| A source whose reading throws (its own exception, never shown) | Gatekeeper decision files: not read: its files could not be read, so this source shows no rows. (Run start files for the run folder.) |
| More notes recorded than the 20 the page keeps | Owner notes: not read: more notes are recorded than the 20 the page keeps, so none is listed. |
| The notes not read, for any reason: the gather's read failure or its allowance | Owner notes: not read: it could not be read; the reason is under "Your notes". |
| The notes total recorded does not match the number of notes held (and is 20 or fewer) | Owner notes: not read: the number of notes held does not match the recorded count, so none is listed. |
| The read allowance spent, before, during or after a look or a read | (the source's name): not read in full: (the allowance's reason). |
| More than 30 rows | Showing 30 of N rows. M rows are left out by the limit of 30 (M is 1: "1 row is left out"). |
| No row from the records read | No row is listed from the records read. |
| Any source not read in full | The list is not complete: a source was not read in full, and that source shows no rows. |
| The page could not identify its checkout | Not read: this page could not identify its checkout. |

The rows are ordered by time, newest first; a tie is ordered by source (decision, then note, then run start), then by the record's own id, so the same files always give the same list. The section is the same on the owner's page and the phone copy. Nothing in it says a run finished, succeeded or completed, or that work was approved.

**Workers** (`projectos/agent/src/ui/workers.ts`, UI-6c, first slice) lists the workers in this checkout's project configuration, one card each, in the file's order, at most 20. It reads, from `.projectops/project-config.json` as it is on disk (not as committed), only three things under `execution`: `workers`, which must be an array whose entries are objects with a string `workerId` and a string `kind` (any other entry is counted as unreadable); and `defaultWorkerId` and `reviewerWorkerId`, each read only when it is a string (otherwise no role is shown for it). Nothing else in the file is read or judged, and the page says nothing about the rest of it. Each card shows the id and the kind, each only when it matches `^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$` (otherwise the words "a worker whose id this page cannot show" or "a kind this page cannot show" stand in), the role the file gives it, and the calls recorded for that id in the usage day files the page already reads (the same read as Latest AI work and Costs, read once). A worker's `command`, `args` and `notes` are never read for display and never shown; no model name, money figure or file name is shown; and nothing says whether a worker is working, available or in use, because no liveness record exists.

**The usage figures.** The usage read takes the newest seven day files of each project, at most 20,000 lines of each and a file of at most 1 MiB, checked before the read and again after it (a file over the bound after the read is excluded whole and counted as not read in full). A call figure counts this project's records with a strict UTC start time; a start that does not exist (for example 30 February) is given no date, and the record is not counted. A record with an absent, empty or non-text `workerId` counts as no usable worker id. Two records of one worker with the same start time: the first one met is kept (day files newest first, lines in file order); a later start always replaces an earlier one. "Latest call" is the record's own `ok`: "ended without an error", "ended with an error", or "how it ended is not recorded" when the record does not say. A file name that is a `.jsonl` name but not a day file up to today is counted as ignored and not read. At most 50 distinct worker ids are tracked per project: a 51st distinct id marks the project as over (no per-worker figure is shown), and a repeat of a tracked id does not.

**A partial read.** A usage read is partial when a selected day file was not read in full (unreadable, a link, or over 1 MiB), a line was skipped (not a usage record, or no strict UTC time), or a line was past the 20,000-line bound. A read with no selected day file read at all says so, and does not say a lower bound. The latest call of a partial read is "Latest call found in the files read started ..."; a complete read says "Last recorded call started ...".

**What is printed, for every state.** The configuration's own line comes first (no file, not read, no list, empty list); then the usage lines (the calls part), which are printed in every configuration state; then the cards, and the lines about the entries (unreadable, repeated, left out). Each line is printed once. The pill turns amber exactly when a line the section prints is flagged as saying something was not read in full or left out: no other line makes it amber. A missing section (the page did not identify its checkout) is not judged by the section: the page's own pill rule covers it, as it does for the usage section.

**Amber causes, exactly.** The pill is amber when the section prints one of these: the configuration is not read (not JSON, too large, not a plain file with one name, a look or read that failed, or the allowance spent); an entry of the workers list could not be read; more than 20 workers are listed (the rest are left out); the usage read is not available for this page, its project is not read, or its usage read failed (the allowance spent or a failure inside the read); no selected day file could be read; the usage day files were read in part (a lower bound); or more than 50 worker ids appear. Not amber: no configuration file; no list; an empty list; no usage day file; ignored names; calls with no usable worker id; calls under an id the configuration does not list; repeated ids. The section is the same on the owner's page and the phone copy.

Each case has its own words on the page:

| Case | Words on the page |
|---|---|
| No configuration file | No project configuration file is recorded in this checkout. (muted; not amber) |
| Configuration not a plain file with one name (a link, a junction, a folder, a shared name, or a look that failed) | The project configuration could not be confirmed as a plain file with one name (it may be a link, a junction, a folder or shared with another name), so it is not read. (amber) |
| Configuration larger than the page reads (before or after the read) | The project configuration is larger than this page reads, so it is not read. (amber) |
| Configuration read back as nothing, or a throw from the read | The project configuration could not be read, so its workers are not shown. (amber) |
| Configuration not JSON, or not an object | The project configuration is not JSON, or is not an object, so its workers are not shown. (amber) |
| No workers list, or the list is not an array | The project configuration holds no workers list. (muted; not amber) |
| Empty list | No worker is listed in the project configuration. (muted; not amber) |
| Allowance spent before, during or after a look or a read of the configuration | Project configuration not read in full: (the allowance's reason). (amber) |
| Entries that are not objects, or lack a string id or kind | 1 entry in the workers list could not be read and is not shown. / N entries in the workers list could not be read and are not shown. (amber) |
| Worker id repeated among the entries read | 1 worker id is listed more than once among the entries read. / N worker ids are listed more than once among the entries read. (muted; not amber) |
| More than 20 workers listed | 1 worker listed past the limit of 20 is left out. / N workers listed past the limit of 20 are left out. (amber; the first 20 have cards) |
| Id or kind not in the shape | a worker whose id this page cannot show / a kind this page cannot show (in the card heading or the kind line) |
| Default and reviewer roles | Default builder in this file. / Configured reviewer in this file. / No role is set for it in this file. |
| Card, calls recorded for the id (read in full or in part) | N calls recorded in the day files read. (1: "1 call recorded in the day files read.") |
| Card, latest call, read in full | Last recorded call started (date and time, UTC); it ended without an error. (or "...ended with an error." / "...how it ended is not recorded.") |
| Card, latest call, read in part | Latest call found in the files read started (date and time, UTC); (the same outcome words) |
| Card, no call for the id, read in full | No call recorded in the day files read. |
| Card, no call for the id, read in part | No call was found in the part that was read. |
| Card, no usage day file read (no usage folder, or no day file in it) | No usage day file was read for this project. |
| Card, no selected day file could be read | None of the N usage day files selected could be read. (1: "The one usage day file selected could not be read."; amber) |
| Card, more than 50 worker ids | Per-worker call figures are not shown (see the note above the cards). (amber) |
| Section: a day file read in full and another not (a lower bound) | Day files not read in full, so every call figure is a lower bound. (amber; printed once, above the cards) |
| Section: no selected day file could be read | None of the N usage day files selected could be read. (1: "The one usage day file selected could not be read."; amber) |
| Section: no usage day file read | No usage day file was read for this project. (muted; not amber) |
| Section: names in the usage folder that are not day files of today or earlier | N names in its usage folder are not day files of today or earlier; this page reads day files only. (1: "1 name in its usage folder is not a day file of today or earlier; this page reads day files only."; muted; not amber; not a lower bound) |
| Section: calls that carry no usable worker id | N calls in the day files read carry no usable worker id (none, empty, or not text). (1: "1 call in the day files read carries no usable worker id (none, empty, or not text)."; muted; not amber) |
| Section: calls under an id that no readable entry of the configuration lists, when the configuration is read (an empty list or only unreadable entries included; not printed when the configuration is not read or more than 50 ids appear) | N calls in the day files read are recorded under a worker id for which no readable worker entry was found in this file. (1: "1 call in the day files read is recorded under a worker id for which no readable worker entry was found in this file."; muted; not amber) |
| Section: the same calls, when no configuration file is recorded or the file holds no workers list (not printed when more than 50 ids appear) | N calls in the day files read are recorded under a worker id, and no workers list was read for this checkout. (1: "1 call in the day files read is recorded under a worker id, and no workers list was read for this checkout."; muted; not amber) |
| Section: more than 50 distinct worker ids in the day files | More than 50 worker ids appear in the day files, so per-worker figures are not shown. (amber) |
| Usage read not available (the page did not identify its checkout, so the usage section is missing) | Calls not read: this page could not identify its checkout. (amber) |
| Usage read failed, or its project not read | Calls not read: (the usage reader's reason), or Calls not read in full: (the allowance's reason). The usage reader's reasons are "no installation state folder can be established", "the page clock could not be read", "the usage folder could not be confirmed as a plain folder (it may be a link, a junction or not a folder), so it is not read" (a look that threw or could not confirm a plain folder, the same for the usage root and for a project's folder), "its usage could not be read, so it is not read", "its usage folder could not be listed" and the allowance's reason; "its usage was not read" when the project is not in the read. (amber) |
| Always | Calls made outside a project (research calls) are not in these files. |
| The page did not identify its checkout (the section is missing) | Not read: this page could not identify its checkout. (amber in the section's own line; the pill is the page's own rule) |

Two sentences are never printed together: "No call recorded" and "No call was found in the part that was read" (one per card, by whether the read was complete); "No usage day file was read for this project" and the lower bound; the "Last recorded call" and the "Latest call found in the files read" wording. A failure line always names its part ("Calls not read", "Project configuration not read in full").

**Connectors** (`projectos/agent/src/ui/connectors.ts`, UI-6d) lists the connectors registered in THIS checkout's connector registry, `projectos/connectors/registry.json` under the checkout root, as the file is on disk. The core reads that file nowhere in code (the committed registry is read by tests at the same relative path), so the page uses that path as the file's place in a checkout. The file is read through the page's narrowed System and the shared allowance, with the same checks as the project configuration: the allowance before the look, after the look and after the read; a plain file with one name; at most 1 MiB, checked again after the read. A throw is never shown. The text is parsed by the core's own `parseConnectorRegistry`, with the installation's action and tenant registries the gather has already read. A registry the parser refuses shows no connector, and the parser's own words are never shown.

For each connector the page shows its `connectorId` and its `domain` (the registry has no kind or type field; `domain` is the closest, and it is a fixed list), each only when it matches `^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$`; otherwise the fixed words stand in. Never shown: scopes, secret references, data categories, actions, release records, notes, or any other field. At most 20 connectors are listed; the rest are counted.

| Case | Words on the page |
|---|---|
| No registry file | No connector registry file is recorded in this checkout. (muted; not amber) |
| Not a plain file with one name (a link, a junction, a folder, a shared name, or a look that failed) | The connector registry could not be confirmed as a plain file with one name (it may be a link, a junction, a folder or shared with another name), so it is not read. (amber) |
| Larger than the bound (before or after the read) | The connector registry is larger than this page reads, so it is not read. (amber) |
| Read back as nothing, or a throw from the read | The connector registry could not be read, so no connector is shown. (amber) |
| Not JSON, or refused by the core's parser | The connector registry is not in the form this page reads, so no connector is shown. (amber) |
| Allowance spent before, during or after a look or a read | Connector registry not read in full: (the allowance's reason). (amber) |
| Accepted, no connector | No connector is registered in this checkout's connector registry. (muted; not amber) |
| Accepted, one connector | 1 connector is registered in this checkout's connector registry, then one line: `<connectorId>, domain <domain>.` (muted) |
| Accepted, more than one connector | N connectors are registered in this checkout's connector registry, then one line per connector, up to 20 (muted) |
| More than 20 connectors | N connectors past the limit of 20 are left out. / 1 connector past the limit of 20 is left out. (amber) |
| An id or domain that does not match the shape (the parser refuses such values itself, so this is a second check) | a connector whose id this page cannot show / a domain this page cannot show, in place of the value |
| Always | A connector listed here is registered in the file. This page does not check whether it is signed in or working. / Possible connectors that are not registered are not shown. (muted) |
| Checkout not identified | Not read: this page could not identify its checkout. (its line is amber; the section is not counted here, as Workers, and the page's own rule covers it; the two Always lines are still given) |

**Research Centre** (`projectos/agent/src/ui/research.ts`, UI-6d) lists the research call records in the usage day files of this installation. A research call is metered with role `researcher` and no project and no tenant (`researchCallMeta`, `usage/record.ts`), so its record sits in the usage folder keyed `no-tenant__no-project`, not in any project's folder. That folder is read LAST in the gather (`researchUsageOf`, `usage.ts`), after Costs, Activity, Workers and Connectors, with the same bounded reader as a project's folder: the newest seven day files, at most 20,000 lines of each, a file of at most 1 MiB, and the allowance checked before the look, after the look and after the read. The research read can therefore only use the allowance the other sections left, and it never makes another section "not read in full". The figures cover this installation's research folder, not only this checkout's, and the page says so. The Workers sentence "Calls made outside a project (research calls) are not in these files" is true of Workers' files and is kept as written.

What is counted: records with the research role, a strict UTC start time and the no-project key. A record with another project key in that folder is left out and is not counted. The section counts records, not runs: a repeated line is a second record. The latest record is the one with the latest strict start. A later start replaces an earlier one, and an equal start keeps the record met first (the newest day file is read first). Its outcome is that record's own `ok`. Prompts, answers, session ids, worker ids, model names and money are never shown.

| Case | Words on the page |
|---|---|
| Checkout not identified | Not read: this page could not identify its checkout. (its line is amber; the section is not counted for the page's pill, as Workers, and the Always lines are still given) |
| Usage read not available (no installation state folder, or the page clock not read) | Research calls not read: (the read's reason). (amber) |
| Research folder not a plain folder, or not read (a look, a read or a throw) | Research calls not read: (the reader's reason). (amber) |
| Research folder not read in full (the allowance, before, during or after a look or a read) | Research calls not read in full: (the allowance's reason). (amber) |
| Research folder listing refused by the allowance | Research calls not read: (the allowance's reason), with no "in full", as the reader words a refused listing. (amber) |
| No usage folder for research, or no day file in it | No usage day file was read for research call records. (muted; not amber) |
| No selected day file could be read | The one usage day file selected could not be read. / None of the N usage day files selected could be read. (amber) |
| No record, read in full | No research call record is in the day files read. (muted) |
| No record, read in part | No research call record was found in the day files read. (muted; the lower-bound line is amber) |
| N records, read in full | 1 research call record is in the day files read. / N research call records are in the day files read. (muted) |
| N records, read in part | 1 research call record found in the day files read. / N research call records found in the day files read. (muted) |
| The latest record, read in full | Latest research call record found started (date and time, UTC); it ended without an error. / ...; it ended with an error. / ...; how it ended is not recorded. (muted) |
| The latest record, read in part | Latest research call record found in the day files read started (date and time, UTC); (the same outcome words). (muted) |
| A day file not read in full, or a line skipped or past the bound | Day files not read in full, so every research figure is a lower bound. (amber) |
| A name in the folder that is not a day file of today or earlier | 1 name in that folder is not a day file of today or earlier; this page reads day files only. / N names in that folder are not day files of today or earlier; this page reads day files only. (muted; not amber, as Workers and Costs) |
| Always | Research calls are recorded without a project or a tenant, so these figures cover this installation's research usage folder, not only this checkout's. / Only the newest 7 day files of that folder are read. / Counted: records with the research role, a strict UTC start time and no project. / This counts recorded calls only. Research questions and answers are not shown here. (muted) |

**Amber causes, exactly, for the two sections.** The Connectors section is amber when it prints a registry that is not a plain file with one name, larger than the bound, unreadable, not in the form the page reads, read in part because of the allowance, or with more than 20 connectors left out. The Research Centre is amber when it prints a research read that is not available, a research folder that is not read (in full or at all, including a listing the allowance refuses), a day file that could not be read, or a lower bound. Neither section is amber for a missing file, an empty registry, a zero count read in full, or a name that is not a day file. This is invariant I2 for these two sections: a sentence that says a selected file or part was not read is amber; names outside the reading scope are stated, not amber. The page's pill turns amber on either section's flag. When a section is not identified, the page's own checkout rule covers it, as for Workers.
