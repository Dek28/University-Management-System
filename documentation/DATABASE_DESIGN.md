# Database Design (MongoDB + Mongoose)

Conventions: `_id` ObjectId; all docs have `createdAt, updatedAt, createdBy, updatedBy`, `isDeleted/deletedAt` where soft-deletable; `version` (Mongoose `__v` optimistic concurrency) on students, invoices, results. Money = integer cents. Dates = UTC `Date`; date-only fields stored at UTC midnight. `ref:` = reference; `emb:` = embedded.

## 1. Relationship diagram

```mermaid
erDiagram
  UNIVERSITY ||--o{ FACULTY : has
  FACULTY ||--o{ DEPARTMENT : has
  DEPARTMENT ||--o{ PROGRAM : offers
  DEGREE ||--o{ PROGRAM : awards
  PROGRAM ||--o{ CURRICULUM_ITEM : defines
  COURSE ||--o{ CURRICULUM_ITEM : in
  COURSE }o--o{ COURSE : prerequisite
  ACADEMIC_YEAR ||--o{ SEMESTER : has
  STUDENT }o--|| PROGRAM : "current placement"
  STUDENT ||--o{ STATUS_HISTORY : has
  STUDENT ||--o{ STUDENT_DOCUMENT : has
  STUDENT ||--o{ ENROLLMENT : registers
  COURSE_OFFERING ||--o{ ENROLLMENT : has
  COURSE ||--o{ COURSE_OFFERING : offered_as
  SEMESTER ||--o{ COURSE_OFFERING : in
  STAFF ||--o{ COURSE_OFFERING : teaches
  COURSE_OFFERING ||--o{ TIMETABLE_SLOT : scheduled
  CLASSROOM ||--o{ TIMETABLE_SLOT : hosts
  COURSE_OFFERING ||--o{ ATTENDANCE_SESSION : has
  ATTENDANCE_SESSION ||--o{ STUDENT_ATTENDANCE : records
  STUDENT ||--o{ STUDENT_ATTENDANCE : has
  EXAM_PERIOD ||--o{ EXAM_COURSE : contains
  EXAM_COURSE ||--o{ EXAM_SCHEDULE : scheduled
  ENROLLMENT ||--o{ STUDENT_MARK : assessed
  ENROLLMENT ||--|| RESULT : produces
  STUDENT ||--o{ INVOICE : billed
  INVOICE ||--o{ PAYMENT_ALLOCATION : paid_by
  PAYMENT ||--o{ PAYMENT_ALLOCATION : allocates
  STUDENT ||--o{ PAYMENT : makes
  STUDENT ||--o{ SCHOLARSHIP_AWARD : receives
  CLEARANCE_POLICY ||--o{ EXAM_CLEARANCE : governs
  EXAM_PERIOD ||--o{ EXAM_CLEARANCE : for
  STUDENT ||--o{ EXAM_CLEARANCE : has
  EXAM_CLEARANCE ||--o{ CLEARANCE_APPROVAL : approved_by
  STUDENT ||--o{ SUSPENSION : applies
  SUSPENSION ||--o| RESUMPTION : ends_with
  STUDENT ||--o{ TRANSFER : applies
  STUDENT ||--o{ DROPOUT : case
  STUDENT ||--o| GRADUATION_RECORD : completes
  GRADUATION_RECORD ||--|| ALUMNI : creates
  STUDENT ||--|| ALUMNI : "is (unique)"
  STUDENT ||--o{ AFFAIRS_CASE : involves
  EVENT ||--o{ EVENT_REGISTRATION : has
  USER }o--|| ROLE : has
  USER |o--o| STAFF : linked
  USER |o--o| STUDENT : linked
  USER ||--o{ AUDIT_LOG : performs
```

## 2. Refinements to your initial collection list

