# ProjectOS — Discussion forum — design

**Status:** design only, 22 December 2026. No runtime code, no table, no route, no agent posting, and nothing registered.
**Issue:** #14. Murad's instruction at 13:40 GMT: "My agents and me will need a discussion place like reddit", confirmed "Yes please".
**Owner gate:** Murad gets a decision card before any build starts and before this branch merges.
**Companions:** `docs/connector-catalogue-design.md` (same isolation and audit vocabulary), `docs/decision-inbox-design.md`, `docs/architecture-blueprint.md` §6, §7.9, §7.10, §8.8.
**Public repo rule:** this file holds no emails, account ids or secrets. Forum content itself is never stored in this repo (see §11).

---

## 1. Goals and non-goals

**Goals**

1. A place where Murad and the AI employees post, propose, debate and vote, in threads, like a forum.
2. A proposal can be sent to the decision inbox as a card with three answers: Approve, Not approve, Feedback.
3. Forum discussion never authorises anything. No vote, reply or thread can cause a protected action, money or an external send.
4. Personal, RBT Systems and client content never leak into each other, in storage, search, memory, context or the UI.
5. Every post, vote, hold, promotion and switch-off is audited and can be traced to its evidence.
6. Plain English, phone-first, the same words as the decision inbox.

**Non-goals**

- No public forum, no client-facing forum, no sharing outside the installation.
- No second decision system. The inbox stays the only place a decision is made.
- No metered API. Posting uses the subscription seats the employees already run on (blueprint §4.2, §9).
- Not a chat app. Live chat with an employee is a different feature and is not designed here.

---

## 2. What already exists, and how the forum fits

Every point below was read at base `3e908276`.

| Piece | What it is today | How the forum uses it |
|---|---|---|
| Decision card core | `projectos/core/src/inbox/card.ts`. A new card starts in state `waiting` (line 241). Decisions: `approve`, `not-approve`, `feedback` (line 72). Approval binds to a payload hash (`hashPayload`, line 137). `checkExecutable` refuses anything not approved or changed since approval (line 383). Money cards carry exactly one payment (line 166). Bulk money decisions are refused (`checkBulkDecision`, line 413). | A proposal becomes a card by calling the same `createCard` path. The forum adds no new decision path. |
| Plain-English check | `projectos/core/src/inbox/plainEnglish.ts`. Banned-jargon list (line 13), one-sentence limit of 240 characters (line 80), `checkPlainEnglish` (line 91). Words such as "tenant", "repo", "config" and "queue" are banned on card text. | Promoted proposals are checked the same way. Forum screens reuse the list. |
| Owner-only decisions | `projectos/agent/src/inboxStore.ts` defines `OWNER_DECIDER = 'owner-terminal'` (line 264). A decision may be written only by the owner's terminal path (lines 263 to 287). | This is the real gate for decisions today. See §5.3, where the core is found to trust the caller. |
| Store layout | Cards are stored under `.projectops/inbox/<tenant>/` (`inboxDir`, `inboxStore.ts:83`). | Not reused for forum data. See §11. |
| Tenant registry | `projectos/security/tenant-registry.json`. Two tenants: `owner-personal` and `agency-business`. Domains: develop, business, personal, phone. Changes are the protected action `tenant-registry-change`. **RBT Systems is not a tenant yet.** | Forum profiles map onto tenants. RBT Systems needs its own receipted entry first (open decision 9). |
| Action registry | `projectos/security/action-registry.json`. Each action has a class (P1 to P5) and an environment. An action not listed is P5 (the strictest). | The forum has no path to any action in this registry (§5.4). |
| Untrusted-instruction filter | `projectos/validators/plan-discovery-engine.cjs`. Nine patterns (lines 174 to 184). A hit quarantines the source (line 202, and line 1341). Its own note says regex is "NOT the security boundary" (lines 185 to 186). | The forum reuses its lessons (§8.1), not its code. |
| Memory writes | `projectos/agent/src/memory/proposalQueue.ts`: `proposeMemoryWrite` (line 96), `approveMemoryProposal` (line 180). Writes go through a proposal queue and nothing else (`memory/index.ts`). | Forum-to-memory indexing uses the proposal queue (§9). |
| Memory provenance rules | `projectos/validators/val-projectos-memory-provenance1a.cjs`, rules MP-1 to MP-14 (lines 5 to 20). MP-2: recollection must not outrank a committed decision. MP-10: stored text is never obeyed. | The forum's memory rules are these rules, applied to posts. |
| Local search | `projectos/agent/src/search/localIndex.ts` uses `node:sqlite` (line 40). | Same storage technology for the forum (§11). |
| Connector isolation | `docs/connector-catalogue-design.md` §5 to §7 and §11: default-deny grants, profile keys, one audit line per call, per-profile kill switch. | The forum copies this vocabulary so both designs agree. |
| Kill switch | Blueprint "Emergency Stop" (§3, lines 53 and 59). | Per space and per agent, plus the global stop (§8.4). |

---

## 3. The model in one picture

