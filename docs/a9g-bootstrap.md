# ProjectOS — A9G bootstrap (21 December 2026)

Murad is starting ProjectOS fresh on his A9G computer (it previously ran from a laptop) and will use Claude Code in VS Code to follow the plan. The system evolves from there.

## On the A9G, in order
1. Install/check: Git, Node 24 (>=24.14.1 <25), VS Code with Claude Code, Codex signed in to subscriptions.
2. Clone fresh: `git clone https://github.com/universalbizcomply/ProjectOS.git` into the chosen dev folder (e.g. C:\dev\ProjectOS). Do not copy the laptop folder — git is the source of truth; uncommitted laptop work, if any matters, gets committed/pushed from the laptop first or deliberately abandoned.
3. Open the folder in VS Code. Read `docs/execution-plan.md` and `docs/architecture-blueprint.md` — current truth as of PR #8 merge.
4. Health check: `npm run validate` from root. Green = governance core healthy on this machine.
5. Verify seats headless: Claude Code and Codex answer from the command line on subscription sign-in. Report exact flags/behaviour back to Ronnie to finalise provider broker build.
6. First build job: PR #9 (decision inbox phase 1 card core) — check out branch `sprint/inbox-phase1-card-core`, run core typecheck + vitest via local CI, merge only if green.
7. Backup proof: fresh-clone OPSoft, restore data from Drive, run it once.

## First prompt to give Claude Code in VS Code
"Read docs/execution-plan.md and docs/architecture-blueprint.md in full. You are the implementer seat in ProjectOS: I (Murad) hold protected actions — phase closure, secrets, payments, production deploys, real client messages. Work in governed phases: prompt → implement → local validate → evidence pack → gatekeeper review → my approval. Subscription seats only, no metered API, no local models yet. Decision inbox is plain English: Approve / Not approve / Feedback. Current sprint state: PRs #5–#8 merged, PR #9 (inbox card core) awaiting local test + merge. RBT Systems is the test project; JD Testing runs on its built-in AI for now and joins later as a client on its S23+. Start by confirming the repo validates on this machine and reporting anything that differs from the plan."