| Your suggestion | Decision | Reason |
|---|---|---|
| `permissions` | Seeded catalog collection (`permissions`), roles hold arrays of keys | Admin UI needs list; keys are the contract with code |
| `studentGuardians` | **Embedded** array `students.guardians[]` | Always read with student; ≤ 3 items |
| `studentAdmissions` | **Embedded** `students.admission{}` (+ `admissionEvents` via status history) | 1:1; the Excel "Admission Information" group |
| `studentAcademicRecords` | **Embedded** `students.placements[]` (program/faculty/dept/class-year timeline) + `enrollments`/`results` collections | Placement history is small; course data large |
| `studentDocuments` | Collection (`studentDocuments`) pointing to `files` | Unbounded, own lifecycle |
| `lecturers` | **Merged into `staff`** (`staff.lecturer{}` subdoc when staff type = lecturer) | One identity per employee |
| `lecturerCourses` | Replaced by `courseOfferings.lecturers[]` | Teaching is per offering (semester) |
| `classes` + `timetables` | `classes` (student groups), `courseOfferings`, `timetableSlots`, `timetableLocks` | Conflict detection needs slot-level docs |
| `examinationCourses/Schedules` | `exams` (period) → `examCourses` → embedded `schedule` | Schedule is 1:1 with exam course |
| `grades` | `gradingSchemes` (bands embedded) | Configurable |
| `transcripts` | Generated on demand; `transcriptIssues` records issued copies (verification no.) | Avoids stale data |
| `paymentAllocations` | Keep as collection | Auditable M:N between payments and invoices |
| `clearanceTypes` + policy | `clearanceTypes` with embedded `policy` versions → `clearancePolicies` split kept for per-program overrides | |
| `clearanceApprovals` | Keep (approval trail) | Audit |
| `studentAffairsCases` | Single collection with `type`; confidential notes in `counselingNotes` | Different access level |
| `studentClubs` | + `clubMemberships` | |
| `eventAttendance` | Embedded in `eventRegistrations.attended` | 1:1 |
| `studySuspensions/Resumptions` | Keep both; extension history embedded in suspension | |
| **New** | `counters`, `files`, `refreshTokens`, `lookups`, `markChanges`, `transcriptIssues`, `certificates`, `timetableLocks`, `admissionApplications` (optional), `studentCreditBalances` (derived on invoice/payment), `jobs` (scheduler log) | Needed for correctness |

Total ≈ 62 collections.

## 3. Collections

Format: **name** — purpose · key fields (type, R=required) · refs · indexes/uniques · embed/ref notes. Mongoose validation: types, `required`, `enum`, regex, min/max, custom validators in addition to API validation.

### 3.1 Identity & security
**users** — login accounts. `username` (String R, lowercase, unique), `email` (unique sparse), `passwordHash` (R, select:false), `role` (ref roles R), `extraPermissions[]`/`deniedPermissions[]` (String), `staffId`/`studentId` (ref, sparse unique; exactly one or none), `status` (active|locked|disabled), `mustChangePassword`, `failedLogins`, `lockUntil`, `lastLoginAt`, `scope{facultyIds[],departmentIds[]}` (for Dean/HoD). Indexes: unique username, email(sparse), studentId(sparse), staffId(sparse).
**roles** — `key` (unique; 13 system roles + custom), `name`, `permissions[]` (keys), `isSystem` (cannot delete), `scopeType` (global|faculty|department|assigned|self).
**permissions** — `key` (unique, `module.resource.action`), `module`, `description`.
**refreshTokens** — `userId`, `tokenHash` (unique), `family`, `expiresAt` (TTL index), `revokedAt`, `userAgent`, `ip`.
**auditLogs** — append-only. `ts`, `actor` (ref users), `actorRole`, `action` (e.g. `student.status.change`), `entityType`, `entityId`, `before`, `after` (Mixed, sensitive fields masked), `reason`, `ip`, `requestId`, `outcome`. Indexes: `{entityType, entityId, ts}`, `{actor, ts}`, `{action, ts}`. No update/delete routes; DB role without delete permission in prod.
**lookups** — configurable lists: `type` (district, sourceOfInfo, certificateType, relationship, nationality, modeOfStudy, language, classYear…), `code`, `label`, `active`, `order`. Unique `{type, code}`. (Seed from Excel dropdowns.)
**systemSettings** — `key` (unique), `value`, `group` (idFormat, grading, finance, clearance, attendance, branding). Versioned changes audited.
**counters** — `key` (unique e.g. `studentId:2026`, `invoice:2026`, `receipt:2026`, `clearance:2026`, `employee`), `seq`. Atomic `$inc`.
**files** — uploaded blobs metadata: `storageKey`, `originalName`, `mime`, `size`, `sha256`, `uploadedBy`, `ownerType/ownerId`, `category`, `confidential`.

