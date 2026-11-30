# PROJECT PROGRESS — SOS UMS

**Current phase:** All 7 phases complete — Phase 7 approved 2026-11-05 (go-live preparation remains)
**Last updated:** 2026-11-05

## Phase history
- Phase 1 (design) — approved 2026-11-02 · Phase 2 (backend foundation) — 2026-11-03 · Phase 3 (frontend foundation) — 2026-11-03 · Phase 4 (core university management) — 2026-11-04 · Phase 5 (examinations & finance) — 2026-11-04 · Phase 6 (student affairs, events, alumni, status workflows) — approved 2026-11-05.
- Phase 7 — implemented, tested and checked in the browser; see below. **All 18 modules now have working pages; no placeholders remain.**

## Choices you confirmed for Phase 7
| Topic | Choice |
|---|---|
| Notifications | In-app only (bell + page); e-mail can be added later with an SMTP server |
| Report exports | Excel (.xlsx) and PDF for every report |
| Deployment guide | Generic Node server + MongoDB Atlas behind nginx/Caddy |

## Completed in Phase 7

**Notifications (Module 17)** — a bell with an unread badge (refreshed every minute) in the staff app and the student portal, a "see all" page with unread filter, mark-as-read / mark-all-read. Notices are created *inside the same database transaction* as the event, so a rolled-back action leaves no notice. Triggers: a suspension/resumption/dropout/transfer/graduation case needs **your** action (right Dean by faculty, receiving Dean, Registrar); your request was approved or rejected (with reason); the student is told about their own application. Users only ever read their own notices; old notices expire after 180 days.

**Reports & analytics (Module 16)** — 11 reports in four groups, computed live and limited to the user's data scope and permission: students by status; students by faculty/program/class year/sex; pass rates by course; CGPA distribution; attendance by course; invoiced/collected/outstanding by faculty; verified payments by month; students with balances; status-case overview; alumni by year; events and participation. Each shows a chart where useful, totals, and the time generated. **Excel and PDF export** need the separate `report.export` permission and are recorded in the audit log.

**Audit review** — the existing audit-log page (filters by actor, action, entity, outcome, date) remains; report exports and counseling reads now appear in it.

**Performance** — route-level code splitting: the first download dropped from one **1.11 MB** file to a **330 KB** entry file (106 KB gzip); each module and the chart library load on first use. Database indexes were added for notifications.

**Security** — written security review (`documentation/SECURITY_REVIEW.md`), a new security test suite (headers, CORS, body limit, authentication on every module, tampered token, student isolation, no hash leakage, operator injection, public verification), production now **fails at start-up** if `FIELD_ENCRYPTION_KEY` is missing or invalid, error screens show a reference (request) id for support.

**Documentation** — `DEPLOYMENT_GUIDE.md` (Atlas, environment, systemd, nginx, backups, monitoring, rollback), `USER_GUIDE.md`, `SECURITY_REVIEW.md`, updated README and API documentation.

## Bugs found and fixed in this phase
- `.env.example` described the encryption key as base64; the code requires 64 hex characters — corrected (example, README, start-up check).
- Final approval of a suspension is recorded as status `active`, which the first version of the notifier ignored, so the requester was not told — fixed and covered by a test; the hourly scheduler no longer re-sends "approved".
- Lazy-loaded pages exceeded the 1-second default of the test library — test timeout raised.

## Testing results
- Backend: **12 suites, 178 tests, all passing** (new: notifications, reports and exports, security).
- Frontend: **36 tests passing**; production build succeeds.
- Browser check against the real API: signed in as a throwaway administrator, opened all 11 reports (no errors; empty reports show an honest empty state because the development database holds no students yet), downloaded a real `.xlsx` (6.8 KB) and a real `.pdf`, opened the bell. The throwaway user was removed. Notification content and exports with data are verified by the automated tests, not by hand in the browser.
- `npm audit`: frontend 0 vulnerabilities; backend 5 moderate advisories in `exceljs`/`swagger-jsdoc` dependencies — assessed as not exploitable here (details in the security review).

## Known issues / notes
- No e-mail or SMS delivery (your choice); users see notices when they open the system.
- No two-factor authentication and no self-service password reset (administrator resets) — recommended future enhancements.
- Rotating `FIELD_ENCRYPTION_KEY` needs a re-encryption script (not built).
- A payment reversed after a clearance card was issued does not revoke the card automatically (rule CL-4).
- Reports have few filters (status, semester via API). Scheduled/e-mailed reports are not built.
- I recommend a professional penetration test and a staging dry-run (admission → results → graduation) before real student data is loaded.

## Technical decisions (Phase 7)
Notifications are written by a Mongoose plugin using the case document's own transaction session; the report catalog is data-driven so one renderer produces the JSON, Excel and PDF versions; every report starts from the same student-scope filter used elsewhere; exports re-run the report server-side (never trust client data); lazy routes keep the first load small.

## Requirement changes
None.

## Project status
All seven phases are implemented. Remaining before go-live: staging dry-run with real policies, penetration test, production environment setup per the deployment guide, user training.
