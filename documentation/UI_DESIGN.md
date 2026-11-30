# UI Navigation & Screen Design

Reference: `SOS University Dashboard Showcase.png` (mockup). Improvements over the mockup are marked **+**.

## 1. Design tokens
| Token | Value (proposal; sampled from mockup) |
|---|---|
| Primary blue | `#1D5FD1` (buttons, links, active nav) |
| Navy | `#0B1F4B` (sidebar, headers, card banner) |
| Background | `#FFFFFF` / `#F4F6FA` |
| Success | `#16A34A` · Warning `#F59E0B` · Danger `#DC2626` |
| Text | `#0F1B3D` primary, `#5B6785` secondary · Border `#E3E8F0` |
| Font | Inter (system fallback); 14 px body, 12 px table meta |
| Radius/shadow | 8 px cards, subtle 1-level shadow; no gradients except the printed card banner |
Status badge colors: Applicant grey · Admitted blue · Active green · Suspended amber · Graduated purple · Transferred orange · Dropped Out red.

## 2. Layout
Desktop: fixed navy sidebar (collapsible) + top bar (global search, notifications bell w/ count, profile menu: profile, change password, logout) + content. **+** Tablet: collapsed icon sidebar. **+** Mobile: hamburger drawer, tables → card lists, sticky action bar. Student Portal: lighter layout (mockup bottom-right): top bar, left menu (My Dashboard, Profile, Courses, Timetable, Results, Payments, Clearance Cards, Events, Support), welcome banner, tile shortcuts; bottom tab bar on mobile.

## 3. Sidebar (permission-filtered)
Dashboard · Student Management · Admissions & Registration · Faculties & Departments · Academic Management · Lecturer & Staff Management · Classes & Timetables · Attendance · Examinations & Results · Finance & Clearance Cards · Student Affairs · Events · Alumni · Student Transfers · Dropped-Out Students · Suspended Students · Graduation & Certification · Reports & Analytics · Notifications · User & Role Management · Settings.
(Student Management = list/profiles of all students; Admissions & Registration = wizard + applicants + import.)

## 4. Screens (25 required) — key content & wireframe notes
Wireframes are structural (ASCII); high-fidelity follows the mockup.