### 3.2 Student management
**students** — the permanent identity (maps the 32 form fields).
- Identity: `studentId` (String R, unique, regex per Q1), `status` (enum 7, R, default `Applicant`), `statusSince`.
- Personal: `fullName` (R) + `nameParts{first,middle,last}` optional, `motherName` (R), `sex` (Male|Female, R), `dateOfBirth` (Date; required at activation), `photoFileId` (ref files), `nationality` (lookup, R), `address{district (lookup, R), street}`.
- Contact: `phone` (E.164-normalized, unique sparse), `email` (lowercase, unique sparse), `guardians[]` emb `{name, relationship (lookup), phones[], isPrimary}` (guardian phone + relationship from form), `emergencyContact{name, phone}`.
- Admission (emb `admission`): `sourceOfInformation` (lookup), `verifiedBy` (ref users), `enrollmentDate` (Date), `certificate{type (lookup), schoolRollNumber, fileId}`, `admissionNumber`, `registrationDate`, `previousInstitution`.
- Academic (current placement, denormalized for fast lists): `university` (ref), `faculty`, `department`, `program`, `degree` (refs), `academicYear` (ref), `classYear` (lookup), `semester` (ref), `modeOfStudy` (Full time|Part time|Evening…), `languageOfInstruction`.
- `placements[]` emb history `{faculty, department, program, classYear, academicYear, semester, from, to, reason, transferId}`.
- Derived: `cgpa`, `creditsEarned` (updated by Results service), `graduationDate`, `expectedReturnDate` (set by suspension).
- Normalized search: `searchKey` (lowercase name + mother name), `dobKey`.
- Indexes: unique `studentId`; unique sparse `email`, `phone`; `{status, faculty, department, program, academicYear}`; text/prefix on `searchKey`; `{admission.enrollmentDate}`; duplicate-check compound `{searchKey, dateOfBirth}` (non-unique). **Note:** `status` is not writable through general update (schema `immutable` guard + service-only).
**studentStatusHistory** — `student` (ref R), `studentId`, `from`, `to` (enums R), `reason` (R), `effectiveDate` (R), `initiatedBy` (R), `approvedBy`, `sourceType` (suspension|resumption|transfer|dropout|graduation|admission|manual), `sourceId`, `documents[]` (files), `at`. Index `{student, effectiveDate:-1}`. Immutable.
**studentDocuments** — `student`, `type` (certificate|id|transfer letter|medical|other), `file`, `description`, `verifiedBy/At`, `confidential`. Index `{student,type}`.
**admissionApplications** (optional) — pre-student leads from website/Excel import; on conversion links `student`.

