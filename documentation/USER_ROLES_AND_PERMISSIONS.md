# User Roles & Permissions

Permission key format: `module.resource.action` (e.g. `finance.payment.record`). Actions: `view`, `create`, `update`, `delete`(soft), `approve`, `export`, `manage`. Roles hold permission arrays; users may have per-user additions/denials; Super Admin edits roles in the UI. Matrix below = **default seed** (editable).

Legend: **F** full (view/create/update/export) · **V** view · **C** create/submit · **A** approve · **S** scoped (see §2) · **—** none.

| Module \ Role | Super Admin | Univ. Mgmt | Registrar | Admissions | Academic Affairs | Dean | HoD | Exam Officer | Finance | Student Affairs | Event Mgr | Lecturer | Student |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Dashboard | F | V (all) | V | V (adm) | V | V S | V S | V (exam) | V (fin) | V (aff) | V (events) | V S | portal |
| Student records | F | V | F | C/F (create, edit pre-registration) | V | V S | V S | V | V (fin fields) | V (limited) | — | V S (assigned) | own |
| Student status change | F | — | A | C (Applicant→Admitted) | — | A (suspension) | — | — | — | — | — | — | — |
| Academic structure | F | V | V | V | F | V S | V S | V | — | — | — | V | — |
| Course registration | F | V | F | — | F | A S | A S | V | V | — | — | V S | C own |
| Staff management | F | V | V | — | V | V S | V S | — | — | — | — | own | — |
| Timetable | F | V | V | — | F | V S | F S | V | — | — | — | V own | V own |
| Attendance | F | V | V | — | V | V S | V S | V | — | — | — | C S | V own |
| Marks entry | F | — | — | — | — | — | V S | V | — | — | — | C S | — |
| Result approve | F | — | A (publish) | — | — | A | A S | A (publish) | — | — | — | — | — |
| Results view | F | V | V | — | V | V S | V S | V | — | — | — | V S | own (published) |
| Grading config | F | — | — | — | A | — | — | A | — | — | — | — | — |
| Fee structures/invoices | F | V | V | — | — | — | — | V | F | — | — | — | own |
| Payments record/verify | F | V | — | — | — | — | — | — | F (verify ≠ record user) | — | — | — | own |
| Refund/adjust | F | — | — | — | — | — | — | — | A (needs 2nd approver) | — | — | — | — |
| Scholarships/exemptions | F | A | — | — | — | — | — | — | C/A per limit | C (recommend) | — | — | own |
| Clearance policy | F | A | — | — | — | — | — | — | F | — | — | — | — |
| Clearance run/approve | F | V | — | — | — | — | — | C (create period, verify) | A | — | — | — | own card |
| Clearance exception | F | A | — | — | — | A S | — | — | C/A | — | — | — | — |
| Exam admission check | F | — | — | — | — | — | — | F | V | — | — | V (own exams) | — |
| Student Affairs | F | V stats | V | — | — | V S | — | — | — | F | — | C (refer) | C own |
| Confidential counseling | — (no default; grant explicit) | — | — | — | — | — | — | — | — | counselor only | — | — | own case view |
| Events | F | V | V | — | V | V | V | V | — | V | F | V/register | V/register |
| Alumni | F | V | F | — | — | V S | — | — | V | V | V | — | — |
| Transfers | F | V | A | C | A (internal) | A S | A S | V | V (clearance) | V | — | — | C own |
| Dropouts | F | V | A | — | V | V S | V S | — | V (balance) | C | — | C (refer) | C own (withdrawal) |
| Suspensions/resumptions | F | V | A | — | V | A | V S | — | V | C | — | — | C own |
| Graduation | F | V | A | — | C (candidate list) | A | V S | V | V (clearance) | V | V (ceremony) | — | own status |
| Reports | F | F | F (students) | V (adm) | F (acad) | F S | F S | F (exam) | F (fin) | F (aff) | F (events) | own courses | — |
| Users & roles | F | — | — | — | — | — | — | — | — | — | — | — | — |
| Settings | F | V | V (lookups) | — | V | — | — | V | V | — | — | — | — |
| Audit logs | F | V | — | — | — | — | — | — | — | — | — | — | — |

Notes: (1) Super Admin has all permissions but **no implicit access to counseling notes** (must be explicitly granted and is logged). (2) The Super Admin can't delete the last Super Admin. (3) University Management is oversight/approval mostly read-only. (4) Separation of duties: a payment's recorder cannot verify it; a requester cannot approve their own exception/transfer/suspension; grading changes need two roles.

## 2. Data scope rules (enforced in services)
- **Student:** only documents where `student = user.studentId` (portal routes derive the ID from the token; ID params are ignored). Published results only; own invoices, cards, attendance.
- **Lecturer:** offerings where `user.staffId ∈ offering.lecturers`; students enrolled in those; marks only for those offerings while the exam window is open.
- **Dean:** `faculty ∈ user.scope.facultyIds`; **HoD:** `department ∈ scope.departmentIds`.
- **Student Affairs:** cases by assignment; confidential notes only by counselor assigned.
- **Finance:** financial collections + minimal student identity (name, ID, program); no marks, no counseling.
- **Exam Officer:** marks/results, clearance status only (not payment details beyond status).

## 3. Permission catalogue (excerpt; full list seeded in Phase 2)
`auth.user.manage`, `auth.role.manage`, `audit.log.view`, `student.record.view|create|update|export`, `student.status.change`, `student.document.view`, `academic.structure.manage`, `academic.course.manage`, `enrollment.register`, `staff.record.manage`, `timetable.manage`, `attendance.record|view|export`, `exam.period.manage`, `exam.marks.enter`, `exam.result.approve|publish`, `exam.grading.configure`, `exam.admission.check`, `finance.fee.manage`, `finance.invoice.create`, `finance.payment.record|verify|reverse`, `finance.scholarship.manage`, `finance.exemption.approve`, `clearance.policy.manage`, `clearance.run`, `clearance.approve|exception|revoke`, `affairs.case.manage`, `affairs.counseling.view`, `event.manage`, `alumni.view|manage`, `transfer.apply|approve`, `dropout.manage|approve`, `suspension.manage|approve`, `graduation.assess|approve`, `report.<area>.view|export`, `settings.manage`.
