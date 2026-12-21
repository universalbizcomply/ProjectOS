# Project registry — owner-confirmed state

Confirmed by Murad (owner) on **21 December 2026** (sprint step zero). This
document is the human-readable registry truth. Machine binding of tenant and
domain lives in `projectos/security/tenant-registry.json`; changing a
project's governed identity there is a gated P5 action
(`tenant-registry-change`) requiring a tenant receipt, so corrections below
are recorded here first and applied to the tenant registry only through that
gated action — never silently.

## Projects

| Project | What it is | State (21 Dec 2026) |
|---|---|---|
| **PolyGo** | Live-music bookings and invoicing for Apres Music / Polygonia (Tom Taylor / Matrix) | **Live.** PolyGo exposes an API; Tom's Grok connects through it. Murad is facilitator only — Grok is Tom's tool, not a ProjectOS employee, and has no slot in ProjectOS |
| **JD Testing** | Client system (online testing) | **Client pilot.** AI employees to run client communication and rescheduling by company rules from a Samsung Galaxy S23+ (WhatsApp/texting, custom Android app, JD Testing APIs); client involved only in money matters and approvals. Shadow mode first |
| **OPSoft** | Restaurant operations platform (till/orders) | **Fully built, trading daily** at Kakoli and Boithok Khana (~400 orders/month). Canonical codebase lives on Murad's A9G computer and in GitHub. **Correction:** the tenant-registry entry `bizcomply-v2` bound to `github.com/universalbizcomply/opsoft-ios-lab` is **not** the canonical live codebase; rebinding it is a gated `tenant-registry-change` for the owner |
| **FirmFlow** | Accounting software company | **In build.** Not live, no customers yet. (Control Center seed data lists it as "Firm Flow", repo `none` — to be reconciled when its repo is registered) |
| **SportsLocal** | Sports management application — cricket club availability, scoring, etc. | **Built, needs significant improvement.** (Older registry/knowledge entries use the name CricLocal, repo `muraddevbuild-maker/criclocal`; SportsLocal is the current name) |

## Decisions recorded

- **Grok:** no ProjectOS slot. Tom Taylor uses Grok; Murad facilitates via the
  PolyGo API only. (21 Dec 2026)
- **OPSoft identity:** `opsoft-ios-lab` is not canonical. Owner to rebind via
  the gated tenant-registry change; until then the old binding stands and is
  flagged, not silently edited. (21 Dec 2026)
- **Backups:** all projects are in GitHub; the A9G has Google Drive linked
  with terabytes of space. Remaining gaps: unpushed-work discipline, scheduled
  database dumps, one tested restore. (21 Dec 2026)

## Older names in this repo

`knowledge/` and parts of the tenant registry still carry earlier names
(CricLocal, Coverdrive, BizComply/OPSoft, ERP System, TKN). They are
historical records; this file is the current registry truth. Renaming
governed identities follows the same gated process as above.
