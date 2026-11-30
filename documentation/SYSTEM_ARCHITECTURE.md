# System Architecture

## 1. Layers
```
React SPA (Admin app + Student Portal)  ──HTTPS/JSON──▶  Express REST API (/api/v1)
   Context + service modules (Axios)                       routes → middleware → controllers → services → models
                                                           Mongoose ODM ──▶ MongoDB replica set (transactions)
                                                           Utilities: PDF (PDFKit), Excel (ExcelJS), QR, uploads (Multer), logging
```
- **Controllers** only parse request / call a service / shape response. **Services** hold business rules (lifecycle, finance, clearance, graduation). **Models** hold schema, indexes, validation. **Middleware**: `authenticate`, `authorize(permission)`, `scope`, `validate(schema)`, `rateLimit`, `upload`, `audit`, `errorHandler`.
- Cross-cutting services: `StudentLifecycleService` (sole status writer), `AuditService`, `NumberingService` (counters), `EligibilityService`, `ClearanceService`, `ExamAdmissionService`, `GradingService`, `FinanceService`, `NotificationService`, `FileService`.

## 2. Proposed folder structure
```
SOS-University-Management-System/
├── frontend/   (Vite + React 18, Tailwind)  src/{assets,components,layouts,pages,modules/<module>,services,hooks,context,utils,routes}
├── backend/    config/ models/ controllers/ routes/ services/ middleware/ validators/ utilities/ uploads/ tests/ migrations/ seeds/ docs/
├── documentation/
├── PROJECT_PROGRESS.md  README.md  .gitignore
```
Improvements: `migrations/`, `seeds/` in backend; Student Portal lives in the same React app under `/portal/*` with its own layout (separate bundle chunk) — can be split later. Vite instead of CRA (CRA is deprecated) — a "React.js" compliant choice; **please confirm**.

## 3. Dependencies (candidate, versions pinned at Phase 2/3 install after compatibility check)
Backend: express, mongoose, jsonwebtoken, bcrypt, helmet, cors, express-rate-limit, express-mongo-sanitize, zod (or joi), multer, file-type (magic bytes), pdfkit, exceljs, qrcode, swagger-jsdoc + swagger-ui-express, pino, dotenv, cookie-parser, node-cron; dev: jest, supertest, mongodb-memory-server (replica set), eslint, prettier.
Frontend: react, react-router-dom, axios, tailwindcss, recharts, react-hook-form, lucide-react, (zod resolver), vitest + testing-library.

## 4. Security design
- **Auth:** access JWT (15 min, in memory) + refresh token (7 d, httpOnly, Secure, SameSite=Strict cookie; stored hashed; rotation + reuse detection); lockout after 5 failures; password policy ≥ 10 chars; reset by admin/e-mail.
- **Authorization = 3 checks:** (1) role/permission key (`authorize('finance.payment.record')`), (2) data scope (student=self; lecturer=assigned offerings; dean/HoD=faculty/department; others global) applied inside services via `scopeFilter(user, entity)`, (3) state/separation-of-duty rules (creator ≠ approver). Deny by default.
- **Input:** schema validation on body/query/params; unknown fields stripped; Mongo operator sanitization; regexes escaped in search.
- **Uploads:** Multer memory/temp → magic-byte type check → size caps → random name → `uploads/` outside public; served only via `GET /files/:id` after permission check (confidential flag).
- **Public endpoints:** only `/auth/*`, `/verify/clearance/:no`, `/verify/certificate/:code`, `/health`; rate-limited; minimal payload.
- **Headers/CORS/CSRF:** Helmet, strict CORS allow-list, refresh cookie SameSite + CSRF header for refresh/logout.
- **Secrets:** `.env` only; `.env.example` lists names; startup fails if required vars missing.
- **Errors:** central handler; stable codes (`VALIDATION_ERROR`, `FORBIDDEN`, `INVALID_STATUS_TRANSITION`, `DUPLICATE`, `CONFLICT`), no stack traces in production.
- **Privacy:** confidential student-affairs notes field-encrypted (AES-256-GCM key from env); reads audited; logs exclude PII.

## 5. Response & error format
Success: `{ "success": true, "data": …, "meta": {page, limit, total, totalPages} }`. Error: `{ "success": false, "error": {"code","message","details":[{field,message}],"requestId"} }`.

## 6. MongoDB setup options and recommendation
| Option | Pros | Cons |
|---|---|---|
| **Atlas free/shared (M0/M10)** | replica set built in, zero ops, backups | internet needed for dev; M0 limits |
| **Local single-node replica set** (recommended for dev) | offline, free, full transaction support | one-time setup |
| Docker `mongo` with `--replSet rs0` | reproducible | needs Docker |
| Plain local `mongod` | simple | **no transactions** — not acceptable |

**Recommendation:** dev = local single-node replica set; test = `mongodb-memory-server` replSet; production = Atlas (or 3-node replica set). Windows steps (executed in Phase 2, after your approval): install MongoDB Community 8.x → add `replication: replSetName: rs0` to `mongod.cfg` → restart service → `mongosh` → `rs.initiate()` → connection string `mongodb://127.0.0.1:27017/sos_ums?replicaSet=rs0` in `backend/.env`. Atlas alternative: create cluster, DB user, IP allow-list, copy SRV string to `MONGODB_URI`. A startup check runs `hello` command and aborts if not a replica set. (Nothing has been installed or changed on your machine in Phase 1.)

## 7. Testing strategy
Jest + Supertest on in-memory replica set; layers: unit (grading, clearance evaluation, allocation, transitions), integration (services + DB), API (auth/permission matrix auto-generated from route table), workflow suites listed in your §13, concurrency tests (double payment, duplicate card, duplicate ID, double booking), security tests (student ↔ student access, forbidden approvals). Frontend: component tests for forms/guards, Cypress/Playwright smoke in Phase 7. CI gate: no phase closes with failing tests.

## 8. Logging, observability, deployment
pino JSON logs with request IDs, audit separate from app logs; `/health` + `/ready`; Docker Compose (mongo rs, backend, frontend/nginx) documented for deployment; env-based config per environment.

## 9. Frontend architecture
`AuthContext` (user, permissions), `can(permission)` hook, `<ProtectedRoute permission>`, sidebar built from a route registry filtered by `can()`, `services/*.js` per module wrap a single Axios instance (token injection, refresh-on-401, error normalization), `useApiQuery/useMutation` hooks, shared `DataTable` (server pagination/sort/filter), `FormField`, `Modal`, `ConfirmDialog`, `Toast`, `StatCard`, `StatusBadge`, `PermissionGate`. Frontend permissions are UX only.
