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
   then recreate the services. For HTTPS domain access, see the section below.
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

The Compose file supports local development and the automated image deployment workflow.
Before production, configure trusted
proxy forwarding, provide verified-email delivery and recovery, designate tenant support
approvers, and complete the privacy/consent review. IP-based login throttling is disabled
unless both `TRUSTED_PROXY_CONFIGURED` and `TRUST_PROXY_CLIENT_IP` are enabled; only enable them when
the edge proxy replaces client-supplied `X-Forwarded-For` with a single validated address.
Audit IP values follow the same trusted chain; with either proxy flag or the shared token unset, new events leave the IP blank
instead of mislabeling the proxy address as the client. When Nginx is behind another proxy, configure
Nginx real-IP handling for only that upstream's known source CIDRs. Set `TRUSTED_PROXY_TOKEN` to a
random secret shared by Nginx and the web service; the BFF trusts forwarded IPs only when that token
arrives from Nginx. Direct access to port 3000 remains available but cannot spoof the trusted IP header.
With that trusted proxy enabled, the default IP threshold is 30 failures in 15 minutes;
per-account throttling is 10 failures in 15 minutes with a 15-minute temporary block.
These limits are configurable through the matching variables in `.env`.

## HTTPS proxy for `tutor.tuan.au` and `aitutor.tuan.au`

Compose includes an Nginx profile that serves both `tutor.tuan.au` and
`aitutor.tuan.au` on HTTPS port `443` and redirects HTTP port `80` to HTTPS. It proxies
requests to the Next.js web service. The certificate and private key are read from the
host's `/etc/letsencrypt` directory and must cover both hostnames.

1. Point the domain's DNS A record to the Docker host and allow inbound TCP ports `80`
   and `443` through the host and network firewalls.
2. Obtain a Let's Encrypt certificate on the Docker host. For the initial standalone
   issuance, port `80` must be free:

   ```sh
   sudo certbot certonly --standalone -d tutor.tuan.au -d aitutor.tuan.au
   ```

   The certificate must be available at
   `/etc/letsencrypt/live/tutor.tuan.au/fullchain.pem` and the private key at
   `/etc/letsencrypt/live/tutor.tuan.au/privkey.pem` before starting the Nginx profile.
3. Set these values in `.env`:

   ```dotenv
   PUBLIC_ORIGIN=https://tutor.tuan.au,https://aitutor.tuan.au
   COOKIE_SECURE=true
   TRUSTED_PROXY_CONFIGURED=true
   TRUSTED_PROXY_TOKEN=replace-with-a-random-secret
   TRUST_PROXY_CLIENT_IP=true
   ```

   Generate the token with `openssl rand -hex 32`. Nginx replaces `X-Forwarded-For` with the
   connected client address before forwarding traffic. These settings let the web proxy and API
   use that validated address.
4. Start the app with the HTTPS profile:

   ```sh
   docker compose --profile https up --build -d
   ```

   Open either `https://tutor.tuan.au` or `https://aitutor.tuan.au`. To automate deployments from GitHub Actions and switch
   renewals to zero-downtime Certbot `--webroot` mode (so Nginx reloads instead of stopping),
   follow [Automated Compose deployment](docs/deployment.md). The workflow publishes
   commit-tagged API and web images to GHCR and deploys over SSH; it does not upload `.env`
   or TLS keys. For the Admin backup and restore controls, install the encrypted host runner
   described in [Backup runner setup](docs/backup-runner-setup.md).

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
