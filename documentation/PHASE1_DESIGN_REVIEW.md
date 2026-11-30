# SOS UMS — Phase 1 Design Review (START HERE)

**Status:** Phase 1 complete — awaiting your review. **No application code has been written.**
**Date:** 2026-11-02  **Stack:** MERN (React · Express · Mongoose · MongoDB)

This is the cover document. Detailed designs are in the other files of this folder:

| File | Contents |
|---|---|
| [SRS.md](SRS.md) | Requirements (functional / non-functional), actors, use cases, risks |
| [WORKFLOWS_AND_BUSINESS_RULES.md](WORKFLOWS_AND_BUSINESS_RULES.md) | Student lifecycle state machine, finance & clearance, graduation→alumni, transfer/dropout/suspension |
| [DATABASE_DESIGN.md](DATABASE_DESIGN.md) | Refined collection design, relationship diagram, indexes, transactions |
| [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md) | Layers, folder structure, security, MongoDB setup, testing |
| [USER_ROLES_AND_PERMISSIONS.md](USER_ROLES_AND_PERMISSIONS.md) | 13 roles × permission matrix, data-scope rules |
| [API_DOCUMENTATION.md](API_DOCUMENTATION.md) | REST conventions + full endpoint plan |
| [UI_DESIGN.md](UI_DESIGN.md) | Navigation, design tokens, 25 screens / wireframes |
| [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md) | Phases 2–7, deliverables, exit criteria |

---

## 1. What I inspected (reference materials)

I found both references in `C:\Users\HP\Downloads` and actually opened them.

### 1.1 Admissions Excel — `SOS University Admissions Form.xlsx`
(Also present: `... (1).xlsx` — identical file size, a duplicate; and `SOS_University_Admissions.xlsx` — same 5 sheets, re-saved, plus one cell comment. I treated the first as authoritative.)

**Five worksheets:**

| Sheet | Rows | Layout | Meaning for the system |
|---|---|---|---|
| `2024 Class` | ~315 | 9 legacy columns | Old admission list |
| `Original Excel File` | ~315 | same, mostly empty | Template/backup |
| `CLASS 2025` | ~215 | same 9 legacy columns | Old admission list |
| **`Class 2026`** | ~100 | **32 columns (A–AF)** | **The current admissions form** |
| **`PGD 2026`** | ~170 | **32 columns (A–AF)** | Same form (header says "Undergraduate"; sheet name says PGD) |

The legacy sheets only have: No., Candidate Name, Mother's Name, Address, Tell #1-Candidate, Tell #2-Guardian, Document, Program Applied, Source of Information.

**Verification of the 32 fields — your list matches the current form exactly (all 32 present, none missing, none extra).** Two differences to note:

1. **Column order differs from your list.** In the Excel, *Source of Information* and *Verified By* are columns A and B (first), then Student ID (C)… The admission screen will follow your grouped order (Personal → Contact → Admission → Academic) — that is a presentation choice only; the data is identical.
2. Header spelling in the Excel: "Guardian **1** Phone#", "Emergence Contact…", "Certifcate attachment", "District Adress". I will use correct spelling in the UI/database. "Guardian 1" suggests the form anticipates more than one guardian; see Question Q4.

**Real-world data observations that affect design** (no personal data is reproduced here):

