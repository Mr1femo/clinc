# Migration order (S4) — Option B greenfield bootstrap

**Status:** Option B **implemented** (greenfield path only).  
**Legacy migration folders and live `mcos` history were not modified.**

| Path | Use when | Tooling |
|------|----------|---------|
| **Existing DB** | Database already has Prisma migration history (e.g. `mcos`) | `prisma migrate deploy` against current `prisma/migrations/` |
| **New / empty DB** | Brand-new environment, empty Postgres database | Greenfield bootstrap (`db push` from `schema.prisma` + baseline legacy migrations) |

---

## Why empty `migrate deploy` still fails (legacy chain)

Prisma applies folders in **lexicographic name order**. Two hardening folders sort **before** `*_init`, so a naïve `migrate deploy` on an empty DB fails (`Appointment` does not exist).  

That legacy chain is **intentionally left unchanged** so existing databases keep working. New databases must **not** rely on empty-DB `migrate deploy` of the legacy chain.

---

## When to use each path

| Situation | Path |
|-----------|------|
| Day-to-day deploy to `mcos` / any already-migrated prod/staging | **Existing DB** |
| First setup of a new hospital/env with an empty database | **New DB (greenfield)** |
| Restore from backup onto empty host | Restore dump (see backup runbook); then **Existing DB** deploy for *new* migrations only |
| “Fix” production by re-running greenfield | **FORBIDDEN** |

### Explicit warning

**Never** run the greenfield bootstrap against an existing production database.  
It is only for **empty** databases whose name is not `mcos` / `prod` / etc.  
Using it to “refresh” production is a data-loss / history-corruption risk and is blocked by script guards.

---

## Existing DB deployment procedure

Source of truth for *new* changes going forward: add normal Prisma migrations; apply with deploy.

```bash
# From repo root — points at existing DATABASE_URL (e.g. mcos)
cd apps/api
npx prisma migrate status    # expect: Database schema is up to date!
npx prisma migrate deploy    # applies only pending migrations (none today)
```

**Do not** set `ALLOW_GREENFIELD_BOOTSTRAP` for this path.  
**Do not** run `greenfield-bootstrap` against `mcos`.

### Backup requirements (existing)

Before any `migrate deploy` that applies new SQL: take a `pg_dump` (see `docs/BACKUP-RESTORE-RUNBOOK.md`).

### Verification (existing)

```bash
npx prisma migrate status
# API smoke: login + critical GETs
```

### Recovery (existing)

Restore from pre-migrate dump; redeploy previous app artifact if needed.  
Do **not** “recover” by running greenfield bootstrap on the restored DB if history/data already exist — restore the dump instead.

---

## New DB bootstrap procedure (greenfield)

**Source of truth:** `apps/api/prisma/schema.prisma` only (no second hand-maintained squashed SQL file).

**Mechanism:**

1. `prisma db push` — materialize current schema onto the empty DB.  
2. `prisma migrate resolve --applied <each legacy folder>` — on **this new DB only**, record the legacy folders as applied so **future** `migrate deploy` runs only *new* migrations.  
3. Does **not** execute the legacy migration SQL (avoids the broken lexical order).

### Required environment

| Variable | Value |
|----------|--------|
| `DATABASE_URL` | Postgres URL of the **new empty** database (must not be `mcos`) |
| `ALLOW_GREENFIELD_BOOTSTRAP` | `true` |

### Commands

```bash
# 1) Create an empty database (example names — never use mcos)
#    createdb mcos_new_env   OR docker/psql CREATE DATABASE ...

# 2) Bootstrap (from repo root)
cd apps/api
set ALLOW_GREENFIELD_BOOTSTRAP=true          # Windows cmd
# export ALLOW_GREENFIELD_BOOTSTRAP=true     # bash
set DATABASE_URL=postgresql://mcos:mcos@localhost:15432/mcos_new_env

npm run greenfield:bootstrap
# equivalent: node prisma/greenfield-bootstrap.js
# or from root: npm run db:greenfield

# 3) Optional demo seed (empty DB — ALLOW_SEED_WIPE not required)
npm run seed

# 4) Point the API at the new URL and start
```

PowerShell example:

