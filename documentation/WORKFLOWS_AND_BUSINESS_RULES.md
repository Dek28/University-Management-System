# Workflows & Business Rules

## 1. Student lifecycle state machine
Statuses: `Applicant`, `Admitted`, `Active`, `Suspended`, `Graduated`, `Transferred`, `DroppedOut`.

```mermaid
stateDiagram-v2
    [*] --> Applicant: application received
    Applicant --> Admitted: admission approved (Admissions Officer / Registrar)
    Applicant --> [*]: rejected / withdrawn (application closed, record kept)
    Admitted --> Active: registration completed (first enrollment + required admission fee policy)
    Active --> Suspended: approved suspension
    Suspended --> Active: approved resumption
    Active --> Graduated: approved graduation
    Active --> Transferred: approved EXTERNAL transfer
    Active --> DroppedOut: approved dropout
    Suspended --> DroppedOut: approved dropout (or administrative, after overdue policy)
    Suspended --> Transferred: approved external transfer
    Admitted --> DroppedOut: never registered – approved withdrawal
    Graduated --> [*]
    Transferred --> [*]
    DroppedOut --> Active: re-admission (approved readmission request – open question Q18)
```

**Transition table (only these are legal; everything else → `409 INVALID_STATUS_TRANSITION`):**

| From → To | Trigger (only source allowed) | Approver role | Extra guards |
|---|---|---|---|
| Applicant → Admitted | admission decision | Registrar / Admissions Officer | required fields complete, no duplicate |
| Admitted → Active | registration | Registrar | enrolled in ≥ 1 course or program placement, fee policy |
| Active → Suspended | `studySuspensions` approved | Dean / Registrar | no pending graduation; start ≤ expected return |
| Suspended → Active | `studyResumptions` approved | Registrar | resumption after start date; balance policy |
| Active → Graduated | `graduationRecords` approved | Registrar + Dean (configurable) | eligibility checks all passed |
| Active/Suspended → Transferred | external `studentTransfers` approved | Registrar | financial clearance + transcript issued |
| Active/Suspended/Admitted → DroppedOut | `studentDropouts` approved | Registrar | case documented |
| Internal transfer | `studentTransfers(type=internal)` | Both Deans/HoDs + Registrar | **status unchanged**; placement history appended |

**Rules**
- LC-1 Student ID permanent; exactly one `students` document per person.
- LC-2 Every change calls `StudentLifecycleService.changeStatus({studentId, to, reason, effectiveDate, initiatedBy, approvedBy, documentRefs, sourceRef})` inside a transaction that (a) re-reads the student with optimistic version check, (b) validates the transition, (c) updates `students.status`, (d) inserts `studentStatusHistory`, (e) writes audit log, (f) runs side effects (alumni creation, enrollment lock, notification).
- LC-3 No API updates `status` through the generic student PATCH (field is rejected).
- LC-4 `Suspended` students: cannot register for courses, be added to classes, receive new exam clearance, or record new marks; historical data stays readable. `Graduated/Transferred/DroppedOut`: read-only academically; finance can still collect outstanding balances.
- LC-5 Same-status or approver = initiator (when separation of duty configured) is rejected.
- LC-6 Backdated effective dates allowed only with `students.status.backdate` permission and reason.

## 2. Admission & registration
1. Admissions Officer opens wizard: Personal → Contact → Admission → Academic → Documents.
2. Server validates; runs duplicate check (hard: studentId/email/phone; soft: normalized name+mother+DOB).
3. Student ID issued from `counters` (atomic `findOneAndUpdate $inc`) — gaps possible but no duplicates; collision impossible due to unique index.
4. Status `Applicant` (if "save as application") or `Admitted` (after decision). Initial status history row created.
5. Registration (→ Active): course enrollment for the semester, admission fee invoice generated from fee structure.
6. Student user account created on request (username = studentId), forced password change.

Verified-by: stored as a reference to the verifying staff user (dropdown of staff); *Source of Information*, *District*, *Certificate Type*, *Relationship* are configurable lookups.

## 3. Finance & examination clearance

### 3.1 Money rules
- FM-1 Amounts are integers (cents). Currency fixed per system setting.
- FM-2 `invoice.total = Σ lines − Σ discounts/scholarship credits`; `invoice.paid = Σ allocations (not reversed)`; `balance = total − paid`. Status derived: Draft, Issued, PartiallyPaid, Paid, Overdue (computed on read/by job), Cancelled.
- FM-3 A payment is `Recorded → Verified → (Reversed)`. Only `Verified` payments count towards clearance (policy switch: allow Recorded).
- FM-4 **Duplicate prevention:** unique `(method, externalReference)` (partial index, where reference exists) + client `idempotencyKey` unique; same request twice returns the original payment.
- FM-5 Allocation & invoice update & receipt in **one transaction**; sum of allocations ≤ payment amount; allocation ≤ invoice balance. Overpayment → student credit balance (explicit), never silently lost.
- FM-6 Reversal/refund creates a reversing record (negative allocations), requires approval; originals untouched.
- FM-7 Scholarships/exemptions: type (percentage / fixed / full waiver / clearance-only exemption), scope (fees, semester), valid period, approver. Percentage/fixed generate credit lines on invoices (auditable). Clearance-only exemptions waive the *clearance requirement* without changing the debt.

### 3.2 Clearance policy (configurable — no 100 % assumption)
`clearancePolicies` per clearance type (midterm, final, practical, custom) and optionally per program/academic year:
- `requiredPercent` (0–100) of **invoiced amount due up to the exam period**, or `requiredAmount`
- `countScholarshipAsPaid` (bool), `countedFeeCategories` (e.g. tuition only)
- `allowExemptions`, `allowSpecialApproval` and `specialApprovalRoles`
- `requirePaymentVerified`