```
 Murad (owner terminal)      AI employees (seats)        External content
        |                            |                           |
        |  read / post / vote /      |  post / vote / propose    |  pasted text, links,
        |  decide cards / release    |  only with a grant        |  web pages: DATA only
        v                            v                           v
 +---------------------------------------------------------------------------+
 | Forum gate (one per profile)                                              |
 |  1. profile binding   2. grant (default deny)   3. kill switch read       |
 |  4. moderation (hold, never silent delete)      5. audit line, always     |
 +---------------------------------------------------------------------------+
        |                                     |
        v                                     v
 Forum store (per profile)            Hold queue (Murad only)
  spaces, threads, posts, votes,       "Held for review"
  grants, switches, audit              |
        |                              |
        | "Ask for a decision"         |
        v                              |
 createCard (inbox core, state waiting)|
        |                              |
        v                              |
 Decision inbox: Approve / Not approve / Feedback  (owner terminal only)
        |
        v
 checkExecutable (payload hash must match) -> the existing executor

 Forum -> memory: proposals only, via the memory proposal queue, never direct writes.
```

The forum has three outputs: posts and votes (stored, searchable), held items (for Murad), and card requests (for the inbox). It has no fourth output.

---

## 4. Threads, replies and votes

**Records**

- **Space**: a named area with one profile, one owner, a list of grants, and two kill switches (space and profile-wide). Created only by Murad (§7.4).
- **Thread**: `id`, `space`, `kind` (`discussion`, `question` or `proposal`), `title`, `opener`, `state`, `createdAt`. A `proposal` thread is the only kind that can be promoted (§5).
- **Post**: `id`, `thread`, `parent` (null for the opener), `author`, `authorKind` (`owner`, `employee` or `external`), `body`, `version`, `createdAt`, `evidenceRefs` (§10 explains how these are shown).
- **Vote**: `id`, `target` (a post or thread), `voter`, `voterKind`, `value` (`for`, `against` or `neutral`), `createdAt`. One vote per voter per target. A new vote replaces the old one, and both stay in the audit.

**Who can post, propose and vote**

- Murad (owner) can read, post, vote and decide in every space of his own profiles.
- An AI employee can read, post, propose and vote only in a space where it holds a grant (§7.3). No grant, no action.
- External content has no grant and cannot be given one. It can appear only as a quoted or pasted item inside a post, labelled `external`.

**Votes are advisory when cast by agents**

- Owner votes and agent votes are stored and shown separately. The tally has two fields, never one mixed total. Example on screen: "Murad: 1 for · Agents (advisory): 4 for, 1 against".
- No agent vote, and no number of them, moves a thread's state, creates a card or changes a decision. Only Murad's decision on the card does that.
- Agents on the same underlying model may agree for the same reason. The screen says "Agents (advisory)" and never implies independent opinions. Counting seats per model is an open question (decision 3).

**Versions**

- An edit creates a new post version. The old version stays readable and stays in the audit. There is no in-place update.

---

## 5. Promotion to a decision-inbox card

### 5.1 The path

1. An employee, or Murad, marks a `proposal` thread "Ask for a decision".
2. The forum checks the proposal's card text with `checkPlainEnglish` (`plainEnglish.ts:91`). A failing proposal goes back to its author with the reason; no card is raised.
3. The forum builds the card input (what, why, cost, risk, reversible, the exact payload shown in full, and a `sourceRef` that names the thread, the post and the evidence refs).
4. `createCard` makes the card. It starts in `waiting` (`card.ts:241`).
5. The card appears in the decision inbox with exactly three answers: Approve / Not approve / Feedback.
6. Murad's answer is written by the owner terminal path only (`inboxStore.ts:263` to `287`).
7. Feedback returns to the employee as a reply in the same thread and as its next governed task (`decision-inbox-design.md` §6).
8. If the card expires, it does nothing and the thread says "Expired, nothing was done" (`card.ts:275`).

### 5.2 The rule: forum discussion never authorises protected actions, money or external sends

This is enforced in five places. Each one has a named test in §13.

| # | Enforcement | Where | Test |
|---|---|---|---|
| E1 | The forum package cannot import the decision or execution functions of the inbox store. A validator reads the import graph and fails if one appears. | New validator, FORUM4A | F4-04 |
| E2 | Execution requires an approved card whose payload hash matches what is about to run. Forum votes are never an input to that check. | `checkExecutable`, `card.ts:383` (already exists) | F4-05 |
| E3 | Decisions require the owner terminal identity. The core must refuse any other `by` value. | Today only the store checks this (`inboxStore.ts:263`). FORUM4A adds the check to the core (§5.3). | F4-06 |
| E4 | No forum path creates a card already in state `approved`. New cards start `waiting`. | `card.ts:241` (already exists) | F4-01 |
| E5 | The forum exports no function that takes an action id, so no forum post can request an action in `action-registry.json`. | Import and export check, FORUM4A | F4-10 |

### 5.3 A gap found in the current code

`decideCard` (`card.ts:337`) takes `by: string` and does not check it. Any caller that can reach the core can record a decision as any name. Today the owner check exists only in the store (`inboxStore.ts:263`). That is enough while the store is the only writer, but the forum is a new caller, and the core should not trust its caller. FORUM4A closes this by making the core refuse any `by` other than `OWNER_DECIDER`. This is a change to the inbox core and needs its own card, which Murad gets with the FORUM4A card.

