# Demo Data Guide (seed, inspect, remove)

Populate SOS UMS with realistic **fictional** records so the whole system can be demonstrated and evaluated before launch, then remove every one of them safely.

* Nothing here runs automatically. It is never started by `npm start`, the server, Render, Cloudflare or a deployment.
* Every command is a **preview (dry run) unless you add `--execute`**.
* It never changes `.env`, `.env.production`, Render settings, existing roles, permissions, lookups, settings, the Super Administrator or any existing university record.

All commands are run from the `backend` folder in PowerShell (VS Code terminal):

```powershell
cd "D:\SOS-University-Management-System\backend"
```

---

## 1. How it works

| Piece | Purpose |
|---|---|
| `seeds/seed-demo.js` (`npm run demo:seed`) | Builds the whole data set in memory, checks it against the real Mongoose schemas and the database, then writes it. |
| `seeds/cleanup-demo.js` (`npm run demo:cleanup`) | Removes exactly the records the seeder registered (and records created while using them). |
| `seeds/status-demo.js` (`npm run demo:status`) | Read-only report: batches, counts, orphaned references, consistency checks. |
| `seeds/backup-demo.js` (`npm run demo:backup`) | Read-only export of the target database; required before changing the online database. |
| `seeds/demo/` | The implementation (planning modules, safety guards, registry, cleaner). |

**Tracking.** Two collections used only by these tools: `demo_batches` (one document per run: status, counts, counters used, database) and `demo_registry` (the exact `_id` of every document created, per collection, in creation order). The ids are written **before** the data is inserted, so even a run that fails half-way can be undone. No field is added to any application schema, so nothing can be silently dropped by Mongoose and the application is unchanged.

**Cleanup never relies on names, e-mail patterns or ID prefixes.** It deletes only by the registered `_id` lists.

**Baseline is reused, not duplicated.** If the university, the current academic year and its semesters already exist (they do after `npm run seed`), the demo uses them. The demo adds its own faculties, departments, programmes, courses, people, finance and so on.

**Prerequisite.** `npm run seed` must have been run once (roles, lookups, grading scheme, clearance policies). The demo seeder never creates those; it stops with a clear message if they are missing.

## 2. What is generated (default sizes)

Roughly 15,000 documents. Exact counts are printed by the preview.

| Area | Default | Notes |
|---|---:|---|
| Faculties / departments / programmes | 3 / 5 / 5 | Two-year diplomas (Year One, Year Two) |
| Courses and curriculum items | 50 / 50 | 10 per programme, two semesters a year |
| Academic years / semesters | 2 / 4 | Reuses existing ones; adds only what is missing |
| Classes (cohorts) | 10 | Programme x class year, current year |
| Students | 300 | Applicant, Admitted, Active, Suspended, Dropped out, Transferred, Graduated |
| Lecturers / administrative staff | 20 / 10 | 3 are Deans, 5 Heads of Department |
| Course offerings (lecturer assignments) | 75 | Previous year and current semester |
| Enrolments | ~1,400 | Completed (past) and registered (current) |
| Timetable slots (+ conflict locks) | 50 (+900) | Conflict free |
| Attendance records | ~2,000 | Current semester, includes students below 75% |
| Marks / results / GPA snapshots | ~3,700 / ~1,400 / ~260 | Published, approved, submitted and draft results; GPA uses the system's own rules |
| Exams and schedules | 6 / 150 | Midterm and Final per semester |
| Invoices / payments / allocations | 300 / ~250 / ~250 | Paid, partly paid, unpaid; verified, unverified and reversed payments |
| Scholarships, exemptions, clearance cards | 3, ~9, ~230 | Cleared, cleared by exception, revoked |
| Suspensions, dropouts, transfers | ~17, ~8, ~8 | Active, pending, rejected and completed cases |
| Graduation, alumni, certificates | 36, 30, 60 | Includes one revoked certificate |
| Student affairs, clubs, ID cards | 25 cases, 4 clubs, ~190 cards | Includes counselling notes (encrypted) |
| Events, registrations, announcements, notifications | 8, ~100, 10, ~30 | |
| User accounts | ~320 | Staff by role + a portal account per non-applicant student |

Names are generated from fictional Somali-style name lists. E-mail addresses end in `.example` (never real). Phone numbers use an unassigned pattern. The application has no e-mail, SMS or payment gateway integration, and the seeder performs no network calls.

### Options

| Option | Default | Meaning |
|---|---|---|
| `--students` | 300 | Number of students |
| `--lecturers`, `--admin-staff` | 20, 10 | Staff numbers |
| `--attendance` | 2000 | Target attendance records |
| `--invoices`, `--payments` | 300, 250 | Target invoices / payments |
| `--announcements`, `--events` | 10, 8 | |
| `--seed` | 20260101 | Same seed = same names, marks, amounts |
| `--as-of YYYY-MM-DD` | today | Date the data is built "as of" (designed for dates inside the first semester of the academic year) |
| `--force-password-change` | off | Demo accounts must change the password at first login (default: no) |
| `--label "text"` | none | Free text stored with the batch |
| `--execute` | off | Without it nothing is written |
| `--expect-db <name>` | required to execute | Must equal the database shown in the banner |
| `--env production` | off | Load `backend/.env.production` instead of `backend/.env` |
| `--env-file <path>` | none | Load another dotenv file |
| `--confirm-production <db>` | required for remote DBs | Repeat the database name |
| `--backup-path <folder>` | required for remote DBs | Folder created by `npm run demo:backup` (max 24 h old) |