**Evaluation** (`ClearanceService.evaluate(student, examPeriod)`) returns `{status: eligible|not_eligible, paidPercent, requiredPercent, amountOutstanding, appliedCredits[], exemptionsApplied[], reasons[]}`.

### 3.3 Clearance is NOT academic eligibility
`EligibilityService.evaluate()` is separate: student `Active`, registered for the course/exam, attendance ≥ configured minimum (Q16), not under disciplinary exam ban. `ExamAdmissionService.check(studentId, examCourseId)` requires **both** a valid clearance **and** eligibility; returns the reasons. The UI "Verify card" button calls this server endpoint; frontend is never the authority.

### 3.4 Clearance workflow
```mermaid
sequenceDiagram
    participant EO as Examination Officer
    participant SYS as System
    participant FO as Finance Officer
    participant ST as Student (Portal)
    EO->>SYS: Create examination period (type, dates, course exams)
    SYS->>SYS: Identify registered students (enrollments ∩ exam courses)
    FO->>SYS: Open clearance run (list + evaluation per student)
    FO->>SYS: Apply special approvals (reason, approver ≠ requester)
    FO->>SYS: Approve eligible students (individual / bulk)
    SYS->>SYS: TRANSACTION: create clearance + approval + card number + QR token + audit
    ST->>SYS: View / download card (PDF)
    EO->>SYS: Scan QR / enter reference → ExamAdmissionService.check
    FO->>SYS: Revoke (reason) → reissue (new card supersedes)
```
Rules: CL-1 one *active* clearance per (student, examPeriod, clearanceType) — unique partial index on `status ∈ {Cleared, ClearedByException}`; CL-2 card issued only for cleared; CL-3 revoke sets `Revoked` (old verification now shows "Revoked"); reissue creates a new document with `supersedes`; CL-4 re-evaluation on payment reversal can flag affected cards (job + notification, not automatic revoke unless policy says so); CL-5 verification number: `EXC-<year>-<6-digit sequential>` + random check suffix; QR = URL `…/verify/<verificationNo>?s=<HMAC>`.

## 4. Suspension & resumption
1. Student (portal) or staff submits suspension application (reason, requested start, expected return, documents).
2. Student Affairs/Registrar review → Dean approval. Approve sets approved dates → `changeStatus(Suspended, effective=start)`. If start is in the future the status changes when the date arrives (scheduled job, idempotent) — recommended.
3. Overdue alert when `now > expectedReturn` and not resumed (daily job → notification to Registrar; flagged in list). Extension request → approval updates expected return (history kept).
4. Resumption application (student/staff) → Registrar approval → `changeStatus(Active)`, records `actualResumptionDate`, re-opens enrollment, optionally re-enrollment for the semester.
5. Never converted to DroppedOut automatically; only via the dropout workflow (optionally suggested after N overdue days).

## 5. Dropout
Case types: `voluntary_withdrawal`, `administrative`. Fields: reason (financial / personal / academic / employment / relocation / other + notes), last academic year, last semester, discontinuation date, outstanding balance snapshot (read from finance), documents. Flow: Draft → Submitted → Under review → Approved/Rejected. Approved ⇒ `changeStatus(DroppedOut)`. Records preserved; outstanding balance remains collectible.

## 6. Transfers
**External:** application → finance clearance (balance = 0 or policy exception) → transcript generated and attached → Registrar approval → status `Transferred`; destination institution stored. **Internal:** type `faculty|department|program` → source and destination head approvals → Registrar finalize → append `placements[]` entry on the student (effective date, from/to), update program-linked invoices going forward, map completed credits (equivalence list), **status remains Active**.

## 7. Graduation → alumni
```mermaid
flowchart TD
  A[Graduation candidate] --> B{Academic completion?<br/>credits, required courses, min CGPA}
  B -- no --> X[Not eligible - reasons]
  B -- yes --> C{Financial clearance?}
  C -- no --> X
  C -- yes --> D{Administrative clearance?<br/>checklist items}
  D -- no --> X
  D -- yes --> E[Submit for approval]
  E --> F{Official approval<br/>Dean + Registrar / Senate per policy}
  F -- rejected --> X
  F -- approved --> G[TRANSACTION]
  G --> G1[graduationRecords approved + graduationDate]
  G --> G2[changeStatus Graduated + history]
  G --> G3[Create alumni record referencing student - unique]
  G --> G4[Generate certificate/degree numbers]
  G --> G5[Audit + notifications]
```
Rules: GR-1 marks alone never graduate a student; GR-2 alumni unique on `studentId` (unique index) so retries are idempotent; GR-3 alumni copies a *snapshot* (name, program, degree, grad year) for fast reads but stays linked; GR-4 certificates have a public verification number.

## 8. Examination results workflow
Draft (lecturer) → Submitted → Approved (HoD, then Dean/Exam Officer per setting) → Published (Exam Officer/Registrar). Amendments after approval: request → approval → new version; `studentMarks` rows are versioned and `markChanges` history is immutable. GPA/CGPA = Σ(gradePoint × credits)/Σ credits on final published course results; retake policy configurable (latest / best / average).

## 9. Timetable conflict rules
No overlapping slots for same lecturer, same room, same class-group/student in the same semester & day; checked on create/update inside a transaction and backed by a "resource lock" collection (`timetableLocks` unique `(resourceType, resourceId, day, slotKey)`) to resist races.

## 10. Audit
Actions audited (who, when, IP, entity, before/after diff, reason, request ID): student create/edit, status change, transfer/suspension/dropout/graduation decisions, payments/refunds/adjustments, clearance approve/revoke/exception, marks entry/change, result publish, alumni creation, role/permission/user changes, login failures, reads of confidential records.