```powershell
$env:ALLOW_GREENFIELD_BOOTSTRAP = "true"
$env:DATABASE_URL = "postgresql://mcos:mcos@localhost:15432/mcos_s4_dryrun"
npm run greenfield:bootstrap -w api
```

### Script safety guards

- Requires `ALLOW_GREENFIELD_BOOTSTRAP=true`
- Refuses DB names: `mcos`, `mcos_prod`, `production`, `prod`
- Refuses if `public` schema already has any tables

### `prisma migrate status` after greenfield

Expect: **Database schema is up to date** with all legacy migration folders listed as applied (baselined), **0 pending**.

After bootstrap, day-2+ deploys on that environment use the **same** `migrate deploy` as existing DBs for any **new** migration folders you add later.

### Backup requirements (greenfield)

Before bootstrap: DB must be empty (nothing to lose).  
After bootstrap + seed: take a first operational dump before going live.

### Verification (greenfield)

```bash
npx prisma migrate status
# Schema parity vs schema.prisma (authoritative):
npx prisma migrate diff --from-url "%NEW_URL%" --to-schema-datamodel prisma/schema.prisma --script
# Expect empty / comments-only

# Optional compare to live mcos (may show pre-existing micro-drift — see below)
npx prisma migrate diff --from-url "%NEW_URL%" --to-url "%MCOS_URL%" --script

# Seed + API login smoke against the new DATABASE_URL
```

#### Known micro-drift vs live `mcos` (pre-existing; not introduced by greenfield)

Greenfield matches **`schema.prisma`**. Live `mcos` (as of S4 Option B dry-run) differs slightly:

| Object | `schema.prisma` / greenfield | live `mcos` |
|--------|------------------------------|-------------|
| `NursingProcedureRecord(nursingOrderId, orderItemId)` unique | present | missing |
| `RadiologyStudyRecord(radiologyOrderId, orderItemId)` unique | present | missing |
| `RadiologyOrder.updatedAt` DEFAULT | none (`@updatedAt` only) | `DEFAULT CURRENT_TIMESTAMP` |

Do **not** “fix” this by rewriting legacy migrations. A future **additive** migration on the existing-DB path can align `mcos` if desired (separate approval).

### Recovery / rollback (greenfield)

- If bootstrap fails mid-way: `DROP DATABASE` the empty target and recreate; re-run bootstrap.  
- If a greenfield DB was created by mistake on the wrong host: drop that DB; **do not** run bootstrap against production.  
- App rollback: redeploy previous artifact; schema rollback only via backup restore (backup runbook).

---

## Problem summary (historical)

| Environment | Behavior |
|-------------|----------|
| Applied DB (`mcos`) | `migrate status` up to date — **leave alone** |
| Empty DB + `migrate deploy` | Fails on `20260819040000_appointments_encounters_hardening` |
| Empty DB + greenfield bootstrap | Supported path for new environments |

### Live `mcos` history note (read-only observation)

`init` was applied first historically; early-timestamp hardening folders were applied later. Lexical folder order ≠ historical apply order. Option B does not rewrite that history.

---

## Rejected for Option B (do not do)

- Rename / reorder / edit existing migration folders or SQL  
- Edit `_prisma_migrations` on `mcos`  
- `migrate resolve` against `mcos`  
- Option A history rewrite without a separate approval  

---

## Dry-run record (executed)

| Item | Result |
|------|--------|
| Disposable DB | `mcos_s4_dryrun` on `localhost:15432` |
| Bootstrap | `ALLOW_GREENFIELD_BOOTSTRAP=true` + `npm run greenfield:bootstrap` → **success** |
| `migrate status` (dryrun) | Up to date — 10 legacy migrations baselined |
| Schema vs `schema.prisma` | Match (SoT) |
| Schema vs live `mcos` | Micro-drift documented above (pre-existing) |
| Seed | Success |
| API smoke (port 4001 → dryrun) | Login 201, `/auth/me` 200, `/notifications` 200 |
| Live `mcos` | Untouched — `migrate status` still up to date; bootstrap **refuses** DB name `mcos` |
| Guard test | `DATABASE_URL=…/mcos` → refused |

## Rollback tag

App code: `v1.1-production-ready` remains a known tag. DB: backup runbook only.