## 3. Safety rules built in

* **Dry run is the default.** Previews still connect (read-only) and validate every document against the real schemas and existing unique values.
* The banner always shows the environment file, target type (local / Atlas), **database name** and host. Credentials are never printed.
* To write you must pass `--expect-db <exact name>`. Only databases named `sos_ums` or `sos_ums_<suffix>` are accepted.
* **Remote databases (Atlas)** additionally need `--confirm-production <db name>` and `--backup-path` pointing to a backup of **that** database made in the last 24 hours (the backup is checked: manifest, database name, age, files present).
* One batch at a time: a second seeding is refused while demo data is registered.
* Each insert chunk runs in a MongoDB transaction. If anything fails, the whole batch is rolled back from the registry and numbering counters are given back.
* Cleanup uses only explicit `_id` lists. It never calls `dropDatabase`, drops a collection or runs a filter-less `deleteMany`.

## 4. Test locally first

1. Start the local replica set (separate window) and make sure `backend/.env` points to your **local** database, for example `mongodb://127.0.0.1:27018/sos_ums_dev?replicaSet=rs0` (use a database name starting with `sos_ums`):

   ```powershell
   npm run db:start
   ```

2. Create the baseline once, if it does not exist yet:

   ```powershell
   npm run seed
   ```

3. Set the demo password for this window (at least 10 characters; it is not stored anywhere):

   ```powershell
   $env:DEMO_ACCOUNT_PASSWORD = "ChooseAStrongDemoPassword1!"
   ```

4. Preview, then write:

   ```powershell
   npm run demo:seed
   npm run demo:seed -- --execute --expect-db sos_ums_dev
   npm run demo:status
   ```

   (Replace `sos_ums_dev` with the database name shown in the banner.)

5. Start the app and sign in (section 6). When finished, preview and run the cleanup:

   ```powershell
   npm run demo:cleanup
   npm run demo:cleanup -- --execute --expect-db sos_ums_dev
   ```

The automated tests use a throw-away in-memory database and never touch a real one:

```powershell
npm run demo:test
```

## 5. Populate the online database (MongoDB Atlas)

Do these in order. **Do not run step 3 until you have decided to.**

1. **Preview** (reads the online database, writes nothing; shows the database and what would be created):

   ```powershell
   $env:DEMO_ACCOUNT_PASSWORD = "ChooseAStrongDemoPassword1!"
   npm run demo:seed -- --env production
   ```

2. **Back up** the online database (read-only; creates `backend\backups\sos_ums-<timestamp>`; the folder holds real data and is git-ignored):

   ```powershell
   npm run demo:backup -- --env production
   ```

3. **Write** (use the backup folder printed in step 2):

   ```powershell
   npm run demo:seed -- --env production --execute --expect-db sos_ums --confirm-production sos_ums --backup-path "D:\SOS-University-Management-System\backend\backups\sos_ums-2026-12-02T10-00-00-000Z"
   ```

4. **Check**:

   ```powershell
   npm run demo:status -- --env production
   ```

The seeder reads the Atlas connection from `.env.production`; it does not modify that file or any Render variable. Render/Cloudflare are not involved and nothing is pushed anywhere.

## 6. Demo accounts

All demo accounts share one password: the value of `DEMO_ACCOUNT_PASSWORD`. If you did not set it, a random password is generated and written (not printed) to `backend\backups\demo-credentials-<batch>.txt`; open that file locally and delete it when done.

| Role | Username(s) |
|---|---|
| Registrar | `demo.registrar`, `demo.registrar2` |
| Admissions Officer | `demo.admissions` |
| Academic Affairs Officer | `demo.academic` |
| Examination Officer | `demo.exams` |
| Finance Officer / Cashier | `demo.finance`, `demo.finance2` |
| Student Affairs Officer | `demo.affairs` |
| Event Manager | `demo.events` |
| University Management | `demo.management` |
| Dean (one per faculty) | `demo.dean1` .. `demo.dean3` |
| Head of Department | `demo.hod1` .. `demo.hod5` |
| Lecturer | `demo.lecturer01` .. |
| Student portal | the student ID in lower case, e.g. `stu20260001` (all students except applicants) |

There is no demo Super Administrator. Use your existing one. Share the password only with people evaluating the system, over a secure channel, and never commit it.

## 7. Inspect the data

```powershell
npm run demo:status                      # local / .env
npm run demo:status -- --env production  # online
npm run demo:status -- --json            # raw output
```

It reports batches and their status/dates, records per collection, records registered but missing, **orphaned references**, and consistency checks (invoice arithmetic, payment allocation, result/grade completeness, student numbering, portal accounts). It exits with an error code if anything needs attention.