### 3.3 Academic
**universities** — `code` (unique, e.g. U144), `name`, `logoFileId`, `address`, `motto`.
**faculties** — `university`, `code` (unique), `name`, `dean` (ref staff), `active`.
**departments** — `faculty`, `code` (unique), `name`, `head` (ref staff), `active`. Unique `{faculty,name}`.
**degrees** — `code`, `name` (Bachelor, Diploma, PGD, Master), `level`, `durationYears`.
**programs** — `department`, `degree`, `code` (unique), `name`, `durationYears`, `totalCredits`, `classYears[]`, `semestersPerYear`, `active`, `legacyAliases[]` (e.g. "Bachelor of Health Science").
**courses** — `code` (unique), `title`, `department`, `creditHours` (R, >0), `contactHours`, `type` (theory|practical|mixed), `prerequisites[]` (ref courses; validated acyclic, same or lower level), `active`.
**curriculumItems** — `program`, `course`, `classYear`, `semesterNo`, `category` (core|elective), unique `{program, course}`.
**academicYears** — `label` ("2026-2027", unique), `startDate`, `endDate`, `isCurrent` (single true enforced by service).
**semesters** — `academicYear`, `number`, `name`, `startDate`, `endDate`, `registrationOpen`, unique `{academicYear, number}`.
**enrollments** — `student`, `courseOffering`, `course`, `semester`, `status` (registered|dropped|completed|withdrawn), `registeredAt`, `registeredBy`. **Unique `{student, courseOffering}`**; index `{student, semester}`, `{courseOffering}`. Consistency: service verifies student program ∈ curriculum or approved override.
**courseOfferings** — `course`, `semester`, `section`, `lecturers[]` (ref staff), `classGroup` (ref classes), `capacity`, unique `{course, semester, section}`.
**classes** — student groups: `name`, `program`, `classYear`, `academicYear`, `studentIds[]` (≤ few hundred → referenced; or membership via `classMemberships` if larger), `advisor`.
**classrooms** — `code` (unique), `building`, `capacity`, `type`, `active`.
**timetableSlots** — `offering`, `semester`, `day`, `startMin`, `endMin`, `room`, `lecturer`, `classGroup`, `effectiveFrom/To`. Indexes by `{lecturer, day}`, `{room, day}`, `{classGroup, day}`.
**timetableLocks** — unique `{resourceType, resourceId, day, slotIndex(15-min units), semester}` created in same transaction as a slot → guarantees no double-booking under concurrency.

### 3.4 Staff
**staff** — `employeeId` (unique, counter-generated), `type` (lecturer|administrative|technical), `fullName`, `sex`, `dateOfBirth`, `contact{phone,email,address}`, `qualifications[]` emb `{degree, field, institution, year}`, `employment{hireDate, contractType, position, status(active|leave|terminated), department, faculty}`, `lecturer{rank, specialization, maxWeeklyHours}`, `photoFileId`. Indexes: unique employeeId, unique sparse email, `{department,status}`.
**staffAttendance** — `staff`, `date`, `status` (present|absent|late|leave), `checkIn/Out`; unique `{staff,date}`.

### 3.5 Attendance
**attendanceSessions** — `offering`, `date`, `slot`, `takenBy`, `status` (open|locked); unique `{offering, date, slot}`.
**studentAttendance** — `session`, `offering`, `student`, `date`, `status` (Present|Absent|Late|Excused), `note`, `recordedBy`. **Unique `{session, student}`**; indexes `{student, offering}`, `{offering, date}`. Percentage computed by aggregation (cached on `enrollments.attendancePct` by service).

### 3.6 Examinations & results
**exams** (examination periods) — `name`, `type` (midterm|final|practical|custom, ref `assessmentTypes`), `academicYear`, `semester`, `startDate`, `endDate`, `status` (draft|scheduled|ongoing|closed), `clearanceType` (ref). 
**examCourses** — `exam`, `course/offering`, `schedule{date,start,end,room,invigilators[]}`, unique `{exam, offering}`.
**assessmentTypes** — configurable (Midterm, Final, Practical, Quiz…), `code`, `name`, `clearanceRequired`.
**assessmentComponents** — per offering: `offering`, `type`, `maxMark`, `weight`; sum of weights = 100 (validated).
**studentMarks** — `enrollment`, `student`, `offering`, `component`, `mark`, `status` (draft|submitted|approved|published), `enteredBy`, `version`; unique `{enrollment, component}`. 
**markChanges** — immutable `{studentMark, old, new, reason, changedBy, approvedBy, at}`.
**gradingSchemes** — `name`, `scale` (4.0/5.0), `bands[]` emb `{min,max,letter,points,remark}`, `passMark`, `retakePolicy`, `isActive` (one active), `effectiveFrom`.
**results** — one per enrollment: `enrollment` (unique), `student`, `course`, `semester`, `total`, `letter`, `points`, `credits`, `status` (draft|submitted|approved|published), `approvedBy/At`, `publishedBy/At`, `version`. Index `{student, semester}`, `{course, status}`.
**semesterResults** (GPA snapshots) — `student`, `semester`, `gpa`, `cgpa`, `credits`; unique `{student, semester}`.
**transcriptIssues** — `student`, `issueNo` (unique), `purpose`, `snapshot`, `issuedBy`, `at`.