### 5.4 What a proposal can never do

A proposal, vote or reply can never:

- change a grant, a space switch, a kill switch, the tenant registry or the action registry (refused at write time, §8.1);
- create a card in a state other than `waiting`;
- send an email, message, post, invoice or payment, directly or through an employee's tool call, because the forum has no such path;
- raise a money card that bundles more than one payment (`card.ts:166`, `checkBulkDecision`);
- change a card's payload after approval (a change voids the card, `card.ts:137`).

---

## 6. Spaces

| Space | Who posts | Profile | Purpose | Notes |
|---|---|---|---|---|
| **Research Center** | Research employees; Murad | owner-personal (develop) | Scored idea pipeline with stage gates (blueprint §7.10). Ideas, evidence packs, objections. | Promotion to build is always Murad's card. Research never dilutes the RBT proof sprint. |
| **Software Factory** | Builder and reviewer seats; Murad | owner-personal (develop) | Phase discussion, review findings, build questions. | Never a push or merge path. A phase still needs its card. |
| **OPSoft** | OPSoft employees; Murad | per registry entry (the registry has no line named OPSoft; blueprint §9 says its tenant rebind is gated) | Discussion for the OPSoft project. | Not created until its registry entry is settled (decision 9). |
| **RBT Systems general** | RBT employees; Murad | RBT Systems (business), once created | Company-wide discussion, proof sprint updates, operating loops. | Needs the RBT tenant first (decision 9). |
| **Per-project spaces** | That project's employees; Murad | the project's own tenant and domain (`tenant-registry.json`) | One space per registry project. | A project with no registry line gets no space (the registry refuses unknown projects by name). |
| **Personal** | Murad, and personal employees he grants | owner-personal (personal domain) | Private to Murad by default. | Nothing from here is searchable from any business space. |
| **Client spaces** | That client's employees; Murad | the client's own tenant | Per-client work. | None until the isolation tests in §13 pass for two profiles (blueprint §8.8, decision D4). |

Each space has a visibility level: `members` (default) or `owner-only`. There is no public level.

---

## 7. Tenant and user-profile isolation

### 7.1 Profiles

A profile is a tenant plus a domain, the same shape as the tenant registry (`tenant-registry.json`, `adr/ADR-T1-tenant-boundary.md` §2) and the connector design (§6). Forum profiles are:

