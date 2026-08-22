# Production backup and recovery runbook

Practical Postgres backup/restore for Medical Center OS (Prisma + PostgreSQL).  
Do **not** run destructive restore steps against a live production database without a maintenance window and verified backup.

## Goals

- Recover from disk failure, accidental data loss, or bad deploy
- Keep RPO/RTO realistic for a single-center deployment
- Verify restores before cutting over

## Recommended backup frequency

| Type | Frequency | Retention (starting point) |
|------|-----------|----------------------------|
| Full logical dump (`pg_dump`) | Daily (off-peak) | 14–30 days |
| Before migrations / seed wipe / major release | On demand | Keep until next successful release + 7 days |
| WAL / continuous (optional) | If using managed Postgres PITR | Per provider RPO (e.g. 5–15 min) |

For a clinic-sized DB, **daily full dump + pre-migration dump** is usually enough. Prefer the host/provider automated backups when available; keep at least one offline copy.

## What to back up

1. **Database** — full schema + data (`public` schema including `_prisma_migrations`)
2. **Secrets** — JWT secrets, DB URL (store in a vault, not in the dump)
3. **App version** — git tag / deploy artifact that matches the schema
4. **Optional** — uploaded patient documents if stored on disk/object storage (outside Postgres)

## Backup procedure (logical dump)

Replace connection values with production credentials (never commit them).

```bash
# Example — run from a secure ops host
export PGHOST=...
export PGPORT=5432
export PGUSER=...
export PGDATABASE=mcos
export TIMESTAMP=$(date -u +%Y%m%dT%H%M%SZ)
export BACKUP_FILE="mcos-${TIMESTAMP}.dump"

pg_dump --format=custom --no-owner --no-acl -f "$BACKUP_FILE"

# Optional checksum
sha256sum "$BACKUP_FILE" > "${BACKUP_FILE}.sha256"
```

Store `$BACKUP_FILE` + checksum in durable storage (S3/Azure Blob/encrypted disk).

### Pre-migration / pre-seed snapshot

Always dump immediately before:

- `prisma migrate deploy`
- Any use of `ALLOW_SEED_WIPE=true`
- Major version cutovers

## Restore procedure (non-destructive rehearsal first)

**Never restore over production without approval.** Rehearse on a scratch database.

### 1. Create a scratch database

```bash
createdb mcos_restore_rehearsal
```

### 2. Restore into scratch

```bash
pg_restore --clean --if-exists --no-owner --no-acl -d mcos_restore_rehearsal "$BACKUP_FILE"
```

### 3. Verify

```bash
# Migration history present
psql -d mcos_restore_rehearsal -c 'SELECT migration_name, finished_at FROM "_prisma_migrations" ORDER BY finished_at;'

# Spot-check counts (adjust expectations to your dump)
psql -d mcos_restore_rehearsal -c 'SELECT COUNT(*) FROM "Organization";'
psql -d mcos_restore_rehearsal -c 'SELECT COUNT(*) FROM "Patient";'
psql -d mcos_restore_rehearsal -c 'SELECT COUNT(*) FROM "User";'

# Point API at scratch (local only) and run smoke: login, patient list, billing list
```

Also confirm checksum:

```bash
sha256sum -c "${BACKUP_FILE}.sha256"
```

### 4. Production cutover (maintenance window)

Only after rehearsal succeeds:

1. Announce downtime; stop API (and web if needed).
2. Take a **final** dump of current production (rollback insurance).
3. Restore into production DB (or swap to a restored standby).
4. Run `npx prisma migrate status` — expect **up to date**, 0 pending.
5. Start API/web; run smoke: login, dashboard, reports, billing, notifications.
6. Monitor error logs / request IDs for 30–60 minutes.

Illustrative restore (destructive — production only with approval):

```bash
# STOP — do not run against live prod without explicit approval
pg_restore --clean --if-exists --no-owner --no-acl -d mcos "$BACKUP_FILE"
```

## Rollback considerations

| Scenario | Action |
|----------|--------|
| Bad app deploy, schema unchanged | Redeploy previous git tag / artifact; no DB restore |
| Migration applied incorrectly | Prefer forward-fix migration; restore from pre-migration dump only if fix is unsafe |
| Accidental seed wipe | Restore from pre-wipe dump; rotate any exposed demo credentials |
| Partial corruption | Restore to scratch, export needed rows, or full cutover |

**Seed note:** Production seed wipe requires `ALLOW_SEED_WIPE=true`. Prefer restore from backup over re-seeding production.

## Prisma / greenfield note (S4)

Existing applied databases are fine. **Empty** databases currently fail `prisma migrate deploy` because hardening folders sort before `init` (see `docs/MIGRATION-ORDER-S4-PROCEDURE.md`). New environments need an approved S4 procedure — do not improvise history edits during an emergency restore of an **already-applied** DB.

## Contacts / checklist (fill for your ops)

- [ ] Backup destination and encryption owner
- [ ] Who can approve production restore
- [ ] RPO/RTO targets
- [ ] Last successful restore rehearsal date
