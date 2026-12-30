# AI Tutor

AI Tutor includes a FastAPI authentication and account service, a Next.js 15 same-origin
web app, PostgreSQL, and Alembic-owned schema migrations. The web app supports sign-in
and platform-admin provisioning of user accounts.

## Architecture

- The browser reaches only Next.js. The catch-all `/api/*` route forwards an explicit
  header/cookie allowlist to FastAPI and preserves separate `Set-Cookie` headers.
- FastAPI is the identity/session authority and only application-data API.
- PostgreSQL is not published to the host. FastAPI owns all schema migrations.
- Tenant role grants, teacher/student assignments, and parent/student links include
  tenant-scoped foreign-key constraints.
- Student roles require a student profile and a verified, accepted, relationship-
  confirmed guardian link with recorded consent.

## Local setup

1. Copy `.env.example` to `.env`.
2. Set a random PostgreSQL password and use the same value in `POSTGRES_PASSWORD`
   and `DATABASE_URL`. Set a random `APP_SECRET_KEY` (for example, generate 32 random
   bytes encoded as hex). Keep `.env` out of source control.
3. Start the services:

   ```sh
   docker compose up --build -d
   ```

   Compose applies Alembic migrations and seeds the RBAC catalog before starting the API.
   The web service publishes port `3000` on the host. Open `http://localhost:3000`
   on the Docker host. To use it from another machine on your trusted LAN, set
   `PUBLIC_ORIGIN` to `http://<host-LAN-IP>:3000` and `COOKIE_SECURE=false` in `.env`,
   then recreate the services. Use HTTPS and secure cookies for access beyond a trusted
   local network.
4. Create the first platform Admin using a hidden password prompt:

   ```sh
   docker compose exec -it api python -m app.bootstrap_admin
   ```

5. Open `http://localhost:3000` and sign in with the platform Admin account. From the
   signed-in page, platform Admins can create tenants, provision user accounts, assign
   tenant roles, update tenant access, archive accounts, and restore accounts during
   the retention period. Operator and Teacher roles are available in the account form.
   Student and Parent onboarding requires profile and verified-consent flows and cannot
   be granted from this form.
   Users can open the My account section to update their email or password; both changes
   require their current password. Database migrations run automatically when the API
   container starts.
   The API prevents archiving the last active platform Admin. A user cannot self-archive
   as the last active tenant account or last tenant Operator; a platform Admin can
   archive those tenant accounts through the administration controls.

6. To purge expired account archives, run the API-owned purge command on a scheduled basis:

   ```sh
   docker compose exec api python -m app.archive
   ```

If every platform Admin account has been archived, restore one during its retention
period from the API container and set a new password:

```sh
docker compose exec -it api python -m app.recover_admin
```

The command asks for the archived Admin username and a new password. It only works when
no active platform Admin exists and an unexpired archive is still available.

The Compose file is a local development topology, not a production deployment. Before
production, add the approved TLS reverse proxy, configure trusted proxy forwarding, provide
verified-email delivery and recovery, designate tenant support approvers, and complete
the privacy/consent review. IP-based login throttling is disabled unless both
`TRUSTED_PROXY_CONFIGURED` and `TRUST_PROXY_CLIENT_IP` are enabled; only enable them when
the edge proxy replaces client-supplied `X-Forwarded-For` with a single validated address.
With that trusted proxy enabled, the default IP threshold is 30 failures in 15 minutes;
per-account throttling is 10 failures in 15 minutes with a 15-minute temporary block.
These limits are configurable through the matching variables in `.env`.

## API foundation

- `GET /healthz`: process health.
- `GET /api/v1/auth/csrf`: bootstrap a one-use five-minute pre-auth challenge, or return
  the session-bound CSRF token for a valid session.
- `POST /api/v1/auth/login` and `POST /api/v1/auth/logout`: local login/logout with
  Argon2id password hashes, opaque server-side sessions, CSRF, Origin validation, and
  `__Host-` cookies.
- `GET /api/v1/auth/me`: current user, platform roles, and active tenant memberships.
- `GET /api/v1/tenants` and `POST /api/v1/tenants`: tenant listing and platform-Admin
  tenant creation.
- `POST /api/v1/tenants/{tenant_id}/memberships`: grant roles to an existing account,
  subject to platform/tenant permissions and role-target rules.
- `POST /api/v1/auth/account/archive`: archive the current account and revoke its sessions.
  Admin-only archive and restore endpoints are also present.

The first slice intentionally does not include verified-email sending, account invitation
acceptance, password reset delivery, or parent-link verification APIs. The API therefore
fails closed when Parent/Student role assignment lacks a verified, consented relationship.
These workflows must be completed before tenant account provisioning is production-ready.

## Backend development and tests

```sh
cd services/api
python3 -m venv .venv
.venv/bin/pip install -e '.[dev]'
.venv/bin/pytest
.venv/bin/ruff check app alembic tests
```

Migrations are managed only by FastAPI/Alembic:

```sh
cd services/api
alembic upgrade head
alembic check
```

## Web development

```sh
cd apps/web
npm ci
npm run dev
npm run build
npm run lint
```
