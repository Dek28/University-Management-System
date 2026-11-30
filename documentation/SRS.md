# Software Requirements Specification — SOS UMS

Version 0.1 (Phase 1 draft) · 2026-11-02

## 1. Introduction
**Purpose.** Define the requirements for SOS University Management System (SOS UMS), an integrated information system for academic, administrative, financial, examination, student-affairs and lifecycle operations.
**Scope.** 18 modules over one centralized MongoDB database, a React admin web app, a separate Student Portal, and a REST API.
**Definitions.** *Lifecycle status* = student's one official status. *Clearance* = financial approval to sit an examination. *Eligibility* = academic permission to sit (attendance, registration).

## 2. Stakeholders / actors
Super Admin, University Management, Registrar, Admissions Officer, Academic Affairs Officer, Dean, Head of Department, Examination Officer, Finance Officer, Student Affairs Officer, Event Manager, Lecturer, Student (13 roles — see USER_ROLES_AND_PERMISSIONS.md). External: verifiers of certificates/QR (public verification endpoint).

## 3. Overall description
- **Environment:** Browser (desktop/tablet/mobile) → Express REST API → Mongoose → MongoDB replica set.
- **Constraints:** MERN only; env-based secrets; transactions need replica set; real data only (no hardcoded statistics).
- **Assumptions:** see §9 and open questions in PHASE1_DESIGN_REVIEW.md.

## 4. Functional requirements
IDs are `FR-<module>-<n>`. Priority: M = must, S = should. (Detailed rules in WORKFLOWS_AND_BUSINESS_RULES.md.)

### M1 Dashboard
- FR-DASH-1 (M) KPI cards computed by aggregation: total / active / newly admitted / graduated / transferred / dropped-out / suspended students; staff & lecturers; faculties, departments, programs, courses; total collections; outstanding balances; exam statistics; upcoming events.
- FR-DASH-2 (M) Charts: students by year & sex, status distribution, fee trend. Recent activities (from audit log), recent payments, notifications, quick actions.
- FR-DASH-3 (M) Role-specific dashboards (Finance → finance KPIs; Lecturer → my courses/classes; Dean → faculty; Student → portal home). Data filtered by the user's scope.
- FR-DASH-4 (S) Academic-year filter (as in mockup). Server-side caching of heavy aggregates (short TTL).

