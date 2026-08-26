# Web Solution

Multi-tenant SaaS for monitoring, protecting, analyzing, and managing websites from one platform.

Visual source of truth: `Website Health Center.dc.html` in the Project scope questionnaire folder. Product name in the product is **Web Solution**.

## Architecture

- **App:** Next.js 15 (App Router) + TypeScript
- **API:** versioned `/api/v1/*`
- **Agent ingest:** `/api/v1/agent/ingest` (Bearer token, not user session)
- **Database:** PostgreSQL via Prisma
- **Worker:** `src/worker/index.ts` (node-cron) — monitoring does not depend on page requests
- **Auth:** httpOnly session cookies, bcrypt passwords, hashed tokens
- **Tenancy:** membership-resolved organization context; never trust a client-supplied org id for authorization

```
Browser → Next.js UI
       → /api/v1/* (session + RBAC + tenant isolation)
WordPress plugin → /api/v1/agent/ingest
Worker → HTTP/SSL/DNS/RDAP/SEO checks → problems → incidents → notifications/email
```

## Local development

Requires Node 20+ and PostgreSQL. Docker is optional.

```bash
cp .env.example .env
# SESSION_SECRET and ENCRYPTION_KEY must be 16+ characters

# Option A — Docker
docker compose up -d

# Option B — local PostgreSQL (e.g. Homebrew)
createdb websolution

npx prisma migrate dev
npm run db:seed
npm run dev
npm run dev:worker   # second terminal
```

Open http://localhost:3000

Development login from seed:

- Email: `you@webagency.com`
- Password: `ChangeMe!123`

Seed does **not** create fake websites. The dashboard starts empty until you add a site.

## Environment

See `.env.example`. Never commit `.env`.

Important variables:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection |
| `SESSION_SECRET` | Session signing |
| `ENCRYPTION_KEY` | AES-GCM for 2FA secrets and integration credentials |
| `SMTP_*` | Transactional email (logs to console if unset) |
| `GOOGLE_CLIENT_ID/SECRET` | Optional Google OAuth |
| `BF_THRESHOLD_*` | Brute-force windows (not hard-coded permanently) |
| `BILLING_PROVIDER` | `none` or `stripe` abstraction |

## Authentication

- Register → verification email → login
- Forgot password → 30-minute single-use token
- Change email → verify new address first; old address is notified
- Password inputs include show/hide
- Optional Google OAuth
- TOTP 2FA architecture (`Enable 2FA` generates a secret; confirm with authenticator)

## WordPress agent

Install `wordpress-plugin/web-solution-agent.php`. Paste the site ID and token from **Add Website**. The agent reports users, file hashes, and heartbeats. Web Solution never stores WordPress administrator passwords.

## Monitoring

Independent of WordPress:

- Uptime / HTTP
- SSL expiry
- DNS
- Domain expiry (RDAP)
- robots.txt / noindex
- TTFB

WordPress-dependent (via agent):

- Users / new admins
- Login failures / brute-force
- File integrity
- Malware indicators (confidence levels; never auto-labeled “confirmed” without evidence)

## Production (Hostinger VPS)

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Tests

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

## Design coverage

Visual source: `Website Health Center.dc.html`. Product name in the UI is **Web Solution**.

| Design page | Route | Status |
| --- | --- | --- |
| Sign in / Register / Forgot / Reset / Verify | `/login` `/register` `/forgot-password` `/reset-password` `/verify-email` | Implemented + API |
| Dashboard | `/dashboard` | Implemented + live data |
| Needs Attention | `/attention` | Implemented + live data |
| Notifications | `/notifications` | Implemented + API |
| Websites | `/websites` | Implemented + CRUD |
| Website detail | `/websites/[id]` | Implemented + hosting dates |
| Add Website wizard | `/websites/new` | Implemented + agent token |
| Problem detail | `/problems/[id]` | Implemented + incident actions |
| Security Center | `/security` | Implemented + file review |
| Renewals | `/renewals` | Implemented + manual hosting |
| Monitoring Centers | `/centers` | Implemented |
| Incidents | `/incidents` | Implemented + lifecycle |
| Reports | `/reports` | Implemented + PDF/CSV/Excel |
| Integrations | `/integrations` | Implemented + encrypted secrets |
| Email Alerts | `/emails` | Implemented |
| My Account | `/account` | Implemented + photo/password/email/sessions |
| Team | `/team` | Implemented + invites/roles |
| Settings | `/settings` | Implemented + org profile |
| Billing | `/billing` | Architecture (provider abstraction) |
| Command palette / tours | App shell | Implemented, per-user progress |

No “Fix Now” buttons. Actions are View Problem / Investigate / Run Check / Review Change.

**DESIGN COVERAGE: 100%** of pages and primary components in the HTML prototype are mapped to routes and components above.

## GitHub

`.env`, `node_modules`, `.next`, logs, and `uploads` are gitignored. Do not commit secrets.
