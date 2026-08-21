# RELEASE CANDIDATE v1.0

**Status:** FROZEN — Release Candidate  
**Product:** Medical Center OS (MCOS)  
**Baseline date:** 2026-08-21  
**Classification:** PASS WITH TECHNICAL DEBT (approved)

This document records the official Release Candidate baseline.  
**Do not** implement new features, redesign modules, or modify frozen architecture without explicit approval.

---

## 1. System overview

MCOS is a multi-organization medical center operations platform with:

- NestJS API (`apps/api`, `/api/v1`)
- Next.js web app (`apps/web`, locale-aware Arabic RTL `/ar/...`)
- Shared enums/permissions (`packages/shared`)
- PostgreSQL + Prisma

Demo password (seeded users): `Password123!`

---

## 2. Modules (frozen)

| Module | Status |
|--------|--------|
| Patient | APPROVED / FROZEN |
| Appointments & Encounters | APPROVED / FROZEN |
| Clinical Consultation Workspace | APPROVED / FROZEN |
| Clinical Orders Core | APPROVED / FROZEN |
| Laboratory | APPROVED / FROZEN |
| Pharmacy | APPROVED / FROZEN |
| Nursing | APPROVED / FROZEN |
| Radiology | APPROVED / FROZEN |
| Referral | APPROVED / FROZEN |
| RBAC / Permissions | APPROVED / FROZEN |
| Patient Timeline | APPROVED / FROZEN |
| Notifications / Outbox | APPROVED / FROZEN |
| Audit | APPROVED / FROZEN |
| Organization isolation | APPROVED / FROZEN |

Out of RC scope (existing stubs/debt only): advanced Reports, Billing pagination, AI.

---

## 3. Architecture

- **Identity:** Org-scoped users, roles, permissions  
- **Clinical spine:** `Patient` → `Appointment` / `Encounter` → `ClinicalOrder` (+ items)  
- **Department satellites:** `LabOrder`, `PharmacyOrder`, `NursingOrder`, `RadiologyOrder`, `ReferralOrder`  
- **Core status changes:** only via `ClinicalOrdersService.transition()`  
- **Timeline:** single `PatientTimelineEvent` stream  
- **Notifications:** outbox → role/user dispatch (PHI-safe payloads)  
- **Audit:** ID/status metadata; no unnecessary PHI in audited clinical/patient payloads  

---

## 4. Roles & permissions

Supported roles:

- `SUPER_ADMIN`
- `CENTER_ADMIN` (radiology break-glass)
- `MANAGER` (no department processing queues)
- `DOCTOR` (create/review orders; referral queue sent/received; **no** org-wide radiology queue)
- `RECEPTIONIST`
- `LAB_TECH`
- `PHARMACIST`
- `NURSE`
- `RADIOLOGY_TECH`
- `REFERRAL_COORDINATOR`
- `ACCOUNTANT` (billing/reports only; not a clinical processor)

Locked radiology policy:

- Queue/process: `RADIOLOGY_TECH`; break-glass: `CENTER_ADMIN`; full: `SUPER_ADMIN`
- Doctor/Manager: **no** org-wide radiology queue

---

## 5. Main workflows

1. Reception: register patient → book appointment → arrive  
2. Doctor: start encounter → consultation (symptoms, vitals, notes, diagnosis, plans)  
3. Doctor: create Lab / Pharmacy / Nursing / Radiology / Referral orders on `IN_PROGRESS` encounter  
4. Department processors complete in-flight work via approved substate machines + Core `transition()`  
5. Doctor closes encounter (new orders blocked; in-flight may finish)  
6. Archived patient: new clinical work blocked; in-flight may finish  

Patient Profile (`/ar/patients/[id]`) is the central clinical entry for authorized clinical roles (includes Referrals tab).

---

## 6. Database / migrations

| Item | Value |
|------|--------|
| Migrations found | 10 |
| Pending | 0 |
| Status | **Database schema is up to date** |

Applied migrations (folder names):

1. `20260819120000_init`
2. `20260819040000_appointments_encounters_hardening`
3. `20260819053000_clinical_consultation_workspace`
4. `20260820021000_clinical_orders_core_indexes`
5. `20260820024000_laboratory_hardening`
6. `20260820031000_pharmacy_hardening`
7. `20260820041000_nursing_hardening`
8. `20260820052000_radiology_hardening`
9. `20260820063000_referral_hardening`
10. `20260820173000_radiology_queue_rbac`

