# SOS University Management System (SOS UMS)

MERN stack (React · Express · Mongoose · MongoDB). **Status: Phase 4 (core university management) complete — awaiting review.** Phases 1–3 approved.

- Design documents: [documentation/PHASE1_DESIGN_REVIEW.md](documentation/PHASE1_DESIGN_REVIEW.md)
- Progress and test results: [PROJECT_PROGRESS.md](PROJECT_PROGRESS.md)

## Requirements
Node.js ≥ 20 (tested on 24), npm, MongoDB Community 8.x (`mongod`, `mongosh`). MongoDB **must run as a replica set** (transactions).

## MongoDB setup

| Option | When |
|---|---|
| **Local single-node replica set** (recommended for development) | `npm run db:start` — starts a separate `mongod` on port **27018** with data in `.data/mongo` (git-ignored). Does **not** touch any MongoDB service already running on 27017. |
| MongoDB Atlas (production) | Create a cluster + DB user + IP allow-list, then set `MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>/sos_ums?retryWrites=true&w=majority` |

The API refuses to start if the database is not a replica set.
If `mongod`/`mongosh` are not on `PATH`, set `MONGOD_PATH` / `MONGOSH_PATH` before `npm run db:start`
(e.g. `C:\Program Files\MongoDB\Server\8.3\bin\mongod.exe`).

## Backend — install and run

```bash
cd backend
npm install
cp .env.example .env          # then fill in secrets (see below)
npm run db:start              # local replica set on :27018
npm run seed                  # roles, permissions, lookups, academic baseline, migrations, first Super Administrator (safe to re-run)
npm run dev                   # API on http://localhost:5001  (npm start for production)
```

- Swagger UI: <http://localhost:5001/api/docs> · Health: `GET /api/v1/health`
- Generate `JWT_ACCESS_SECRET`: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
- The seed creates the Super Administrator from `SEED_ADMIN_USERNAME` / `SEED_ADMIN_PASSWORD` (only when none exists). **That account must change its password at first login**; until then every other endpoint returns `PASSWORD_CHANGE_REQUIRED`. Remove the seed password from `.env` afterwards.
- Never commit `.env`. Only `.env.example` (names, no secrets) is tracked.

### What the seed creates
Permissions and the 13 roles; the dropdown lists from the admissions Excel form (districts, sources…); and an **academic baseline** — University `U144`, Faculty of Health Science, departments Nursing / Midwifery / Nutrition, degree Bachelor, programs "BSc in …", academic year 2026-2027 with two semesters. **The year/semester dates and the names are placeholders: review them under Academic Management before registering students.** Database migrations in `backend/migrations` run once each.

### Phase 5 baseline (policies you confirmed — editable in the app)
Assessment types (Midterm/Final/Practical), a **4.0 grading scheme with pass mark 50**, clearance policies of **100% paid** per exam type, minimum attendance **75%**, currency USD (cents). No fees are seeded: create fee categories and fee structures under Finance ? Fee setup. Set PUBLIC_APP_URL in ackend/.env to the address of the web app so QR codes on clearance cards open the verification page.

### Phase 6 baseline (policies you confirmed — editable in Settings)
Approvals: Dean recommends, then Registrar approves (setting `workflow.finalApproverRoles`); suspensions at most 24 months (`suspension.maxMonths`); graduation needs all curriculum credits, CGPA >= 2.0 (`graduation.minCgpa`), no outstanding fees and the administrative checklist (`graduation.checklist`). Run `npm run seed` once after updating: it applies migration 003 (new permissions) and the new settings. Set `FIELD_ENCRYPTION_KEY` (64 hex characters; see .env.example) in production to encrypt counseling notes.

### Phase 7 additions
No new setup: notifications and reports use the existing database. Production deployment, backups and monitoring are described in `documentation/DEPLOYMENT_GUIDE.md`; security findings in `documentation/SECURITY_REVIEW.md`; end-user instructions in `documentation/USER_GUIDE.md`. In production the API refuses to start without a valid `FIELD_ENCRYPTION_KEY`.

### File uploads
Photos (JPG/PNG, 2 MB) and documents (PDF/JPG/PNG, 5 MB) are stored under `backend/uploads` (git-ignored, never served statically). Back this folder up together with the database.

### Environment variables
See `backend/.env.example`: `NODE_ENV, PORT, MONGODB_URI, JWT_ACCESS_SECRET, JWT_ACCESS_EXPIRES, REFRESH_TOKEN_DAYS, BCRYPT_ROUNDS, CORS_ORIGINS, RATE_LIMIT_ENABLED, MAX_LOGIN_ATTEMPTS, LOCK_MINUTES, UPLOAD_DIR, LOG_LEVEL, SEED_ADMIN_*`. Missing/invalid values stop startup with a clear message.

### Tests
```bash
cd backend
npm test
```
Tests run against a throw-away in-memory MongoDB **replica set** using the locally installed `mongod` (path via `MONGOD_PATH`, default `C:\Program Files\MongoDB\Server\8.3\bin\mongod.exe`). They never touch your development database.

## Dependencies (backend, installed by `npm install`)
express 4, mongoose 9, jsonwebtoken, bcrypt, helmet, cors, express-rate-limit, zod 4, cookie-parser, dotenv, pino, pino-http, swagger-jsdoc, swagger-ui-express, multer · dev: jest 30, supertest, mongodb-memory-server, eslint.

## Frontend — install and run (Phase 3)

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173 (Vite picks the next free port if 5173 is taken, e.g. 5174)
npm test           # Vitest + Testing Library
npm run build      # production build in frontend/dist
```

- The dev server **proxies `/api` to the backend** (default `http://localhost:5001`; override with `VITE_API_PROXY`), so the httpOnly refresh cookie stays same-origin. Start the backend first.
- Sign in with the seeded Super Administrator (credentials in `backend/.env`); you will be asked to change the password.
- Stack: React 19, Vite, Tailwind CSS 4, React Router 7, Axios, React Hook Form, Lucide, Recharts (charts arrive with the dashboard data in Phase 4+).
- Port note: the API default is **5001** because 5000 is commonly used by other local apps.