| Observation | Design consequence |
|---|---|
| Dropdowns exist for **Source of Information** (Students, Facebook, TikTok, Instagram, Friends, SOS Staff, SOSCHU Alumni, Others), **District** (18 Mogadishu districts: Darusalam, Abdiaziz, Bondhere, Daynile, Dharkenley, Hamar Jajab, Hamar Weyne, Hodan, Howl Wadag, Huriwa, Kaxda, Karan, Shangani, Shibis, Waberi, Wadajir, Warta Nabada, Yaqshid), **Sex** (Male/Female), **Verified By** (a short list of staff first names), **Department** (Nursing, Midwifery, Nutrition) | These become configurable lookup lists (not hard-coded enums). "Verified By" will be a link to a staff user, not free text. |
| Student ID column is **blank** for all rows; IDs are issued later | System auto-generates IDs; format needs your decision (Q1). |
| Birth dates are typed text like `21/2/2007` (dd/m/yyyy), often empty | Stored as real dates; import must parse d/m/y. DOB optional at *applicant* stage, required before activation. |
| Student Photo / Certificate columns contain the word "attached" | Real file upload replaces this; **Documents** become real files. |
| Guardian phone sometimes holds two numbers (`a/b`) | Guardians get a *list* of phone numbers. |
| Fixed values on every row: University `U144`, Faculty "Faculty of Health Science", Program "Bachelor of Health Science", Degree "Bachelor", Year "2026-2027", Class Year "Foundation Year" (a test row uses "Year One"), Semester "Semester One", Mode "Full time", Language "English", Nationality "Somali" | University is a *code* (U144); Program is currently one program for all students and **Department (Nursing/Midwifery/Nutrition) carries the specialty**. A cell comment in the second file says Program "should be like **BSc in Nursing**" — i.e. the program naming is undecided (Q5). |
| **Student Status = "Learning"** | Not one of your 7 lifecycle statuses. Proposed mapping "Learning" → **Active** (Q2). |
| Header says "SOS **College of Health Science** University" (SOSCHU) while your brief says "SOS University" | University name/branding must be confirmed (Q6). |
| Real student records (names, phones, emails) are in the file | Treated as personal data; production data privacy rules apply; I will not copy it into docs or tests (seed data will be synthetic). |

### 1.2 UI mockup — `SOS University Dashboard Showcase.png`
Studied: sidebar (dark navy, 21 items — matches your §7.3 list), dashboard (4 KPI cards, Student Statistics bar chart by year/sex, Student Status donut, Recent Activities, Upcoming Events), Student Profile (photo, status badge, QR, tabs, Personal/Address/Program panels, Status History table, Print/Export/Edit buttons), Admission wizard (4 steps: Personal, Contact, Academic, Documents), Finance (Total Paid / Outstanding / Invoices / Payment Rate, Fee Payments Trend, Recent Payments, "Generate Clearance Card"), Final Exam Clearance Card (logo, photo, details, Cleared badge, QR, Ref `EXC-2025-0001`, signature of Examination Officer), Student Portal (welcome banner, shortcut tiles, upcoming events).

