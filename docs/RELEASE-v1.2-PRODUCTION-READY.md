# Release Checkpoint — v1.2 Production Ready

**Date:** 2026-08-22  
**Version:** `v1.2`  
**Tag:** `v1.2-production-ready`  
**Baseline:** `v1.1-production-ready` (`3ddb730`)  
**Scope:** Phases A–F (security, chart UX, billing ops, dashboard KPIs, notifications via existing outbox, production hardening) + S4 Option B greenfield bootstrap.  
**Not in scope:** New clinical modules, Prisma upgrade, S4 Option A history rewrite, fixing documented `mcos`↔`schema.prisma` micro-drift.

## Summary

Production checkpoint consolidating approved Phases A–F and S4 Option B:

- Security hardening (billing ownership, payment RBAC, limited patient access, PHI redaction)
- Patient chart Load More wired to existing chart APIs
- Billing filters/pagination, transactional pay, void (existing enum)
- Dashboard KPI accuracy + specialty ops homes (radiology/referrals)
- Notifications via existing outbox only (dedupe/retry; no new queue architecture)
- Production hardening: seed wipe gate, Jest natural exit, global errors, request IDs, structured HTTP logs, backup runbook
- S4 Option B: greenfield bootstrap for **new empty DBs only**; legacy migration history on `mcos` untouched

## Release status

| Check | Result |
|-------|--------|
| Version | **v1.2** |
| Tag | **`v1.2-production-ready`** |
| Commit | **`5323852cf7a11a3ac49ec43f16a024f6e0ab0a2b`** — resolve via `git rev-parse v1.2-production-ready^{commit}` |
| API tests | **194/194 PASS** (natural Jest exit; no `--forceExit`) |
| API production build | **PASS** |
| Web production build | **PASS** |
| `mcos` migration status | **Up to date** (10 migrations, 0 pending) |
| Greenfield bootstrap | **PASS** on disposable `mcos_v12_dryrun` (`ALLOW_GREENFIELD_BOOTSTRAP=true`) |
| Seed safety | **PASS** — refuse wipe without `ALLOW_SEED_WIPE=true` |
| API smoke | **PASS** — login, `/auth/me`, reports/reception, billing invoices, notifications (+ `x-request-id`) |
| Arabic browser smoke | **PASS** — login, dashboard, patients, appointments, reports, billing, notifications, laboratory, pharmacy, nursing, radiology, referrals |

## Paths (ops)

| Environment | Procedure |
|-------------|-----------|
| Existing DB (`mcos`) | `npx prisma migrate deploy` — never greenfield bootstrap |
| New empty DB | `ALLOW_GREENFIELD_BOOTSTRAP=true` + `npm run greenfield:bootstrap -w api` — see `docs/MIGRATION-ORDER-S4-PROCEDURE.md` |
| Backups | `docs/BACKUP-RESTORE-RUNBOOK.md` |

## Explicit non-actions in this checkpoint

- No rename/edit of legacy Prisma migration folders or SQL
- No `_prisma_migrations` edits on `mcos`
- No migration created for documented schema micro-drift
- No Prisma 6 → 7 upgrade
- No Redis/Kafka/new notification architecture
- No Clinical Core / Lab / Pharmacy / Nursing / Radiology / Referral workflow redesign
- No RBAC redesign beyond Phase A approved permission tweaks already in tree

## Remaining technical debt

- **S4 Option A not done** — empty-DB `migrate deploy` of the legacy chain still fails by design; use greenfield path for new envs
- **`mcos`↔`schema.prisma` micro-drift** (documented; not fixed here): missing uniques on nursing/radiology study records; `RadiologyOrder.updatedAt` default differs
- Patient chart order-type tabs still share one orders pager (Phase B limitation)
- Invoice void does not reverse payments (Phase C product limitation)
- Partial pharmacy notify edge cases remain limited to existing outbox events

## Known limitations

- Greenfield bootstrap must **never** target production/`mcos` (script-blocked)
- Legacy timeline without pagination remains a compat path
- Demo credentials are for non-production seed only

## Rollback

- App: redeploy previous tag `v1.1-production-ready`
- DB: restore from backup per `docs/BACKUP-RESTORE-RUNBOOK.md` (do not “recover” prod via greenfield bootstrap)

## Verification commands (record)

```bash
npm test -w api
npm run build -w api
npm run build -w web
cd apps/api && npx prisma migrate status
# Greenfield (disposable DB only):
# ALLOW_GREENFIELD_BOOTSTRAP=true DATABASE_URL=.../mcos_v12_dryrun npm run greenfield:bootstrap -w api
```