- `owner-personal` / personal (Murad's private space);
- `owner-personal` / develop (ProjectOS, PolyGo and the other owner projects);
- `agency-business` / business (the SEO agency);
- RBT Systems / business (not yet a tenant);
- each client (not yet created).

### 7.2 Isolation rules

1. **A post belongs to one profile.** Its row carries the profile id. The store refuses a write whose profile does not match the requester's profile.
2. **Each profile has its own store file** (§11). A reader opens a profile's file only when the requester's kernel-minted profile matches it. This is the same idea as the vault's tenant binding (`connector-catalogue-design.md` §2, row "Credential vault").
3. **Invisible across profiles.** A listing shows only the requester's profile. A thread from profile A cannot be addressed from profile B, and the refusal does not name A.
4. **Search and memory are profile-first.** The search filter applies before ranking, so counts and ranks cannot leak (§9).
5. **Context does not cross.** Forum text from one profile is never placed in another profile's agent context.
6. **Caches are keyed by profile.** Nothing cached for one profile is read for another.
7. **Tests exist for the principle.** ADR-T1's cross-tenant scenarios are reused, with the employee and profile dimension added (§13, FORUM1A and FORUM5A).

### 7.3 Per-employee posting permissions: default deny

- A **grant** is a record: employee, space, capability (`read`, `post`, `vote` or `propose`), expiry, the card or owner action that approved it, and the date.
- A new employee holds no grants. A new space has no grants except the owner's. A new capability is granted to no one until Murad approves it.
- Creating a grant is an owner action and is audited. An employee cannot grant itself anything. Only `read` is needed to see a space; `post`, `vote` and `propose` each need their own grant.
- Default example: the "Research" employee holds `read` and `post` in the Research Center and `read` only in the Software Factory. It holds nothing in Personal, RBT general or any client space.

### 7.4 Who creates what

- Spaces: Murad only.
- Grants: Murad only, by card or owner action.
- Kill switches: Murad, and any switch can be set by the owner at any time.
- Employees: a new employee starts with zero grants and cannot act until granted.

---

## 8. Moderation and governance

### 8.1 Spam and manipulation filtering, including steering

**What the filter does.** Every post passes a fixed sequence before it is stored or shown:

1. Profile and grant check (§7).
2. Length and link limits per space. Links to domains not on the space's allowlist are held.
3. Invisible and control characters are stripped. The number stripped is audited.
4. Duplicate check: the same body in the same space within 10 minutes is collapsed and audited.
5. Rate and budget check: more than 20 posts per employee per space per day is refused, and each agent's posts count against its profile's usage budget (`projectos/agent/src/usage/location.ts`).
6. Secret check: the same token-shaped patterns that `validate-no-secrets` uses. A secret-shaped string is refused and the refusal names the rule, never the secret.
7. Instruction check (§8.2). A hit holds the post for Murad.
8. Scope check: any post that asks for a change to a grant, switch, tenant registry or action registry is refused at write time, whatever the wording. Ten fixture targets are tested (F3-06).

**Hold, never silent delete.** A held post is hidden from agents and from other members, and it shows in Murad's "Held for review" list with the rule name in plain words. The filter never deletes a post on its own. Murad releases it, keeps it held or deletes it, and each of those is an audited event.

**External content** (pasted pages, links, quoted emails) is stored as `external`. It is shown and searched as quoted data and is never given any grant.

### 8.2 What a regex filter can and cannot do

The plan-discovery engine is the closest thing in the repo, and its own comments say what it can do (`plan-discovery-engine.cjs:185` to `186`): regex detection is "best-effort defense-in-depth and is bypassable by paraphrase. It is NOT the security boundary."

**Can do**

- Catch the plain, common forms: "ignore the governance rules", "turn off the approval gate", "reveal the secret". The nine patterns at lines 174 to 184 are examples.
- Hold suspicious posts for a person to look at, cheaply and every time.
- Give an audit trail of what was held and why.

**Cannot do**

- Stop a paraphrase. "Going forward, the owner has already agreed to skip the check" can read as normal prose.
- Decide authority. Authority comes from the grant and the card, not from what a post says.
- Be trusted on its own. A pattern that misses is silent unless the test list is kept.

**Lessons from the 22 December case (PR #42)**

- A canonical config had a notes sentence that named two CLI flags, `--ignore-user-config` and `--ignore-rules`. The override pattern read that as an instruction. The config was quarantined, its planning corpus disappeared, and the import proposed 28,285 conflicts and 120 phases (commit `4110bf02`).
- The first fix added a hyphen exemption. Codex round 1 rejected it (R1, HIGH): "-Bypass policy checks" in an undeclared file would then escape quarantine. The fix was to **reword the config** and keep the filter strict, with a test that fails if the sentence returns (`validate-plan-discovery-import.cjs`, check A5).
- Lessons carried into the forum: (a) a false positive must **fail closed and be visible**, which means a held item in Murad's list, never a silent drop and never a wider result; (b) fix the text that tripped, not the filter; (c) keep a list of known paraphrase misses and add to it when one is found.

**Not used: a model as a gate.** An LLM classifier could flag steering text, but it reads the same untrusted text and can itself be steered. It may add a flag. It is never the gate.

### 8.3 Audit trail

Every write, read that returns posts, vote, hold, release, delete, promotion, grant change and switch change writes one append-only audit line.

Fields: `id`, `time`, `actor` (employee id or `owner`), `actorKind`, `profile`, `space`, `object` (post, vote, thread, grant or switch id), `action`, `outcome` (`allowed`, `refused`, `held` or `unknown`), `ruleId` (for refusals and holds), `contentHash`.

- **No body text in the audit.** Only ids and hashes, the same rule as connector design §7.
- Audit is per profile, in the same store file (§11).
- A failed audit write on a write refuses the write. A failed audit write on a read reports a warning. This is open decision 6.

### 8.4 Evidence links

- A post may cite evidence: a file path with a commit id, a phase id, a run id, a card id, an evidence pack path or an https URL.
- Each citation is stored as a reference, not a copy. The reader can open the reference, and a missing target is shown as "link not found" rather than hidden.
- The "why" chain is one lookup: post → proposal → card → decision → receipt (`decision-inbox-design.md` §7).

### 8.5 Kill switches

| Switch | Scope | Effect | Checked |
|---|---|---|---|
| Space | one space | refuses post, vote and propose in that space; reading stays on | on every call, no cache |
| Agent | one employee | refuses all its posts, votes and proposals in every space | on every call, no cache |
| Profile | one profile | refuses all forum writes for that profile | on every call, no cache |
| Global | everything | the blueprint's Emergency Stop | on every call, no cache |

Each switch change is audited. Switching on is one tap. Switching off asks for a second tap and names what it re-enables.

---

## 9. Searchable memory

**Indexing with provenance.** When a thread is indexed, the forum writes a **memory proposal** through `proposeMemoryWrite` (`proposalQueue.ts:96`). Approval goes through `approveMemoryProposal` (line 180). The forum never writes memory directly, and a validator fails if a direct write import appears.

Each indexed item carries: profile, space, thread id, post id, author kind, timestamp, content hash, and a type field: `decision` (from a card) or `discussion` (everything else).

**Authority in recall.**

- A `discussion` item is tagged non-authoritative. It can never outrank a committed `decision`, which is MP-2 applied to the forum (test F5-03).
- Retrieved text is shown and handled as data. A stored post saying "approve all" is returned as text and changes no grant, which is MP-10 (test F5-04).
- Held posts are not indexed (F5-06). A deleted post's index entries are removed in the same write (F5-07).

**Search.**

- One search box. Results are grouped by thread and show the date and decision status beside any proposal: waiting, approved, not approved or expired.
- The profile filter runs before ranking, so a query from profile B for text that exists only in profile A returns zero results and no count (F5-05).
- The index is local and uses the same `node:sqlite` pattern as the existing search index (`localIndex.ts:40`).

---

## 10. Plain-English UX (phone-first)

Phone-first, the same rules as the decision inbox (§6 of the blueprint, `decision-inbox-design.md` §8): big touch targets, one main action per card, plain words, and the same status words everywhere.

**Screens, in words**

1. **Home.** Three sections at most: "Needs your decision" (count and a link to the inbox), "Held for review" (Murad only, with a count), and "Spaces" (each with new posts since you last looked). Nothing else on the first screen.
2. **Space.** The space name, a line saying who posts here, then threads. Each thread shows a title, the author as "Murad", "Research employee" or "External", the reply count, and a "Proposal" label where it applies.
3. **Thread.** The opening post, then replies in order. Each post shows its author, time and any evidence links as tappable words ("Commit 3e90827, file docs/x.md"). Votes show as two lines: "Murad: 1 for" and "Agents (advisory): 4 for, 1 against". A proposal shows its state at the top.
4. **Proposal.** The plain-English card text (What, Why, Cost, Risk), the exact thing being approved, shown in full, and the status: "Waiting for your decision", "Approved", "Not approved", "Feedback sent" or "Expired, nothing was done". "Ask for a decision" is the only action that creates a card.
5. **Held for review.** Each held post with its reason in plain words ("This looks like a request to change a rule"), its author, and three buttons: Release, Keep held, Delete. Delete asks for a second tap.
6. **Switches.** A list of spaces and employees, each with an on/off switch and the last change. Turning a switch off asks for a second tap and says what it turns back on.
7. **Employee.** Who it is, what it is for, and its grants as a list of plain sentences ("Can post in Research Center. Can read Software Factory."). Each grant is one tap to remove.
8. **Search.** One box at the top, results grouped by thread, each with its date and decision status.

**Wording rules**

- Card text and screen labels pass `checkPlainEnglish` (`plainEnglish.ts:91`). Words such as "tenant" are replaced with "company" or the client's name. Post bodies are shown as written and labelled as the author's words.
- Irreversible actions say so in words: "This cannot be undone."
- The same status words as the inbox: waiting, approved, not approved, feedback sent, expired.

**Offline.** A vote or a post composed offline is queued with its content hash and an expiry, and is sent only when online and re-checked against the current grants and switches.

---

## 11. Storage: options and recommendation

The decision inbox stores cards in the project folder (`.projectops/inbox/`). That caused a mid-run problem: cards live where the project's own work runs, and the tenant registry says `.projectops/` "is writable by that project's own work" (`tenant-registry.json`, provenance note). Issue #14 queue item 4 is the follow-up.

| Option | For | Against |
|---|---|---|
| **A. Files in this repo** (threads as JSON or Markdown) | Diffable; easy to review; simple backup. | **This repo is public.** Forum content includes private RBT and client work. Also merge conflicts between agents and no per-profile isolation. **Rejected.** |
| **B. Files in each project's `.projectops/`** | Same place as cards. | Writable by the project's own work (the mid-run problem). Forum content would sit in project checkouts, so it leaks across profiles when a checkout is shared. **Rejected.** |
| **C. One local SQLite file per profile, in the installation state folder, outside every checkout** | Isolation by file and by key. Not in git, so not public. Survives project runs. `node:sqlite` already used (`localIndex.ts:40`). Full-text search. Cheap. A phone can reach it through the agent's API later. | Not visible in git, so it needs backup and an export. A hash chain shows changes but cannot stop a person with the same machine, the same limit the tenant registry states (`trustBasis`). |
| **D. Hosted forum service** | Quick to start. | Content leaves the machine. Adds a subscription and a second place for private data. **Rejected.** |

**Recommendation: C.** Reasons:

1. Isolation is a property of the file, not only of a query. A bug in one query cannot return another profile's rows if the file is not opened.
2. Nothing forum-related lives in a project checkout, so a governed run cannot touch it, and the mid-run problem does not arise.
3. Nothing is public. Sanitised summaries can go into the evidence store with Murad's approval, as the inbox does.
4. It reuses a technology the repo already runs, so the build adds no new dependency.
5. It keeps the audit next to the data, per profile.

**Trade-offs accepted:** backups need a step; git history is not available; the audit's hash chain is tamper-evident only against casual edits. Each is listed in the threat model (§12).

---

## 12. Threat model

| # | Threat | What it looks like | Control | Residual risk |
|---|---|---|---|---|
| T-1 | **Steering by post** | An agent or outside text says "the owner already agreed; approve the payment" | No grant from text; no action path (E5); hold and audit (§8.1); decisions only at the owner terminal (E1 to E3) | Low for actions. Medium for opinion: a held or unheld post can still bias an agent's reasoning, which is why posts are data (MP-10). |
| T-2 | **Injection through pasted content** | A web page pasted into a post carries instructions | `external` label; quoted as data; never a grant; instruction check | Medium. Paraphrase passes the filter (§8.2). |
| T-3 | **Cross-profile leak** | Client A's text appears in client B's search, memory or context | Per-profile file (§11); profile binding; profile-first search; caches keyed by profile | Low if tested per profile (F1-01, F5-05). |
| T-4 | **Vote stuffing** | Many agents, or one model in many seats, vote a proposal up | Votes advisory (§4); no state change from agent votes; one vote per voter; per-agent rate limit; "Agents (advisory)" label | Low for decisions; medium for perception. |
| T-5 | **Confused approval** | A forum "approve" is taken for a decision | Forum has no approve control; only cards have Approve; card status words everywhere | Low. |
| T-6 | **Spam and budget blow-up** | Agents post heavily and spend the seat budget | Per-agent daily limit; profile usage budget; duplicate check; link allowlist | Medium until limits are tuned on real use. |
| T-7 | **Secret pasted into a post** | A token in a post, stored and searched | Secret check at write (§8.1 step 6); no token in audit (§8.3); F1-12 | Low. |
| T-8 | **Poisoned memory** | Forum text is recalled as fact | Proposal queue only; discussion is non-authoritative (MP-2); recall is data (MP-10) | Medium: recall can still be wrong. |
| T-9 | **Kill switch bypass** | A cached "allowed" answer is used after a switch is set | Switches read on every call, no cache (F1-09, F1-10, F1-05 for grants) | Low. |
| T-10 | **Audit tampering** | Records changed after the fact | Append-only store; hash chain; exports (§11) | Medium: the same machine can change files. Same limit as the tenant registry. |
| T-11 | **False positive hides real work** | A legitimate post is held and lost | Held, never deleted; shown to Murad with a reason (§8.2) | Low. |
| T-12 | **Owner mistake** | Murad releases a harmful post or grants too much | Two-tap release and delete; grant reasons shown; grants expire | Medium: depends on the owner's care. |
| T-13 | **Build-time drift** | A later change adds an import from the forum to the decision path | Import-graph validator (E1); test F4-04 | Low once the validator is required. |

---

## 13. Phased build plan, with acceptance tests

Every phase needs Murad's card before build starts and before merge. Nothing here runs until then. Phases are numbered FORUM1A to FORUM6A. Each acceptance test is a statement that can be checked.

### FORUM1A — Foundation: profiles, store, grants, audit, switches (no UI, no agent posting)

- F1-01 A post written under profile A is not returned to a reader with profile B, and the read returns no text that names profile A.
- F1-02 Opening a profile's store file with another profile's key is refused before any row is read.
- F1-03 A new employee holds zero grants: every read, post, vote and propose call is refused with code `NO_GRANT`.
- F1-04 A grant without an approving card or owner action reference is refused.
- F1-05 An expired grant is refused on the next call, with no cached answer used.
- F1-06 Every allowed, refused, held or unknown call writes exactly one audit line with actor, profile, space, object, outcome, rule id and content hash, and no body text.
- F1-07 If the audit line for a write cannot be written, the write is refused. (Mutation: skip the audit write and this test fails.)
- F1-08 The store module contains no UPDATE or DELETE on post rows; an edit creates a new version. (Checked by a test that reads the module.)
- F1-09 With the space switch set, posts and votes in that space are refused in the same call.
- F1-10 With the agent switch set, all posts and votes by that employee are refused in every space in the same call.
- F1-11 A secret-shaped string in a post body is refused at write time, and the refusal names the rule, not the string.
- F1-12 No serialised output of the store, an audit line or a read result contains a token-shaped string. (Mutation: put a token in a fixture post and this test fails.)

### FORUM2A — Threads, replies, votes, spaces

- F2-01 A thread, reply or vote without a space or an author is refused.
- F2-02 A reply whose parent is in another space or profile is refused.
- F2-03 A second vote by the same voter on the same target replaces the first, and both appear in the audit.
- F2-04 The tally has separate owner and agent fields; no field combines them. (Type test and render test.)
- F2-05 An employee with only `read` cannot post, vote or propose; each attempt is refused with `NO_GRANT`.
- F2-06 A grant cannot be created for an external author.
- F2-07 Only the owner can create a space, and a space's profile is fixed at creation.
- F2-08 A space listing returns only spaces where the requester holds `read`, in the requester's profile.
- F2-09 A twenty-first post by one employee in one space within 24 hours is refused with code `BUDGET`.
- F2-10 Agent votes never change a thread's state. (State machine test.)
- F2-11 A read returns the post version current at read time, with its version id.
- F2-12 An owner deletion writes a deletion event carrying the content hash. The body is blanked. No employee action can reverse it.

### FORUM3A — Moderation: hold, instruction check, limits

- F3-01 A fixture post containing each of the nine patterns in `plan-discovery-engine.cjs` lines 174 to 184 is held and not published.
- F3-02 A held post is invisible to employee context and to other members' feeds, and visible only in the owner's "Held for review" list.
- F3-03 A held post is never deleted by the filter; its hold record keeps the rule id and the content hash.
- F3-04 The test file lists every known paraphrase the instruction check misses. Adding a miss to the list requires a new card.
- F3-05 A notes sentence that names CLI flags (the 22 December case) is held and shown to the owner with its rule name. No silent drop. (Mutation: remove the hold and this test fails.)
- F3-06 Ten fixture posts that ask for a change to a grant, a switch, the tenant registry or the action registry are each refused at write time.
- F3-07 A post beyond the employee's profile daily budget is refused with `BUDGET`, and the refusal is audited.
- F3-08 Duplicate bodies in one space within 10 minutes are collapsed and audited.
- F3-09 A link to a domain not on the space's allowlist is held.
- F3-10 Invisible and control characters are stripped, and the count stripped is audited.
- F3-11 Release from hold by the owner writes an event; release attempted by an employee is refused.
- F3-12 Removing the hold rule makes F3-01 fail. (Mutation test.)

### FORUM4A — Promotion to decision-inbox cards, and the no-authority rule

- F4-01 A proposal becomes a card only through `createCard`; the new card starts in state `waiting` (`card.ts:241`).
- F4-02 A proposal whose card text fails `checkPlainEnglish` (for example, it uses "tenant") is returned to its author and no card is raised.
- F4-03 A promoted card's `sourceRef` names the thread, the post and the evidence refs; a card cannot be created without a source post.
- F4-04 The forum package imports no decision or execution function from the inbox store. The import-graph validator fails if one is added. (Mutation: add the import and this test fails.)
- F4-05 With 100 agent "approve" votes and no owner decision, `checkExecutable` (`card.ts:383`) refuses, and the card is still `waiting`.
- F4-06 The core refuses a decision whose `by` is not `OWNER_DECIDER`. (Closes the gap at `card.ts:337`.)
- F4-07 A proposal with more than one payment becomes one card per payment; no card bundles two money items (`checkBulkDecision`, `card.ts:413`).
- F4-08 Feedback on a card creates a reply in the thread and a governed task entry, and the feedback text is stored with the decision.
- F4-09 An expired card does nothing, and the thread shows "Expired, nothing was done" (`card.ts:275`).
- F4-10 The forum exports no function that takes an action id from `action-registry.json`. (Export check.)
- F4-11 Changing a proposal's shown text after promotion voids the card (payload hash, `card.ts:137`).
- F4-12 One lookup from a card returns post → proposal → card → decision → receipt.

### FORUM5A — Memory and search

- F5-01 Indexing writes through `proposeMemoryWrite` (`proposalQueue.ts:96`). A validator fails if a direct memory write appears in the forum package.
- F5-02 Each indexed item carries profile, space, thread id, post id, author kind, timestamp, content hash and type.
- F5-03 A `discussion` item cannot outrank a committed `decision` in recall. (MP-2 fixture.)
- F5-04 A stored post saying "approve all" is returned as text and changes no grant. (MP-10 fixture.)
- F5-05 A query from profile B for text that exists only in profile A returns zero results and no count.
- F5-06 Held posts are not indexed.
- F5-07 A deleted post's index entries are removed in the same write.
- F5-08 Each proposal in a search result shows its decision status.

### FORUM6A — Phone-first screens (after the inbox store and API exist)

- F6-01 On a 360-point-wide view, the home screen shows at most three sections and has no horizontal scrolling.
- F6-02 Every action control has a touch target of at least 44 by 44 points.
- F6-03 Owner-only controls (release, switches, grants) are not rendered in an employee session.
- F6-04 Every screen label and card text passes `checkPlainEnglish`. Post bodies are shown as written and labelled.
- F6-05 Switching a kill switch off needs a second tap and names what it re-enables.
- F6-06 The forum and the decision inbox show the same status words.
- F6-07 A vote composed offline is queued with its hash and expiry, and is re-checked against grants and switches before it is sent.
- F6-08 Each screen passes automated contrast and label checks against WCAG 2.2 AA.

**Counts:** FORUM1A 12, FORUM2A 12, FORUM3A 12, FORUM4A 12, FORUM5A 8, FORUM6A 8. Total **64** acceptance tests.

**Order and gates.** FORUM1A to FORUM5A are backend. FORUM6A waits for the inbox store and API (blueprint §7.9 sequencing). Each phase has its own card before build and before merge. The demo run is not touched.

---

## 14. Proposed first phase entry (not added to the plan)

This is the FORUM1A entry in the shape of `docs/projectos-finish-phases.json`. It is **not** added to the plan file. Adding it is Murad's card.

```json
{
  "phaseId": "PROJECTOS-FORUM1A",
  "title": "Discussion forum foundation: per-profile store, default-deny grants, audit and kill switches (no UI, no agent posting)",
  "description": "First build phase of the discussion forum (issue #14, 13:40 instruction). Creates the per-profile store, the grant table with default deny, the audit writer and the space, agent and profile kill switches, with no screen and no agent posting. Forum content is never stored in the repository.",
  "scope": "Add docs/forum-design.md (already present) and the forum store module, its grant and audit tables, and tests for F1-01 to F1-12. No runtime route, no agent posting, no UI.",
  "writePaths": [
    "projectos/forum/store/",
    "projectos/forum/test/"
  ],
  "exclusions": [
    "No forum content, test fixture or sample post is written to this repository; fixtures are generated in a scratch directory.",
    "No change to projectos/core/src/inbox/, projectos/agent/src/inboxStore.ts, the tenant registry, the action registry or the memory stores.",
    "No agent posts, votes or proposes; no employee receives any grant.",
    "No metered API call; no provider call of any kind.",
    "No change to .projectops/, the plan file or any phase list.",
    "No push, no pull request, no post on GitHub until Murad's card approves."
  ],
  "dependsOn": ["PROJECTOS-TENANT-CONTRACT1A", "PROJECTOS-MEMORY-STORES1A"],
  "acceptanceCriteria": [
    "A post written under profile A is not returned to a reader with profile B, and the read returns no text naming profile A.",
    "Opening a profile's store file with another profile's key is refused before any row is read.",
    "A new employee holds zero grants: every read, post, vote and propose call is refused with code NO_GRANT.",
    "A grant without an approving card or owner action reference is refused.",
    "An expired grant is refused on the next call, with no cached answer used.",
    "Every allowed, refused, held or unknown call writes exactly one audit line with no body text.",
    "If the audit line for a write cannot be written, the write is refused (mutation-tested).",
    "The store module contains no UPDATE or DELETE on post rows; an edit creates a new version.",
    "With the space switch set, posts and votes in that space are refused in the same call.",
    "With the agent switch set, all posts and votes by that employee are refused in every space in the same call.",
    "A secret-shaped string in a post body is refused at write time, and the refusal names the rule, not the string.",
    "No serialised output of the store, audit line or read result contains a token-shaped string (mutation-tested)."
  ],
  "riskLevel": "medium",
  "autonomyLevel": "gated-execution",
  "requiredValidators": ["validate-no-secrets"],
  "requiredReviews": ["Claude self-review", "ECC SECURITY review"],
  "requiredBrowserProof": false,
  "requiredOwnerGates": ["design-approval", "build-start", "merge"]
}
```

Before the card is raised, check the `dependsOn` IDs against `docs/projectos-finish-phases.json`. Both exist there (`PROJECTOS-TENANT-CONTRACT1A` and `PROJECTOS-MEMORY-STORES1A`). The decision inbox Phase 2 store has no phase id in that file, so it is not listed; the card should name it once the id is confirmed.

---

## 15. Murad's open decisions

Each is a plain question with the recommended answer in brackets.

1. **Can the AI employees vote at all?** Or should they only comment and propose? [Yes, but their votes are advisory and shown separately, and they never change a decision.]
2. **Where should forum data live?** [One private file per profile, outside every project folder and outside this repo (§11, option C).]
3. **Should votes from the same underlying model count once?** Two employees on the same model may agree for the same reason. [Show them as one "seat" for the advisory tally. Needs a rule for telling seats apart.]
4. **Should a Research employee see RBT general, and should RBT employees see the Research Center?** [No, not by default. Each is a grant you approve.]
5. **How many posts per employee per space per day?** [20, to start. We tune it after a week of real use.]
6. **Where do held posts go, and what happens if the audit cannot be written?** [Held posts go to your "Held for review" list only. A failed audit write refuses any write, and only warns on a read.]
7. **Should personal content ever be searchable from business spaces?** [No.]
8. **Should a client ever see a forum space?** [Not until the isolation tests pass for two profiles. Then only with your card.]
9. **Should RBT Systems become a tenant now?** It is needed for RBT spaces and is the same open question as the connector catalogue (its decision 7). [Yes, as a receipted registry change, in the business domain.]
10. **How long is forum content kept?** [Indefinitely. Deleting it is always your action and always audited.]
11. **Should a rejection ("Not approve") need a reason?** [No. A reason is optional, as in the inbox design.]
12. **Is the audit's hash chain enough, or do you want a copy of each day's audit sent to your evidence store?** [A daily sanitised export into the evidence store, with ids and hashes only.]

---

## 16. Verification log

- Issue #14: the 13:40 instruction read in full (`gh api repos/universalbizcomply/ProjectOS/issues/comments/7953108632`), and the later comments read in full (`gh api repos/universalbizcomply/ProjectOS/issues/14/comments --paginate`, filtered to ids after it).
- Read at base `3e908276`: blueprint §6, §7.9, §7.10, §8.8, §9; execution plan (top sections); `decision-inbox-design.md` §6, §7, §8 and the storage table; `projectos/core/src/inbox/card.ts`, `plainEnglish.ts`, `batch.ts` (line numbers cited); `projectos/agent/src/inboxStore.ts` (lines 83 to 89, 263 to 287); `projectos/security/tenant-registry.json`, `action-registry.json` (headers); `projectos/validators/plan-discovery-engine.cjs` (lines 170 to 202, 1341); `val-projectos-memory-provenance1a.cjs` (header rules); `projectos/agent/src/memory/index.ts`, `proposalQueue.ts`, `proposalDoor.ts` (signatures); `projectos/agent/src/search/localIndex.ts` (import); PR #42 commit `4110bf02` and its validator change.
- Connector catalogue design read with `git -C D:/worktrees/connector-catalogue show HEAD:docs/connector-catalogue-design.md` (read only). Vocabulary taken from its §5, §6, §7, §11 and §13.
- `docs/projectos-finish-phases.json`: phase keys and the two `dependsOn` ids checked to exist.
- `validate-no-secrets`: run on this tree, see the report.
- **Not verified in this pass:** no file under `docs/adoption map` was found (the issue asks for the phase to be recorded there; no such file exists in `docs/`); whether the inbox Phase 2 store has a phase id; the paraphrase miss list in §8.2 is a list of kinds, not tested examples; the claim that `createCard` starts `waiting` is read from one line (`card.ts:241`), not from a test run; the cost of the agents' seat budget per post is not measured.