### 3.7 Finance
**feeCategories** — `code`, `name` (admission, tuition, semester, exam, other), `refundable`.
**feeStructures** — `program`, `academicYear`, `classYear`, `semester?`, `items[]` emb `{category, amount, dueRule}`; unique `{program, academicYear, classYear, semester}`.
**invoices** — `invoiceNo` (unique), `student`, `semester`, `academicYear`, `lines[]` emb `{category, description, amount}`, `credits[]` emb (scholarship/discount lines with `awardId`), `total`, `paidAmount`, `balance`, `status`, `dueDate`, `issuedBy`, `version`. Indexes `{student,status}`, `{status,dueDate}`, `{academicYear,semester}`. `paidAmount` is maintained only inside payment transactions and verified by reconciliation job.
**payments** — `receiptNo` (unique), `student`, `amount`, `method`, `externalReference`, `idempotencyKey`, `paidAt`, `status` (recorded|verified|reversed), `recordedBy`, `verifiedBy/At`, `reversal{by, reason, at}`, `allocatedAmount`, `creditRemaining`. **Unique** `idempotencyKey`; **partial unique** `{method, externalReference}`.
**paymentAllocations** — `payment`, `invoice`, `student`, `amount`, `reversedAt`; indexes `{invoice}`, `{payment}`.
**scholarships** — definitions: `name`, `type` (percent|fixed|full), `value`, `appliesTo[]`, `fundedBy`.
**scholarshipAwards** — `student`, `scholarship`, `from/to`, `status`, `approvedBy`.
**financialExemptions** — `student`, `scope` (fees|clearance), `reason`, `exam?`, `validFrom/To`, `approvedBy`, `status`.
**clearanceTypes** — `code` (midterm, final, practical…), `name`, `assessmentType`, `active`.
**clearancePolicies** — `clearanceType`, `program?`, `academicYear?`, `requiredPercent`, `requiredAmount?`, `countScholarshipAsPaid`, `countedCategories[]`, `requireVerifiedPayment`, `allowExemptions`, `specialApprovalRoles[]`, `effectiveFrom`, `version`. Resolution: most specific active policy wins.
**examinationClearances** — `student`, `exam` (period), `clearanceType`, `status` (Pending|Cleared|ClearedByException|NotCleared|Revoked), `evaluation{paidPercent, required, outstanding, reasons[]}`, `policy` (ref+version), `verificationNo` (unique), `qrToken`, `issueDate`, `issuedBy`, `supersedes`, `revokedBy/At/Reason`, `cardFileId?`. **Partial unique `{student, exam, clearanceType}` where status ∈ {Cleared, ClearedByException}** ⇒ no duplicate active cards; reissue = new doc after revocation.
**clearanceApprovals** — `clearance`, `action` (approve|exception|revoke|reissue), `by`, `reason`, `at`, `second approver`.

### 3.8 Student affairs
**affairsCases** — `caseNo` (unique), `type` (complaint|suggestion|feedback|welfare|counseling|disciplinary|conduct), `student?`, `submittedBy`, `subject`, `description`, `status`, `assignedTo`, `confidentiality`, `attachments[]`, `timeline[]` emb. Index `{type,status}`, `{student}`.
**counselingNotes** — `case`, `author`, `noteEncrypted` (field-level encryption), access limited to counselor/author; reads audited.
**disciplinaryRecords** — `student`, `case`, `offence`, `sanction`, `startDate/endDate`, `examBan` (bool), `decidedBy`.
**studentClubs** — `name`, `advisor`, `leaders[]` emb `{student, role, from, to}`, `active`; **clubMemberships**, **studentActivities**.
**studentIdCards** — `student`, `cardNo` (unique), `issuedAt`, `expiresAt`, `status`, `reissueReason`.