## 8. Remove the demo data

1. **Preview** (nothing is deleted). It lists what would be deleted, records created while using the demo (derived records), real records linked to demo data (**blockers**) and records that merely look like demo data but are not registered:

   ```powershell
   npm run demo:cleanup
   npm run demo:cleanup -- --env production
   ```

2. **Back up** the online database again if the last backup is older than 24 hours, then **delete**:

   ```powershell
   npm run demo:cleanup -- --env production --execute --expect-db sos_ums --confirm-production sos_ums --backup-path "<backup folder>"
   ```

What happens:

* **Registered records** (from the registry) are deleted children first, in short transactions.
* **Derived records**: anything created later by using the demo (sign-in session tokens, notifications, a transcript issued for a demo student, marks entered for a demo student...) is deleted too, but only if everything it points to is demo data or baseline configuration. Staff acting on demo data (the "recorded by" style fields) do not make a record real.
* **Blockers**: if a real record is linked to demo data (for example a real invoice for a demo student, or an announcement written by a demo user), **nothing is deleted** and the records are listed so you can resolve them (delete or re-link them), then run the cleanup again.
* **Never touched**: the Super Administrator and every other non-demo user, roles, permissions, lookups, system settings, grading scheme, assessment types, clearance policies, the university and existing academic years. Administrator accounts found in the registry abort the run.
* **Audit log** entries are kept (append-only history). `--purge-audit` removes only entries written by registered demo users.
* **Numbering counters** (student IDs, invoices, receipts...) are returned to their pre-demo values so official numbering starts cleanly, but only if nobody used a later number meanwhile (otherwise they are left alone; gaps are harmless). `--keep-counters` skips this.
* **Verification** runs at the end: no registered record remains and no document references a deleted one. Running the command again is safe and does nothing.
* `--batch <id>` limits the cleanup to one batch. Records of other batches that point at it become blockers.

## 9. Backup and recovery

* `npm run demo:backup` writes one `.jsonl` file per collection (extended JSON, exact types) plus `manifest.json`. For an Atlas-level backup you can also use Atlas snapshots or `mongodump`; the scripts only accept the backup produced by `demo:backup`.
* **Seeding failed or was interrupted**: the script rolls the batch back automatically. If the message says the rollback is incomplete, run `npm run demo:cleanup -- --execute ...` (the status shows `failed`/`seeding`/`partial_cleanup`).
* **Cleanup interrupted**: the batch is `partial_cleanup`; run the same command again.
* **Restore from a backup file** is a manual operation (import the `.jsonl` files with `mongoimport --jsonArray` conversion or a small script) and is only needed if something outside these tools went wrong.

## 10. Troubleshooting

| Message | Meaning / fix |
|---|---|
| `Roles are missing ... Run "npm run seed" first` | The baseline does not exist yet. |
| `MongoDB is not running as a replica set` | Start `npm run db:start` or use Atlas. Transactions are required. |
| `Add --expect-db ...` / `does not match` | Copy the database name from the banner exactly. |
| `Refusing to modify database "..."` | Only `sos_ums` / `sos_ums_<suffix>` databases are allowed. |
| `a verified backup is required` | Run `npm run demo:backup` for the same database in the last 24 hours and pass its folder. |
| `Demo data is already registered` | Run the cleanup first; only one batch exists at a time. |
| `Some values already exist in the database` | A code, username, e-mail, phone or number already exists (listed). Nothing was written. |
| `counter ... changed while the data was being prepared` | Someone created records during the run. Run the command again. |
| `FIELD_ENCRYPTION_KEY is not configured` note | Counselling notes were skipped (production requires the key). |
| `N record(s) outside the demo registry are linked to demo data` | See the blockers list (section 8). |

## 11. Production launch checklist

- [ ] Evaluation finished; demo accounts no longer needed.
- [ ] `npm run demo:status -- --env production` reviewed.
- [ ] Fresh `npm run demo:backup -- --env production` made.
- [ ] `npm run demo:cleanup -- --env production` previewed: no blockers; any "look like demo" records reviewed.
- [ ] Cleanup executed and verification **PASSED**; running it again says there is nothing to do.
- [ ] `npm run demo:status -- --env production` shows no registered records and no orphans.
- [ ] Super Administrator can sign in; roles, permissions and settings look unchanged.
- [ ] The password file in `backend\backups` and old backups deleted or stored securely (they contain real data).
- [ ] Student numbering starts as expected (the next admission gets the first number of the year).
- [ ] Academic-year dates and fee structures reviewed for the real university.

## 12. Known limitations

* The data is designed for an "as of" date inside the first semester of the academic year; other dates work but the current year's earlier history is not back-filled.
* Programmes are two-year diplomas so that the 50 courses cover whole programmes. Graduates' Year One results pre-date the demo window, so their earned credits are set to the programme total.
* The e-mail/SMS/payment gateways do not exist in this system; if they are added later, the seeder must be reviewed.
* Counters advanced by other activity are not rewound (harmless gaps).
* `npm run lint` has no ESLint configuration in the repository, so the new files were not linted.
