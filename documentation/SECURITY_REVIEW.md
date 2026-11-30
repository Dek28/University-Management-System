# SOS UMS — Security Review (Phase 7)

Scope: backend API, frontend, data at rest, dependencies. Method: code review against the OWASP Top 10, automated tests (`backend/tests/security.test.js`, `rbac.test.js`, `auth.test.js`), and `npm audit`.

## Controls verified
| Area | Control | Evidence |
|---|---|---|
| Authentication | bcrypt (12 rounds), generic error for wrong user/password, lockout after 5 failures for 15 min, first-login password change enforced, disabled users blocked | `auth.test.js` |
| Sessions | 15-minute access JWT kept in memory only; rotating refresh token in `httpOnly`, `Secure` (production), `SameSite=Strict` cookie; reuse of an old refresh token revokes the whole family; password reset revokes sessions | `auth.test.js`, `auth.controller.js` |
| Authorization | Every route declares a permission; the backend is authoritative (UI hiding is cosmetic). Data scope (global / faculty / department / assigned / self) is applied inside services. Wildcard never grants explicit-only permissions (counseling) | `rbac.test.js`, `security.test.js` |
| Separation of duties | Requester cannot approve own case; one person cannot do two approval steps; payments verified by someone other than the recorder | `workflows.test.js`, `finance.test.js` |
| Injection | zod validation rejects unknown fields; Mongo operators stripped from query/body; sort fields whitelisted; regex input escaped | `infrastructure.test.js`, `security.test.js` |
| Data exposure | password hashes never serialized; audit snapshots mask `password/hash/token/secret`; public verification pages return minimum data; students only see their own records | `security.test.js`, `rbac.test.js` |
| Confidential data | Counseling notes encrypted with AES-256-GCM (per-note IV and auth tag); every read audited; production refuses to start without `FIELD_ENCRYPTION_KEY` | `affairs-events.test.js` |
| Integrity | Money in integer cents; transactions for payments, status changes, graduation; unique/partial indexes prevent duplicates; optimistic concurrency; append-only audit log | `finance.test.js`, `clearance.test.js` |
| Transport & headers | `helmet` defaults (HSTS, nosniff, frame options), no `X-Powered-By`, CORS limited to `CORS_ORIGINS`, 1 MB JSON limit | `security.test.js` |
| Abuse | Rate limits on login and public verification endpoints | `security.js` middleware |
| Uploads | 5 MB limit, MIME allow-list **and** magic-byte check, stored outside the web root, served only through authorized endpoints | `operations.test.js` |
| Reports | Each report enforces its own permission; exports need `report.export`; both follow the user's data scope; exports are audited | `reports-notifications.test.js` |

## Dependency audit (`npm audit --omit=dev`)
- **frontend:** 0 vulnerabilities.
- **backend:** 5 *moderate* advisories, none exploitable in this system:
  - `uuid <11.1.1` via `exceljs` — affects `uuid` v3/v5/v6 when a caller passes a pre-allocated buffer; ExcelJS does not do that with untrusted input. The suggested "fix" downgrades ExcelJS to 3.4.0, which is worse.
  - `glob` / `minimatch` / `swagger-jsdoc` — ReDoS in glob patterns used only when the API starts and builds its Swagger document from our own source files; no user input reaches them.
  Re-check monthly; upgrade ExcelJS / swagger-jsdoc when fixed releases ship.

## Residual risks and recommendations
1. **Run behind HTTPS only** (the cookie is not `Secure` in development). Enforced by the deployment guide.
2. **Key management:** `FIELD_ENCRYPTION_KEY` and `JWT_ACCESS_SECRET` must live in a secret store. Rotating the field key needs a re-encryption script (not built; counseling notes only).
3. **No two-factor authentication** yet. Recommended for Super Administrator, Registrar and Finance roles (future enhancement).
4. **Password reset is administrator-driven** (no self-service e-mail reset, because e-mail delivery was not selected).
5. **Notifications are in-app only**; users must open the system to see approvals. A daily e-mail digest can be added later if SMTP is provided.
6. A payment reversed after a clearance card was issued does not revoke the card automatically (documented rule CL-4); Finance revokes manually.
7. Run a professional penetration test before go-live with real student data.