1. **Login** — centered card on navy panel with logo, username/Student ID, password (show/hide), error text, "Forgot password"; lockout message; no self-registration.
2. **Admin dashboard** — row of 4–8 KPI cards (students, active, new, graduated, transferred, dropped-out, suspended, staff, collections, outstanding…), Student Statistics bar chart (by class year × sex), Student Status donut, Finance trend line, Recent Activities (audit), Recent Payments, Upcoming Events, Notifications, Quick Actions (New student, Record payment, Run clearance…). Academic-year selector. Role variants.
```
[KPI][KPI][KPI][KPI]
[Bar chart by year/sex      ][Status donut     ]
[Recent activities          ][Upcoming events  ]
```
3. **Student admission form** — 5-step wizard **+**: Personal (ID auto/manual, name, mother's name, sex, DOB, photo upload with crop, nationality, district, street) → Contact (student phone/email, guardian(s) phone + relationship, emergency contact) → Admission (source, verified by, enrollment date, certificate type, school roll number, certificate upload) → Academic (university, faculty, department, program, degree, academic year, class year, semester, mode, language, status) → Documents/Review. Inline validation, duplicate warning panel, save draft, Cancel/Next as in mockup.
4. **Student list** — search bar, filters (faculty, department, program, year, status, sex), sortable server-paginated table with photo thumb, ID, name, program, year, status badge, actions (view, edit, print, status history); export PDF/Excel buttons; empty/error/loading states.
5. **Student profile (tabs)** — header with photo, status badge, ID, QR, "View ID Card", buttons Print Profile / Export PDF / Edit Profile; tabs: Personal, Contact, Admission, Academic, Financial, Examination, Attendance, Status History, Documents (mockup shows first 5 + "More" menu; **+** scrollable tabs on mobile). Status History table: previous, new, reason, date, changed by.
6. **Academic structure** — tree/accordion University → Faculty → Department → Program with counts; side drawer forms; Courses table with prerequisites chips; Academic years/semesters; curriculum grid per program.
7. **Lecturer & staff profiles** — list + profile (personal, qualifications, employment, assignments, workload chart, attendance).
8. **Class & timetable** — weekly grid (day × time), filter by student/lecturer/room/class, conflict banner, slot modal, print/export.
9. **Attendance** — pick class/session → roster with segmented controls (P/A/L/E), "mark all present", save; history & report tabs with % bars.
10. **Examination management** — exam periods list, create modal (type, dates), course exam schedule table, student exam lists.
11. **Marks entry & results** — spreadsheet-like grid per offering with validation, submit; approval queue (approve/reject/publish with confirm); amendment history; grading config page.
12. **Finance dashboard** — Total Paid, Outstanding, Invoices, Payment Rate; Fee Payments Trend; Recent Payments; "Generate Clearance Card" menu (as mockup).
13. **Invoices & payments** — invoice list/filter by status; invoice detail with lines/credits/allocations; "Record payment" modal (student lookup, amount, method, reference, allocation preview), verify queue, receipt PDF; student statement.
14. **Clearance card management** — policy summary banner, exam period selector, evaluation table (paid %, required %, outstanding, status, reason), actions: approve selected / bulk approve eligible, grant exception (modal with reason), revoke, reissue, search by ID/name/reference, history drawer.
15. **Printable clearance card** — A5/CR80-like landscape per mockup: logo + university name + motto, navy title bar "EXAMINATION CLEARANCE CARD (FINAL EXAMINATION)", photo, name/ID/faculty/department/program, class year/academic year/semester, clearance status badge, issue date, reference no., QR, approver name/signature; `@media print` CSS and server PDF; "Verify" public page shows status.
16. **Student affairs** — case inbox (type tabs), case detail timeline, confidential counseling tab (locked icon, access-logged), clubs, ID cards, reports.
17. **Events** — calendar + list, create/edit modal, publish/cancel, registration list, check-in, report.
18. **Alumni** — table with graduation year/program filters, profile with employment; no "Add alumnus" button (system-created).
19. **Transfer applications** — tabs External/Internal, application form, approval stepper, financial clearance & transcript checks, history.
20. **Dropout management** — case list, case form (reason, last year/semester, balance snapshot, docs), approval actions, statistics.
21. **Suspension & resumption** — list with overdue badge, application form, approval, extension modal, resumption form; expected-return calendar chip.
22. **Graduation management** — candidates table with eligibility checklist ticks (academic, financial, administrative), assess, submit, approve (confirm dialog explaining alumni creation), certificate/degree/transcript generation.
23. **Reports & analytics** — category cards, filter bar (date range, year, semester, faculty, department, program, status), chart + table, Export PDF/Excel.
24. **User & role management** — users table, user form (role, linked staff/student, scope), role editor with permission checkbox matrix grouped by module, audit log viewer.
25. **Student Portal** — Home (welcome, tiles, upcoming events, alerts for balance/clearance), Profile (edit permitted contact fields), Courses, Timetable, Attendance, Results (GPA/CGPA), Finance (invoices, payments, receipts), Clearance Cards (view/download), Events, Support requests, Apply (suspension/transfer), Documents.

## 5. Shared components & states
Sidebar, Topbar, StatCard, DataTable (sort, filter, paginate, column chooser, responsive cards), SearchInput (debounced), FilterBar, Pagination, Modal, ConfirmDialog (type-to-confirm for irreversible), Toast, Skeleton/Spinner, EmptyState, ErrorState, StatusBadge, FileUpload (preview, type/size hints), StepWizard, PermissionGate, Breadcrumbs. Accessibility: labels bound to inputs, focus rings, keyboard-navigable menus/modals, aria-live toasts, color-independent status (icon + text), contrast ≥ 4.5:1.
No decorative controls: every button is wired or hidden by permission; disabled buttons explain why (tooltip).
