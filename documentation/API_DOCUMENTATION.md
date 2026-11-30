# REST API Plan (v1)

Base URL `/api/v1`. JSON. Auth: `Authorization: Bearer <access>`; refresh via httpOnly cookie. Swagger UI at `/api/docs` (generated from JSDoc/OpenAPI; each endpoint's request/response schemas are written in the phase that implements it — this plan fixes URLs, permissions and rules).

## 1. Conventions
- **List query params (all list endpoints):** `page` (1), `limit` (20, max 100), `sort` (`-createdAt,name`), `q` (text search), `fields`, plus resource filters. Response `meta{page,limit,total,totalPages}`.
- **Status codes:** 200/201/204; 400 validation; 401 unauthenticated; 403 forbidden; 404; 409 conflict/duplicate/invalid transition; 422 business-rule failure (with `reasons[]`); 429 rate-limit.
- **Idempotency:** `Idempotency-Key` header on payments, bulk clearance, graduation approval.
- **Validation (common):** ObjectId params, ISO dates, trimmed strings, enum checks, unknown fields rejected; resource-specific rules listed below.
- **Expected errors (common):** `VALIDATION_ERROR`, `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `DUPLICATE`, `CONFLICT`, `INVALID_STATUS_TRANSITION`, `BUSINESS_RULE_VIOLATION`, `RATE_LIMITED`.
- Permissions listed are the *required* key; scope rules from USER_ROLES §2 always apply.

## 1a. Implementation status (updated 2026-11-03)
Implemented in Phases 2–4: auth, users, roles, permissions, audit logs, dashboard summary, lookups, files, academic structure (universities, faculties, departments, degrees, programs, courses, academic years, semesters, classrooms) under **`/academic/:slug`**, curriculum, students (incl. admit/activate, documents, photo, export, print, import, portal account), staff, offerings, enrollments, classes, timetable, attendance, student portal (profile, contact, courses, timetable, attendance). Differences from the plan below: academic entities share one generic route `/academic/:slug` instead of one path per resource; student status is changed only through workflow endpoints (`/students/:id/admit`, `/students/:id/activate` now; suspension/transfer/dropout/graduation in Phase 6); there is no `POST /students/:id/status`. **Phase 5 added:** examinations (/exams, components, marks, results workflow, amendments, grading schemes, transcripts, /exam-admission/check), finance (/finance/* categories, structures, invoices, payments with Idempotency-Key, scholarships, awards, exemptions, dashboard, /students/:id/statement) and clearance (/clearance/*, runs, approve, exceptions, revoke/reissue, card.pdf, public GET /verify/clearance/:no), plus portal endpoints (/portal/results|exams|finance|clearance|transcript). Amounts are integer cents. Student affairs, events, alumni, transfers, dropouts, suspensions, graduation and reports are not implemented yet. See `PROJECT_PROGRESS.md` for the exact list.

**Phase 6 (implemented, 2026-11-05):** `/suspensions`, `/resumptions`, `/dropouts` (+`/stats`), `/transfers` (+`/:id/waive-balance`), `/graduation` (+`/candidates`, `/assess`, `/:id/checklist`, `/:id/submit`), `/alumni`, `/certificates/:id/pdf` and `/revoke`, `/affairs/{cases,cases/:id/counseling,disciplinary,clubs,id-cards,report}`, `/events` (+`/open`, `/:id/register`, `/:id/participants`, `/:id/attendance/:rid`, `/:id/report`), `/announcements`, `/portal/{suspensions,resumptions,transfers,affairs/cases,announcements}`, and the public `GET /verify/certificate/:code`. Every approval workflow shares: `GET /`, `GET /:id`, `POST /`, `POST /:id/approve`, `POST /:id/reject` (reason), `POST /:id/cancel`, `POST /:id/documents`. The `nextAction` field on each case tells the client which step is waiting and whether the signed-in user may act.

**Phase 7 (implemented, 2026-11-05):** `GET /reports` (catalog of the reports the caller may view), `GET /reports/:key` (`?format=json|xlsx|pdf`; xlsx/pdf also need `report.export` and are audited; keys: students-by-status, students-by-program, pass-rates, cgpa-distribution, attendance-by-course, fees-by-faculty, payments-by-month, debtors, workflow-cases, alumni-by-year, events-summary), `GET /notifications` (`?unread=true`, paged, `meta.unread`), `GET /notifications/unread-count`, `POST /notifications/:id/read`, `POST /notifications/read-all`. All notification endpoints act only on the caller's own notices.

## 2. Endpoints (plan)

### Auth `/auth`
| Method | URL | Purpose | Permission |
|---|---|---|---|
| POST | /auth/login | username+password → access token, sets refresh cookie | public (rate-limited) |
| POST | /auth/refresh | rotate refresh token | cookie |
| POST | /auth/logout | revoke refresh token | authenticated |
| GET | /auth/me | profile + permissions | authenticated |
| POST | /auth/change-password | change own password (forced on first login) | authenticated |
| POST | /auth/forgot-password, /auth/reset-password | reset flow | public (rate-limited) |

### Users, roles, permissions `/users /roles /permissions`
GET/POST `/users`; GET/PATCH `/users/:id`; POST `/users/:id/reset-password`; POST `/users/:id/lock|unlock`; `auth.user.manage`. GET/POST `/roles`; GET/PATCH/DELETE `/roles/:id` (system roles non-deletable); PUT `/roles/:id/permissions`; `auth.role.manage`. GET `/permissions` (catalog). GET `/audit-logs` (`audit.log.view`; filters: actor, action, entityType, entityId, from, to).

### Students & admissions `/students`
| Method | URL | Purpose | Permission |
|---|---|---|---|
| GET | /students | list/search (q, studentId, faculty, department, program, academicYear, status, sex) | student.record.view (S) |
| POST | /students | register (32 fields; optional photo) | student.record.create |
| POST | /students/check-duplicate | pre-check hard/soft duplicates | student.record.create |
| GET | /students/:id | full profile | student.record.view (S) |
| PATCH | /students/:id | update (status field rejected) | student.record.update |
| GET | /students/:id/profile/:section | personal\|contact\|admission\|academic\|financial\|examination\|attendance\|status-history\|documents | per section |
| GET | /students/:id/status-history | history | student.record.view |
| POST | /students/:id/photo | upload photo | student.record.update |
| GET/POST | /students/:id/documents ; DELETE /students/:id/documents/:docId (soft) | documents | student.document.* |
| GET | /students/:id/print | printable PDF profile | student.record.export |
| GET | /students/export?format=xlsx\|pdf | export filtered | student.record.export |
| POST | /students/import/dry-run , /students/import | legacy Excel import | student.record.create |
| POST | /students/:id/status | **admin direct status change is NOT exposed**; status changes only through workflow endpoints below | — |
| POST | /students/:id/account | create portal user | auth.user.manage |
Validation (create): required fields from form (name, mother's name, sex, nationality, district, enrollment info, faculty/department/program/degree/academic year/class year/semester/mode/language), phone E.164, email format, DOB in past & age ≥ 14 (configurable), program ∈ department ∈ faculty ∈ university. Errors: `DUPLICATE` (studentId/email/phone), `DUPLICATE_SUSPECTED` (409 with matches; resend with `overrideReason`).

### Academic structure
CRUD (GET list/POST/GET:id/PATCH/DELETE soft) for `/universities`, `/faculties`, `/departments`, `/degrees`, `/programs`, `/courses`, `/academic-years`, `/semesters`, `/lookups/:type`; permission `academic.structure.manage` (view for authenticated staff). Extra: GET `/programs/:id/curriculum`, PUT `/programs/:id/curriculum`; POST `/academic-years/:id/set-current`; DELETE refused with 409 if dependents exist.
Enrollment: GET `/enrollments`; POST `/enrollments` (single/bulk; checks prerequisites, student Active, program match, capacity); PATCH `/enrollments/:id/drop`; GET `/students/:id/enrollments`; POST `/students/:id/progress` (promotion; `enrollment.register`).

### Staff `/staff`
GET/POST `/staff`; GET/PATCH `/staff/:id`; GET `/staff/:id/workload?semester=`; POST `/offerings/:id/lecturers` (assign; checks department compatibility & max hours); GET/POST `/staff-attendance`; GET `/staff/export`. `staff.record.manage`.

### Classes, timetable `/classes /classrooms /offerings /timetable`
CRUD classes, classrooms, offerings; POST `/classes/:id/students` (add/remove); POST/PATCH/DELETE `/timetable/slots` (409 `SCHEDULE_CONFLICT` with conflicting resource); GET `/timetable?student=|lecturer=|room=|class=&semester=`; GET `/timetable/export?format=pdf|xlsx`. `timetable.manage`.

### Attendance `/attendance`
POST `/attendance/sessions`; PUT `/attendance/sessions/:id/records` (bulk statuses; lecturer assigned only; locked after window); GET `/attendance` (filters student, lecturer, course, class, date range); GET `/attendance/summary` (percentages); GET `/attendance/export`. Student: `/portal/attendance`.

### Examinations & results `/exams /marks /results /grading /transcripts`
| Method | URL | Purpose | Permission |
|---|---|---|---|
| CRUD | /exams ; /exams/:id/courses ; PATCH /exams/:id/courses/:cid/schedule | periods & schedules | exam.period.manage |
| GET | /exams/:id/students | student exam lists (registered) | exam.period.manage |
| GET/PUT | /offerings/:id/components | assessment components | lecturer S / exam.period.manage |
| PUT | /offerings/:id/marks | bulk mark entry (0..max) | exam.marks.enter (S) |
| POST | /offerings/:id/results/submit | lecturer submit | exam.marks.enter |
| POST | /results/approve , /results/publish | approve / publish (bulk by offering) | exam.result.approve / publish |
| POST | /results/:id/amendments ; POST …/amendments/:aid/approve | post-approval correction | exam.result.approve |
| GET | /results ; /students/:id/results ; /students/:id/gpa | view | scoped |
| GET/PUT | /grading/schemes, /grading/schemes/:id/activate | grading config | exam.grading.configure |
| GET | /students/:id/transcript?format=pdf ; POST /transcripts/issue | transcript & issuance record | exam.result.publish / student.record.export |
| POST | /exam-admission/check | `{studentId \| verificationNo, examCourseId}` → admitted? reasons | exam.admission.check |
| GET | /exams/:id/report | exam statistics | report.exam.view |

### Finance `/finance`
| Method | URL | Purpose | Permission |
|---|---|---|---|
| CRUD | /finance/fee-categories, /fee-structures | setup | finance.fee.manage |
| POST | /finance/invoices ; /finance/invoices/generate (bulk by program/semester) | create | finance.invoice.create |
| GET | /finance/invoices , /invoices/:id ; PATCH …/cancel | | finance.invoice.view |
| POST | /finance/payments (Idempotency-Key; body: student, amount, method, reference, allocations[] optional) | record + allocate (transaction) | finance.payment.record |
| POST | /finance/payments/:id/verify | verify (≠ recorder) | finance.payment.verify |
| POST | /finance/payments/:id/reverse | reversal/refund request→approve | finance.payment.reverse |
| GET | /finance/payments , /payments/:id/receipt (PDF) | | finance.payment.view |
| GET | /students/:id/statement , /students/:id/balance | | finance.* / own |
| CRUD | /finance/scholarships, /scholarship-awards, /exemptions | | finance.scholarship.manage / finance.exemption.approve |
| GET | /finance/dashboard , /finance/reports/* | | report.finance.view |
Validation: amount integer > 0; allocations ≤ amount & ≤ invoice balance; method enum; reference unique per method. Errors: `DUPLICATE_PAYMENT` (returns original), `OVER_ALLOCATION`, `INVOICE_NOT_PAYABLE`.

### Clearance `/clearance`
| Method | URL | Purpose | Permission |
|---|---|---|---|
| CRUD | /clearance/types , /clearance/policies | configuration | clearance.policy.manage |
| POST | /clearance/runs `{examId}` | open run: list registered + evaluation | clearance.run |
| GET | /clearance/runs/:examId/students | evaluation results (filter by status) | clearance.run |
| POST | /clearance/approve `{examId, studentIds[]}` | approve + generate cards (bulk, transaction per student, idempotent) | clearance.approve |
| POST | /clearance/exceptions | special financial approval w/ reason | clearance.exception |
| POST | /clearance/:id/revoke ; POST /clearance/:id/reissue | | clearance.revoke |
| GET | /clearance , /clearance/:id , /clearance/:id/history | search by studentId/name/verificationNo | clearance.view |
| GET | /clearance/:id/card.pdf | printable card | clearance.view / own |
| GET | /verify/clearance/:verificationNo | **public** minimal verification | public (rate-limited) |
| GET | /portal/clearance | own cards | student |

### Student affairs `/affairs`
CRUD `/affairs/cases` (+ `/:id/assign`, `/:id/status`, `/:id/notes` counseling-only), `/affairs/disciplinary`, `/affairs/clubs` (+ members, leaders), `/affairs/activities`, `/affairs/id-cards` (issue/reissue); GET `/affairs/reports`. Permissions `affairs.*`; students POST `/portal/affairs/requests`.

### Events `/events`
CRUD + POST `/events/:id/publish|cancel`; POST `/events/:id/register`; GET `/events/:id/participants`; POST `/events/:id/attendance`; GET `/events/:id/report`; GET `/announcements`, POST `/announcements`. `event.manage`; register for self.

### Lifecycle workflows
| Resource | Endpoints | Permission |
|---|---|---|
| Suspensions `/suspensions` | POST (apply), GET, GET :id, POST :id/approve, POST :id/reject, POST :id/extend, POST :id/documents | suspension.manage / .approve |
| Resumptions `/resumptions` | POST (apply `{suspensionId}`), POST :id/approve, :id/reject | suspension.approve |
| Transfers `/transfers` | POST (type external\|internal), GET, GET :id, POST :id/clearance-check, POST :id/approve (per approver step), POST :id/reject, POST :id/complete | transfer.apply / transfer.approve |
| Dropouts `/dropouts` | POST, GET, :id/approve, :id/reject | dropout.manage / approve |
| Graduation `/graduation` | GET /graduation/candidates, POST /graduation/assess `{studentIds}`, POST /graduation/:id/submit, POST /graduation/:id/approve (→ Graduated + alumni, transaction), POST :id/reject, GET /graduation/records, POST /certificates/generate, GET /certificates/:id.pdf, GET /verify/certificate/:code (public) | graduation.* |
| Alumni `/alumni` | GET, GET :id, PATCH :id (employment/membership), GET export. **No POST** — created only by graduation service | alumni.view / manage |
All approve endpoints return the updated workflow doc plus the new student status; guards return `INVALID_STATUS_TRANSITION`.

### Reports `/reports`
GET `/reports/students|academic|financial|institutional/:name` with filters `from,to,academicYear,semester,faculty,department,program,status`; `format=json|pdf|xlsx`. Names include: students-by-faculty/department/program/year/sex, new-admissions, graduates, transfers, dropouts, suspensions, enrollment, exam-performance, gpa-cgpa, pass-fail, attendance, lecturer-workload, collections, outstanding, payment-history, semester-financial, clearance-stats, fee-trends, event-participation, alumni. `report.<area>.view|export`.
Dashboard: GET `/dashboard/summary`, `/dashboard/charts/:name`, `/dashboard/recent` — computed from DB, role-scoped.

### Notifications, announcements, settings, files
GET `/notifications`, PATCH `/notifications/:id/read`, POST `/notifications/read-all`; GET/PUT `/settings/:group` (`settings.manage`); GET `/files/:id` (authorized stream); GET `/health`.

### Student Portal `/portal` (identity from token only)
GET `/portal/me`, PATCH `/portal/me/contact`; `/portal/courses`, `/portal/timetable`, `/portal/attendance`, `/portal/exams`, `/portal/results` (published only), `/portal/gpa`, `/portal/invoices`, `/portal/payments`, `/portal/receipts/:id`, `/portal/clearance`, `/portal/announcements`, `/portal/events` (+ register), `/portal/affairs/requests`, `/portal/suspension` (apply), `/portal/transfers` (apply), `/portal/documents`.

