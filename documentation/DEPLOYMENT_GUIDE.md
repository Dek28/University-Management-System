# SOS UMS — Deployment Guide

Target: one Linux (or Windows) server running Node.js 20+, a reverse proxy (nginx/Caddy) with HTTPS, and **MongoDB Atlas** (or any MongoDB **replica set** — transactions are required).

## 1. Architecture
```
Browser ──HTTPS──> reverse proxy ──/api/*──> Node API (port 5001) ──> MongoDB Atlas
                       └─ everything else ─> static files of frontend/dist
```
Serve the web app and the API under **the same domain** (e.g. `https://ums.sos.edu` and `https://ums.sos.edu/api`). The refresh-token cookie is `httpOnly`, `Secure` and `SameSite=Strict`, so a separate domain for the API will not work.

## 2. Prepare MongoDB Atlas
1. Create a cluster (M10 or larger is recommended for production; the free tier is fine for a trial).
2. Database access → create a user with *readWrite* on database `sos_ums` only.
3. Network access → allow only the server's public IP (never `0.0.0.0/0` in production).
4. Copy the connection string: `mongodb+srv://<user>:<password>@<cluster>/sos_ums?retryWrites=true&w=majority`.
5. Turn on **continuous backups** (Atlas → Backup) and test a restore once before go-live.

## 3. Configure the API (`backend/.env`)
Copy `backend/.env.example` and set:

| Variable | Production value |
|---|---|
| `NODE_ENV` | `production` (enables `Secure` cookies and the mandatory encryption key) |
| `PORT` | `5001` (proxy forwards to it) |
| `MONGODB_URI` | the Atlas string above |
| `JWT_ACCESS_SECRET` | 96 random hex characters: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `FIELD_ENCRYPTION_KEY` | 64 hex characters: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` — **back it up separately; losing it makes counseling notes unreadable. The API refuses to start in production without it.** |
| `CORS_ORIGINS` | `https://ums.sos.edu` |
| `PUBLIC_APP_URL` | `https://ums.sos.edu` (used in QR codes on clearance cards and certificates) |
| `RATE_LIMIT_ENABLED` | `true` |
| `UPLOAD_DIR` | an absolute path on persistent storage, e.g. `/var/lib/sos-ums/uploads` |
| `SEED_ADMIN_*` | first Super Administrator; remove after first login |

Never commit `.env`. Keep secrets in the server's secret store or a root-only file (`chmod 600`).

## 4. Install and start
```bash
cd backend && npm ci --omit=dev
npm run seed          # roles, permissions, lookups, settings, migrations, first Super Administrator (safe to re-run)
npm start             # or run under a process manager, see below
```
Run it under **systemd** or **pm2** so it restarts after crashes and reboots:
```ini
# /etc/systemd/system/sos-ums.service
[Service]
WorkingDirectory=/opt/sos-ums/backend
ExecStart=/usr/bin/node server.js
EnvironmentFile=/opt/sos-ums/backend/.env
Restart=always
User=sosums
```
After every update run `npm run seed` again — it applies new migrations and settings idempotently.

## 5. Build and serve the web app
```bash
cd frontend && npm ci && npm run build      # output: frontend/dist
```
nginx example:
```nginx
server {
  listen 443 ssl http2;
  server_name ums.sos.edu;
  # ssl_certificate ... (Let's Encrypt / certbot)
  client_max_body_size 6m;                       # uploads are limited to 5 MB by the API

  location /api/ { proxy_pass http://127.0.0.1:5001; proxy_set_header Host $host;
                   proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto $scheme; }
  location /assets/ { root /opt/sos-ums/frontend/dist; expires 1y; add_header Cache-Control "public, immutable"; }
  location / { root /opt/sos-ums/frontend/dist; try_files $uri /index.html; }   # single-page app routing
}
server { listen 80; server_name ums.sos.edu; return 301 https://$host$request_uri; }
```
The API trusts exactly one proxy hop (`trust proxy = 1`), so rate limiting and audit logs record the real client IP.

## 6. First-day checklist
1. Open `https://ums.sos.edu/api/v1/health` → `{"status":"ok","db":"connected"}`.
2. Sign in as the Super Administrator, change the password, then delete `SEED_ADMIN_PASSWORD` from `.env`.
3. Settings: confirm university details, grading scheme, clearance policies, workflow roles, suspension limit and graduation rules.
4. Create real users and assign roles (Dean accounts need their **faculty scope**).
5. Create a test student and walk through admission → results → clearance on a staging copy first.

## 7. Backups and recovery
- **Database:** Atlas continuous backup (point-in-time restore). Also schedule a weekly `mongodump` kept off-site.
- **Uploaded files** (`UPLOAD_DIR`): include in the server's nightly backup — documents, photos and certificates are stored there.
- **Secrets:** back up `JWT_ACCESS_SECRET` and `FIELD_ENCRYPTION_KEY` separately from the data.
- Quarterly: restore the latest backup to a scratch environment and confirm that a transcript and a certificate PDF open correctly.

## 8. Monitoring and maintenance
- Logs are structured JSON (pino) on stdout; ship them with journald/Loki/CloudWatch. Each response carries a request id for tracing.
- Watch: `/api/v1/health`, disk space of `UPLOAD_DIR`, Atlas alerts (connections, replication lag).
- The API runs an hourly job that activates approved suspensions whose start date arrived; run a single API instance, or accept that two instances run the (idempotent) job twice.
- Update dependencies monthly: `npm audit --omit=dev`, then test. Known, accepted advisories are listed in `SECURITY_REVIEW.md`.
- Audit logs cannot be edited or deleted through the application; archive them yearly according to your records policy.

## 9. Rolling back
Keep the previous release folder. To roll back: stop the service, point it at the previous folder, start it. Migrations only add permissions/settings and are backward compatible; restore the database backup only if data was damaged.