Observations / improvements I plan (all within the mockup's direction):
- Mockup admission wizard has **no "Admission Info" step** (Source, Verified By, Enrollment date, Certificate) → I will add it (5 steps) so all 32 fields are covered.
- Mockup shows currency in **USD** ($) → confirm (Q7).
- Sidebar needs scrolling/collapsing on small screens; the mockup is desktop-only → add drawer on mobile.
- Mockup IDs: `STU2024001`, `INV-2024-1234`, `EXC-2025-0001` → used as the *starting proposal* for ID formats.

---

## 2. Key design decisions (summary)

1. **One permanent student identity** (`students._id` + unique human-readable `studentId`). Everything (enrollments, invoices, marks, alumni…) references it. Graduation/transfer/etc. never create a new student.
2. **One status owner:** only `StudentLifecycleService` may change `students.status`; every change writes `studentStatusHistory` in the same transaction. Approved workflow documents (transfer, dropout, suspension, graduation) are the *only* triggers.
3. **Clearance ≠ eligibility ≠ payment.** Three separate evaluations; configurable policy per exam type (required %, scholarships, exemptions, special approval). No assumed 100%.
4. **Backend is the authority.** Permission checks + data-scope checks (student sees self, lecturer sees assigned courses, dean sees faculty) on every route.
5. **Transactions** (replica set required) for: payments + allocations, clearance approval, graduation→alumni, all status changes.
6. **Refined schema:** I merge some of your 70 suggested collections into embedded documents (e.g. guardians inside `students`, lecturers inside `staff`) and add a few needed ones (`counters`, `refreshTokens`, `files`, `gradingSchemes`, `clearancePolicies`, `registrations`…). See DATABASE_DESIGN.md §2 for the reasoning.
7. **Lookup lists are data**, not code (districts, sources, certificate types, relationships…), editable in Settings.

---

## 3. Decisions I need from you (Questions)

Please answer (or say "use your recommendation"). Items marked ★ block Phase 2/4 design.

| # | Question | My recommendation |
|---|---|---|
| ★Q1 | **Student ID format.** Mockup shows `STU2024001`. | `STU` + 4-digit **admission year** + 3–4-digit sequence per year (e.g. `STU20260001`), generated atomically; never reused. Alternative: use university code `U144` prefix. |
| ★Q2 | Excel status "Learning" vs your 7 statuses. | Map **Learning → Active**. New admissions start **Admitted**, become **Active** on registration/first enrollment. Applicants start as **Applicant**. |
| ★Q3 | Grading scale, pass mark, GPA scale (4.0? 5.0?), CA/final weighting. | Configurable; I need your starting scale to seed it. |
| ★Q4 | Guardians: one or several? Guardian name is not in the form (only phone + relationship). | Embedded list of guardians (name optional), keep one primary phone as in the form. |
| ★Q5 | Program naming: "Bachelor of Health Science" + Department vs "BSc in Nursing" per department. | Make **Program** = "BSc in Nursing / BSc in Midwifery / BSc in Nutrition" under each Department; keep the legacy label as an alias for import. |
| ★Q6 | Official name: "SOS University" or "SOS College of Health Science University (SOSCHU)"? Single-institution or multi-university? Logo: `University Logo.jpeg` in Downloads — use it? | Single institution, `universities` collection kept (code `U144`) for future growth. Need the official name and confirmation of logo. |
| Q7 | Currency (USD in mockup)? Multiple currencies? | USD only, stored as integer minor units (cents). |
| Q8 | **Clearance policy** per exam type: required % paid (midterm / final / practical)? Does a scholarship reduce the amount due or count as paid? Who can grant exceptions (Finance Officer + Dean?). | Policy table per exam type; start with Midterm 50%, Final 100%, Practical 50% as *editable seeds* **only if you confirm**; otherwise leave empty and require configuration before first use. |
| Q9 | Academic structure: semesters per year, years per program ("Foundation Year" exists), credit-hour rules, prerequisite enforcement strictness? | Configurable; need program lengths. |
| Q10 | Legacy Excel data: import 2024/2025/2026 rows into the system? | Provide a validated **import tool** in Phase 4 (dry-run, error report); synthetic data for dev. Confirm you want it. |
| Q11 | Languages of the UI: English only, or Somali/Arabic too? | English first; i18n-ready keys. |
| Q12 | Notifications channels: in-app only, or email/SMS (provider?) | In-app + email (SMTP) in Phase 7; SMS later. |
| Q13 | Hosting & MongoDB: Atlas vs local replica set; file storage (local disk vs cloud). | **Development: local single-node replica set (Docker or `mongod --replSet`)**; production: Atlas. Local disk uploads for dev, S3-compatible later. |
| Q14 | Expected volume & concurrency (students/year, staff count) for index/performance planning. | Assume ≤ 20k students, ≤ 300 staff, ≤ 300 concurrent users. |
| Q15 | Data retention/privacy policy for student records, counseling notes. | Never hard-delete; soft-delete + archive; counseling notes encrypted-at-rest field and counselor-only. |
| Q16 | Examination eligibility (attendance minimum % e.g. 75%) — is it required in addition to financial clearance? | Yes as a *separate*, configurable academic eligibility rule (§WORKFLOWS 3.3). Need your % threshold. |
| Q17 | Student Portal login: Student ID + password? Initial password delivery? | Student ID as username; forced password change at first login. |

---

## 4. How I will proceed once approved
Phase 2 (Backend foundation) starts only after you reply "Approved" (with Q1–Q9 answered or "use recommendations"). I will update `PROJECT_PROGRESS.md` at the end of every phase.