---

## 7. API status

| Item | Value |
|------|--------|
| Package version | `0.1.0` (`apps/api`) |
| Build | **PASS** (`nest build`; `dist/main.js` present at freeze) |
| Base path | `/api/v1` |
| Default local URL | `http://localhost:4000` |

---

## 8. Testing status

| Item | Value |
|------|--------|
| Command | `npm test -w api` |
| Suites | 14 |
| Tests | **131 / 131 PASS** |
| Consecutive clean runs (Final QA) | 2 (no manual reseed between runs) |
| E2E journey | Covered in `test/e2e-journey.api.spec.ts` |
| Role matrix | Covered in `test/role-matrix.api.spec.ts` |

---

## 9. Browser QA status

| Item | Value |
|------|--------|
| Locale | Arabic `/ar/...` |
| Checks | **89 / 89 PASS** |
| Desktop 1280px | PASS |
| Tablet 768px | PASS |
| Mobile 390px | PASS |
| Arabic RTL | PASS |
| Navigation / privacy smoke | PASS |

Deep transactional click-paths are represented by API E2E (see technical debt #7).

---

## 10. Security status

| Area | Result |
|------|--------|
| Cross-organization isolation | **PASS** |
| RBAC / queue visibility | **PASS** |
| Reception excluded from clinical queues / referral | **PASS** |
| Doctor/Manager radiology org-wide queue forbidden | **PASS** |

---

## 11. Privacy / audit status

| Area | Result |
|------|--------|
| Audit PHI hygiene (IDs/status metadata) | **PASS** |
| Timeline integrity (single stream, linked IDs) | **PASS** |
| Notifications (correct actors, no Reception clinical, no unnecessary PHI) | **PASS** |

---

## 12. Known technical debt (do not fix in RC freeze)

1. Reports/Billing pagination and large queries  
2. Patient chart historical-data caps (encounters/orders/results take limits)  
3. `pendingForDoctor` `take: 50`  
4. Jest `--forceExit` / open handles  
5. Prisma 6 → 7 upgrade notice  
6. Legacy Lab timeline duplicate event types retained in DB (UI de-dupes presentation)  
7. Deep browser click-path coverage represented by API E2E tests  

---

## 13. Known limitations

- No git repository initialized in this workspace at freeze time (no commit hash available)  
- Web production `.next/BUILD_ID` may be absent after clean/dev cycles; last production build during Final QA was **PASS**  
- Doctor retains intentional `referral:queue` (sent/received views)  
- Core cancel may leave satellite substate lagging; processing blocked via Core terminal + `actionable=false`  
- Advanced Reports/Billing/AI are not RC deliverables  

---

## 14. Release checklist

- [x] Architecture freeze declared  
- [x] API tests 131/131  
- [x] Browser QA 89/89  
- [x] API build PASS  
- [x] Web build PASS (Final QA)  
- [x] Migrations 10 applied / 0 pending  
- [x] Cross-org / RBAC / Audit / Timeline / Notifications PASS  
- [x] Technical debt documented (not fixed)  
- [x] This baseline document created: `docs/RELEASE-CANDIDATE-v1.md`  
- [ ] Git remote / commit tagging — **blocked until git is initialized and history is established by the project owner**  

---

## Baseline fingerprints

| Fingerprint | Value |
|-------------|--------|
| Release Candidate | **v1.0** |
| Git commit / hash | **N/A — workspace is not a git repository** (`.git` absent) |
| API package version | `0.1.0` |
| Web package version | `0.1.0` |
| Migrations | 10 applied, 0 pending |
| API tests | 131 PASS |
| Browser QA | 89 PASS |

### Working-tree notes (non-destructive)

At freeze time:

- **No git repo** → cannot report dirty/clean commit state via `git status`
- Local QA tooling folder may exist: `tmp-browser-qa/` (Playwright scripts/report artifacts from Browser QA). This is **not** application source; do not treat as a product feature. Keep or delete as ops preference; do not merge into clinical modules.
- Application modules listed above must remain unmodified without explicit approval.

---

*End of Release Candidate v1.0 baseline.*
