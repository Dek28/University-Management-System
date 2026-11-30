# Development Roadmap

Each phase ends with: tests green, docs and `PROJECT_PROGRESS.md` updated, run instructions, demo, **your approval** before the next phase.

| Phase | Scope | Main DB changes | Key deliverables / exit criteria |
|---|---|---|---|
| **1 – Design** (done) | SRS, workflows, DB, API plan, UI, roadmap | none | Your approval + answers to blocking questions |
| **2 – Backend foundation** | Project setup, env config, MongoDB replica set verified, models for identity + settings + lookups, JWT auth w/ refresh rotation, user/role/permission management, permission & scope middleware, validation, error handling, audit logging, Swagger, seeds (roles, permissions, lookups, super admin) | users, roles, permissions, refreshTokens, auditLogs, lookups, systemSettings, counters, files | Auth + RBAC tests incl. forbidden cases; transaction helper test; `/health` shows replica set; Swagger live |
| **3 – Frontend foundation** | Vite+React+Tailwind, router, login, auth context + refresh, protected routes, admin layout (sidebar/topbar), reusable components, role-aware nav, portal layout shell | — | Login → dashboard shell; permission-filtered menu; responsive checks |
| **4 – Core university** | Academic structure, admission wizard (32 fields), students list/profile/documents/status history, duplicate checks, ID numbering, lifecycle service (core), staff, classes, timetable w/ conflict locks, attendance, legacy Excel import tool | students, studentStatusHistory, studentDocuments, academic collections, staff, classes, timetable*, attendance*, enrollments | Workflow tests: admission, duplicate ID, enrollment, attendance, timetable conflicts; dashboard v1 (real data) |
| **5 – Exams & finance** | Exams, marks, grading config, GPA/CGPA, result workflow, transcripts; fee structures, invoices, payments, allocations, receipts, scholarships/exemptions; clearance policy/run/cards (PDF+QR), verify, exam admission check; student portal pages for these | exam*, marks, results, finance*, clearance* | Tests: GPA calc, payment allocation, duplicate payment, clearance uniqueness/verify/exceptions, auth negatives; concurrency tests |
| **6 – Institutional administration** | Student affairs, events, suspensions/resumptions, transfers (internal/external), dropouts, graduation → alumni, certificates; portal applications | workflow collections, alumni, certificates, affairs*, events* | Tests: all status transitions, graduation→alumni atomicity, no duplicate alumni, audit history |
| **7 – Reports & finalization** | Reports + PDF/Excel exports, notifications (in-app/email), audit review UI, performance/index tuning, security testing, full integration/E2E, deployment & user docs, backup/restore drill | — | UAT checklist, security checklist, load sanity at target volume, deployment guide |

## Dependencies & order rationale
Auth/RBAC before everything; academic structure before students (placement refs); students before enrollments/finance; finance + exams before clearance; lifecycle service built in Phase 4 and *extended* (not rewritten) by Phase 6 workflows; reports last since they read all collections. Dashboard grows each phase (cards appear as data sources exist; none hardcoded).

## Rough sizing (for planning only)
Phase 2: M · 3: M · 4: XL · 5: XL · 6: L · 7: L. Time depends on review turnaround and policy answers (Q1–Q9 are the critical path).

## Technical risk register
| # | Risk | Likelihood/Impact | Mitigation |
|---|---|---|---|
| R1 | No replica set → transactions fail | M/H | Startup check, documented setup, memory-server in tests |
| R2 | Policy undecided (grading, clearance %) | H/H | Configurable engine; seeds only after approval |
| R3 | Legacy data inconsistent | H/M | Import dry-run + report; synthetic dev data |
| R4 | Over-large Student document / denormalization drift | M/M | Keep arrays bounded; derived fields updated only by services; reconciliation jobs |
| R5 | Authorization gaps | M/H | Deny-by-default, generated route/permission matrix test, scope helpers |
| R6 | Double payments/cards under concurrency | M/H | Unique/partial indexes, idempotency keys, transactions, concurrency tests |
| R7 | PDF/QR rendering fidelity | M/L | PDFKit templates reviewed against mockup early in Phase 5 |
| R8 | Scope size | H/M | Phase gates; shared services; no module postponed but sequenced |
| R9 | Personal data exposure | M/H | Scope filtering, audit of sensitive reads, minimal public verify payload, no real data in repo |
