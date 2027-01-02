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

## 7. The page's sections, and the Costs section (UI-6a)

The owner's page is one server-rendered page with no script. Its sections, in order, are: the summary (the decision count), the tiles (projects, the run, the running cost today, the latest AI work), the note box, "Needs your decision", the approved cards, "Your notes", "Status", "Costs", "My projects" and "Recent decisions". The sidebar links to Inbox, Projects and Costs, which are in-page anchors. Every other sidebar entry says "Not wired yet". The phone copy shows the same sections and the same words, with no terminal commands.

**Costs** (`projectos/agent/src/ui/costs.ts`) shows what the checkout's files record, and nothing else:

- **AI work, as recorded.** For each project the page shows usage for (this checkout, and up to five `--status` projects of the same tenant): the calls in the newest seven usage day files, split into Builder and Reviewer, with subscription and metered counts, and turns and tokens where the record carries them. A subscription call has no price, so no money figure is shown for one, zero included.
- **Metered spend, as recorded.** From `.projectops/gatekeeper-ledger.json` in the project's checkout: the number of entries (each request counted once), the first and last entry dates, the recorded total in US dollars, and the amount dated today (UTC). From `.projectops/gatekeeper.json`: the total, per-phase and per-day hard stops, followed by a sentence that says what the page did not check. Both files are read as they are on disk. The gatekeeper takes its limits from the committed copy of the configuration and checks far more of it, so the page shows what the file says, not what the gatekeeper enforces.
- **What a figure promises.** A figure is shown only when the amount's own characters in the file are plain digits (no sign, fraction, exponent or leading zero) and its value is a whole number of micro-dollars that a number holds exactly. The characters are checked because the JSON reader rounds a number before any check on its value. A file with any other amount, or whose amounts add up past the exact range, gives no amount at all. A figure is cut by whole-number division, never rounded. The case this closes is a file edited by hand or damaged; the gatekeeper itself writes plain digits. When a file writes the same field twice in one object, the last one is the value read (as for the gatekeeper), and only that one's characters are checked; an earlier one that was overwritten is not.
- **What a sentence promises.** Each sentence says only what the read established. "Could not be confirmed as a plain file with one name" covers a link, a folder, a shared name and a look that failed, without saying which.
- **The tile "running cost today".** This checkout's metered amount dated today (UTC), shown only when its ledger was read whole. Otherwise the tile says why, and shows no figure.

Each part fails on its own, in these words:

| Case | Words on the page |
|---|---|
| No usage folder, or no day file in it | No usage day file is recorded for this project. |
| No day file, and names the usage read counted as not a day file of today or earlier | No usage day file is recorded for this project. (the count of names) ... not read. |
| The usage section itself was not read | Not read: (the usage reader's own reason, said once) |
| No ledger file | Ledger absent: no metered spend is recorded in this checkout. |
| An amount in the ledger is not written as plain digits | Not read: an amount in the ledger is not written as plain digits, or its characters could not be checked, so no amount is shown. |
| A hard stop is not written as plain digits | Not read: a hard stop in the gatekeeper configuration is not written as plain digits, or its characters could not be checked, so its hard stops are not shown. |
| Ledger cannot be read, is malformed, could not be confirmed as a plain file with one name, or is too large (before or after the read) | Not read: (the reason; the fixed sentences are the constants at the top of `costs.ts`) |
| No entry dated today | No metered spend recorded today. |
| No configuration file | No gatekeeper configuration file is recorded, so no hard stops are shown. |
| Ledger amounts add up past the exact range | Not read: the amounts in the ledger add up to more than this page can show exactly, so no amount is shown. |
| Configuration cannot be read, or a stop is missing or not a whole exact number | Not read: the gatekeeper configuration could not be read, so its hard stops are not shown. |
| Configuration is not version 1.0.0 | Not read: the gatekeeper configuration is not version 1.0.0, so its hard stops are not shown. |
| Configuration is not enabled | The stops are shown, then: The gatekeeper is not enabled in that file. |
| The read allowance is spent, before, during or after a read, or while a `--status` project's folder is being bound | Not read in full: the page ran out of its allowance ... |
| A `--status` project whose folder is not bound to its registry line, or is not registered | Not read: ... (the reason is the constant in `costs.ts`) |

A project whose ledger or configuration is not read in full turns the status pill amber. Nothing in this section writes, and no money is converted.