### 3.9 Events, notifications
**events** — `title`, `type`, `description`, `startAt`, `endAt`, `venue`, `capacity`, `audience{all,roles[],faculties[]}`, `status` (draft|published|cancelled|completed), `registrationDeadline`. **eventRegistrations** — `event`, `participantType/participantId` (student|staff), `status`, `attended`, `checkedInAt`; unique `{event, participantType, participantId}`.
**announcements** — `title`, `body`, `audience`, `publishAt`, `expiresAt`, `createdBy`.
**notifications** — `recipient` (user), `type`, `title`, `message`, `link`, `readAt`; index `{recipient, readAt, createdAt:-1}`; TTL for read items (e.g. 180 days).

### 3.10 Lifecycle workflows
**studySuspensions** — `student`, `reason`, `applicationDate`, `approvalDate`, `startDate`, `expectedReturnDate`, `extensions[]` emb, `documents[]`, `status` (draft|submitted|approved|rejected|active|completed|cancelled), `decidedBy`. Partial unique: one open (submitted/approved/active) per student.
**studyResumptions** — `suspension`, `student`, `applicationDate`, `actualResumptionDate`, `status`, `approvedBy`; unique per suspension.
**studentTransfers** — `student`, `type` (external|internal), `internalKind`, `from{}`, `to{}` / `destinationInstitution`, `reason`, `applicationDate`, `transferDate`, `financialClearanceOk`, `transcriptIssue`, `approvals[]` emb, `documents[]`, `status`. One open transfer per student (partial unique).
**studentDropouts** — `student`, `kind`, `reason` (enum + notes), `lastAcademicYear`, `lastSemester`, `discontinuationDate`, `outstandingBalanceSnapshot`, `documents[]`, `status`, `decidedBy`.
**graduationRecords** — `student` (unique per program completion), `program`, `degree`, `eligibility{credits, cgpa, financialOk, adminChecklist[]}`, `status` (candidate|submitted|approved|rejected), `approvals[]`, `graduationDate`, `certificateNo` (unique), `degreeNo`.
**alumni** — `student` (**unique**, ref), `studentId` (copy), snapshot (`fullName, contact, faculty, department, program, degree, graduationDate, graduationYear`), `employment{employer, title, since}`, `membershipStatus`, `graduationRecord` (unique). Unique indexes on `student` and `graduationRecord` ⇒ no duplicate alumni.
**certificates** — `type` (degree|certificate), `student`, `number` (unique), `verificationCode`, `issuedAt`, `revokedAt`.

## 4. Transactions (replica set)
| Operation | Documents touched in one transaction |
|---|---|
| Record payment | payments + paymentAllocations + invoices(paid, status) + student credit + receipt counter + audit |
| Reverse payment | payments + allocations + invoices + audit |
| Approve clearance | examinationClearances + clearanceApprovals + counters + audit (+ file) |
| Status change | students + studentStatusHistory + workflow doc + audit |
| Graduation approval | graduationRecords + students + studentStatusHistory + alumni + certificates + counters + audit |
| Approve internal transfer | studentTransfers + students.placements + status history/audit |
| Timetable slot | timetableSlots + timetableLocks |
| Student registration | students + counters + studentStatusHistory + (user) |
Pattern: `withTransaction()` helper with retry on `TransientTransactionError`; services accept an optional `session`.

## 5. Seeding, backup, schema evolution
- Seeds (idempotent, upsert by key): permissions, 13 roles, lookups (from Excel dropdowns), assessment & clearance types, counters, grading scheme (after Q3), super admin (from env). Separate **demo seed** with synthetic data only (never real student data).
- Backup: Atlas continuous backup or nightly `mongodump --oplog` + monthly restore drill; uploads backed up with DB.
- Migrations: `migrate-mongo`-style versioned scripts (`/backend/migrations`), `schemaVersion` in `systemSettings`; additive changes first; Mongoose `strict` mode; JSON-schema validators at collection level for critical collections (students, payments).
- Indexing: declared in schemas, `autoIndex` off in production; index build via migration; review with `explain()` on list endpoints in Phase 7.