### M2 Admission & Registration
- FR-ADM-1 (M) Register student using the **32 verified form fields** (grouped Personal/Contact/Admission/Academic) via a 5-step wizard.
- FR-ADM-2 (M) Generate unique Student ID atomically; validate a manually supplied ID against the pattern and uniqueness.
- FR-ADM-3 (M) Duplicate detection: exact (student ID, email, phone) = block; fuzzy (name + mother's name + DOB) = warn and require override with reason (audited).
- FR-ADM-4 (M) Search by ID, name, faculty, department, program, academic year; filter, sort, server-side pagination.
- FR-ADM-5 (M) Edit student (field-level audit of before/after). Upload photo (JPG/PNG ≤ 2 MB) and certificates/documents (PDF/JPG/PNG ≤ 5 MB), verified by magic-bytes.
- FR-ADM-6 (M) Student profile with 9 sections: Personal, Contact, Admission, Academic, Financial, Examination, Attendance, Status History, Documents.
- FR-ADM-7 (M) Admission history; print profile; export PDF / Excel (permission-scoped).
- FR-ADM-8 (S) Bulk import from the legacy Excel layouts with dry-run validation report.
- FR-ADM-9 (M) Applicant → Admitted → Active progression (§Lifecycle).

### M3 Academic management
- FR-ACA-1 CRUD: university, faculties, departments, degrees, programs, courses (code, credit hours), academic years, semesters, class years.
- FR-ACA-2 Curriculum: program × class-year × semester course lists, core/elective, prerequisites (acyclic graph validated).
- FR-ACA-3 Student course registration with checks: student Active, financial hold policy (if configured), prerequisites met, credit limits, course offered that semester, program match.
- FR-ACA-4 Academic progression (promotion to next class year / semester) with audit and academic-standing evaluation.
- FR-ACA-5 Referential rules: cannot delete a faculty/department/program with dependents (deactivate instead); lecturer department ↔ course department compatibility.

### M4 Lecturer & staff
- FR-STF-1 Staff registration with unique employee ID, profile, contact, qualifications (list), employment, department, status.
- FR-STF-2 Lecturer course assignment per semester; workload (credit/contact hours) computed.
- FR-STF-3 Staff attendance; staff reports.
- FR-STF-4 A staff record may be linked to one user account; lecturers only see assigned courses/students (server-enforced).

### M5 Classes & timetable
- FR-TT-1 Classes (course offering sections) with students and a lecturer; classrooms with capacity.
- FR-TT-2 Timetable slots (day, start, end, room, lecturer, class, semester). **Conflict detection** for lecturer, room, and student-group overlaps, enforced server-side (and atomically via a unique "resource-slot" guard).
- FR-TT-3 Views by student / lecturer / room; print & export (PDF/Excel).

### M6 Attendance
- FR-ATT-1 Session-based attendance per class; statuses Present, Absent, Late, Excused; one record per student per session (unique).
- FR-ATT-2 Daily attendance mode (optional); percentage calculation (Late weight and Excused treatment configurable).
- FR-ATT-3 History, reports, filters (student, lecturer, course, class, date). Lecturer only for assigned classes; students only own; lock window (edit after N days needs permission).
- FR-ATT-4 Low-attendance flag feeds examination eligibility.

### M7 Examinations & results
- FR-EXM-1 Examination periods (Midterm, Final, Practical, custom types) per academic year/semester; course exams and schedules (with clash checks against rooms).
- FR-EXM-2 Assessment components per course (CA, practical, final) with weights; marks entry by assigned lecturer; validation 0..max.
- FR-EXM-3 Configurable grading scheme (bands, grade points, pass mark); GPA/CGPA calculation including retakes policy (configurable).
- FR-EXM-4 Result workflow: Draft → Submitted (lecturer) → Approved (HoD/Dean/Exam Officer by policy) → Published. Only Published visible to students.
- FR-EXM-5 Post-publication changes require "mark amendment" request with reason, approval, and immutable modification history.
- FR-EXM-6 Transcripts (PDF) with verification code; exam reports.
- FR-EXM-7 **Exam admission check API:** verifies registration + eligibility + valid clearance before a student is admitted/marked present at an exam.

### M8 Finance & clearance
- FR-FIN-1 Fee categories & **fee structures** per program/class-year/semester/academic year.
- FR-FIN-2 Invoice generation (single/bulk), invoice lines, due dates; invoice number unique & sequential.
- FR-FIN-3 Payment recording (cash, bank transfer, mobile money, other) with reference; **idempotency**: unique (method, external reference) and idempotency key; allocation to invoice(s) (auto oldest-first or manual) in one transaction.
- FR-FIN-4 Payment verification (two-step: record → verify by different user, configurable); receipts (PDF, unique number); reversal/refund with approval (never delete).
- FR-FIN-5 Scholarships, discounts, exemptions with approval, validity, applying to invoices/fees.
- FR-FIN-6 Balances computed from invoices − allocations − credits; student statement; financial reports.
- FR-FIN-7 **Clearance policy** per clearance type: required % (or amount), accepted credits (scholarship, exemption), special approval path.
- FR-FIN-8 Clearance run per examination period: identify registered students → evaluate → approve (Finance Officer) → generate cards. Individual & bulk. Status: Pending, Cleared, Cleared-by-Exception, Not Cleared, Revoked, Reissued.
- FR-FIN-9 Card: logo, photo, name, ID, faculty, dept, program, class year, academic year, semester, exam type, period, status, issue date, **unique verification number**, approver, **QR** (signed token → public verify page). PDF download/print.
- FR-FIN-10 Unique (student, examination period, clearance type) active clearance; revoke & reissue chain (new card supersedes old, old stays in history).
- FR-FIN-11 Public verification by reference or QR; reveals only minimal data (name, status, exam, validity), rate-limited.

### M9 Student affairs
- Cases (complaint, suggestion, feedback, welfare, counseling, disciplinary) with assignment, status workflow, attachments; conduct records; clubs & leadership; activities; ID card issue/reissue log; reports. **Counseling & welfare notes restricted to assigned officer/counselor** and encrypted fields; access logged.

### M10 Events
- Create/edit/cancel/publish; audience targeting (all, faculty, role); registration (capacity, deadline); attendance (check-in); notifications; reports.

### M11 Alumni
- Alumnus record created **only** by Graduation approval service; references the original student; unique per student; employment info (self-service update by alumnus optional later); membership status.

### M12 Transfers
- External: application → financial clearance → transcript issued → approval/rejection → status Transferred. Internal (faculty/department/program): application → approvals by both sides → effective date → academic placement history updated; **status unchanged**; credit mapping retained.

### M13 Dropouts
- Case (voluntary withdrawal / administrative dropout), reasons, last year/semester, discontinuation date, outstanding balance snapshot, documents, approval. Only approved ⇒ Dropped Out.

### M14 Suspension
- Application → approval (dates, expected return) → Suspended; overdue-return alerts; extension requests; resumption application → approval → Active; actual date recorded; enrollment access restored.

### M15 Graduation & certification
- Eligibility assessment (credits, CGPA, required courses, fees cleared, library/admin clearance checklist) → candidate list → approval → Graduated + alumni (single transaction) → degree/certificate/transcript PDFs with verification code; public verification; graduation reports.

### M16 Student Portal
- Separate React app/route tree with its own layout. Own-record-only endpoints under `/api/v1/portal/*` (no ID param – identity from token). Profile, limited contact updates (phone, email, address — change logged, some need approval), courses, timetable, attendance, exam schedule, **published** results, GPA/CGPA, invoices/payments/receipts, clearance cards, announcements, events, student-affairs requests, suspension and transfer applications, document upload.

### M17 Reports
- Student, academic, financial, institutional reports with filters (date range, year, semester, faculty, department, program, status); PDF + Excel; scope-aware; large reports streamed/queued.

### M18 Users & security
- Users linked to staff/student; 13 roles; configurable permission sets; login/logout/refresh/revoke; password policy & reset; account lockout; audit logs viewer; settings (grading, clearance, ID formats, lookups).

## 5. Non-functional requirements
| ID | Requirement |
|---|---|
| NFR-SEC-1 | bcrypt (cost ≥ 12); JWT access (15 min) + rotating refresh token (httpOnly secure cookie, hashed in DB, revocable) |
| NFR-SEC-2 | Backend RBAC + permission + data-scope on every route; deny by default |
| NFR-SEC-3 | Input validation (Joi/Zod) + NoSQL-injection sanitization, Helmet, CORS allow-list, rate limiting (stricter on auth & public verify) |
| NFR-SEC-4 | Uploads: type allow-list by magic bytes, size limits, random file names, stored outside web root, served via authorized endpoint |
| NFR-SEC-5 | Audit log immutable (append-only; no update/delete API) |
| NFR-DATA-1 | No hard deletion of student/finance/exam data; soft delete + archive |
| NFR-DATA-2 | Multi-document operations in transactions; money as integer cents |
| NFR-PERF-1 | List endpoints paginated (default 20, max 100); p95 < 500 ms for list/search at 20k students with indexes; dashboard < 2 s |
| NFR-UX-1 | Responsive 360 px–1920 px; WCAG 2.1 AA targets (labels, focus, contrast) |
| NFR-REL-1 | Daily backups, restore tested; idempotent seed scripts; migrations versioned |
| NFR-MNT-1 | Layered code; ≥ 80 % coverage on services; ESLint/Prettier; API in OpenAPI |
| NFR-OBS-1 | Structured logging (pino/winston), request IDs, no secrets/PII in logs |
| NFR-I18N-1 | UI text externalized for later Somali/Arabic translation |
| NFR-TIME-1 | Store UTC; display Africa/Mogadishu (confirm) |

## 6. Use-case catalogue (primary)
UC-01 Login/logout · UC-02 Register student (wizard) · UC-03 Search/view/edit student · UC-04 Upload documents · UC-05 Manage academic structure · UC-06 Register for courses · UC-07 Assign lecturer & build timetable · UC-08 Record attendance · UC-09 Create exam period & schedule · UC-10 Enter marks · UC-11 Approve/publish results · UC-12 Generate invoices · UC-13 Record & verify payment · UC-14 Configure clearance policy · UC-15 Run clearance & issue cards · UC-16 Verify card at exam hall · UC-17 Grant financial exception · UC-18 Revoke/reissue card · UC-19 Submit & process suspension / resumption · UC-20 Submit & process transfer (external/internal) · UC-21 Process dropout · UC-22 Graduation approval → alumni · UC-23 Issue certificate/transcript & verify · UC-24 Student affairs case handling · UC-25 Manage events & registration · UC-26 View reports/export · UC-27 Manage users, roles, permissions · UC-28 Review audit log · UC-29 Student portal self-service.

Example (UC-15 Run clearance & issue cards): *Actor:* Examination Officer (creates period), Finance Officer (approves). *Pre:* exam period exists; clearance policy configured. *Main flow:* 1 system lists registered students; 2 evaluates policy for each (paid %, credits, exemptions); 3 Finance Officer reviews list, applies exceptions with reason; 4 approves → transaction creates `Cleared` records + cards with unique numbers; 5 students see cards in portal. *Alt:* student fails policy → Not Cleared (visible reason); exception requires approver ≠ requester. *Post:* audit entries, notifications.

## 7. External interfaces
Browser UI; REST/JSON API; email (SMTP) and PDF/Excel generation; QR code (signed token); file storage.

## 8. Data requirements
See DATABASE_DESIGN.md. Seed data: roles, permissions, lookups, grading scheme (after Q3), clearance types, super-admin (credentials from env on first run only).

## 9. Assumptions, dependencies and risks
| Risk / assumption | Mitigation |
|---|---|
| Transactions need a replica set | Dev uses single-node replica set (docs in SYSTEM_ARCHITECTURE §6); CI uses `mongodb-memory-server` replSet |
| Policy gaps (grading, clearance %, ID format) | Everything configurable; blocking questions listed; no silent assumptions |
| Legacy data quality (dd/m/yyyy text, blank IDs, duplicates) | Import with dry-run, normalization, duplicate report |
| Report generation load | Pagination/streaming; background jobs later if needed |
| QR forgery | QR carries opaque verification number/signed token; verification is server lookup, not client trust |
| Scope creep (18 modules) | Phased roadmap with exit criteria; modules share services |
| Personal data protection | Role scoping, audit of reads of sensitive records, encryption of confidential notes, minimal public verify payload |
| Concurrency (double payment, double card, ID collision) | Unique indexes + idempotency keys + transactions + atomic counters |
| Time-zone/date bugs | UTC storage; date-only fields as `YYYY-MM-DD` strings or UTC midnight |
