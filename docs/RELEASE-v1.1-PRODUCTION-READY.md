# Release Checkpoint — v1.1 Production Ready

**Date:** 2026-08-21  
**Baseline:** v1.0-release (`f9c2440c418fe2a611bb543da19083345d4ec798`)  
**Scope:** Production readiness & technical debt only (no new clinical modules)

## Summary

Hardened the hottest unbounded / hard-capped read paths while preserving frozen clinical architecture and existing API contracts (dual-mode pagination where clients already expected arrays).

## Changes

### Patient Chart pagination
- **Additive** chart endpoints:
  - `GET /patients/:id/chart/encounters`
  - `GET /patients/:id/chart/orders`
  - `GET /patients/:id/chart/appointments`
  - `GET /patients/:id/chart/vitals`
  - `GET /patients/:id/chart/lab-results`
- Response: `{ items, total, page, pageSize }`
- `GET /patients/:id` nested preview arrays **unchanged** (compat)
- Timeline dual-mode:
  - no `page`/`pageSize` → raw array (legacy; encounter + e2e)
  - with `page`/`pageSize` → paginated envelope
- Web patient chart timeline uses paginated mode + “Load more”

### Pending-for-Doctor pagination
- `GET /clinical-orders/mine/pending`
  - legacy (no page) → array, take 50
  - paginated → `{ items, total, page, pageSize }`

### Reports / Billing query hardening
- Operational `/reports/*` queues: SQL-filtered buckets + `take` caps (50/100); no org-wide findMany→JS filter
- Admin/financial revenue: `invoice.aggregate` (`_sum` / `_count`) instead of findMany→reduce
- Operational “today” uses **Organization.timezone** via `org-day.ts`
- Billing invoices dual-mode pagination; list patient projection limited (id/mrn/names)
- Price list capped at 500

### Indexes
- **None added.** Existing `organizationId` + status/date indexes cover the hardened queries. No schema migration in this checkpoint.

### RBAC / Clinical Core
- **No changes.**

## Verification (record at tag time)

| Check | Result |
|-------|--------|
| API tests | **161/161 PASS** (v1.0 131 + Reports 23 + production-readiness 7) |
| API build | **PASS** |
| Web build | **PASS** |
| Migrations | **10 applied, 0 pending** |
| Browser QA | **9/9 PASS** — dashboard, reports, billing, patient chart timeline, RTL, 1280/768/390 |

## Known remaining debt
- Legacy timeline without page still unbounded (compat path)
- Operational report queues still return patient rows for dashboards (by design)
- GET patient preview still hard-capped slices (20/50) — full history via chart endpoints
- Export, caching, Billing enhancements deferred

## Tag
`v1.1-production-ready`
