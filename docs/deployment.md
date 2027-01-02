# Automated Compose deployment

This repository includes a GitHub Actions workflow that builds the API and web images, publishes commit-tagged images to GitHub Container Registry (GHCR), and deploys the selected commit to a Linux Docker Compose host over SSH. The workflow runs after pushes to `Phase-2-Account-Provisioning` and can also be started manually from that branch. It does not run for pull requests.

The server keeps its production `.env`, database volume, and TLS private key. GitHub Actions uploads `compose.yaml`, the app build-context source directories, and tracked `deploy/` files; Compose still starts the already-published image tags with building disabled. Certificate renewal runs independently on the host; an application deployment reloads nginx after its configuration and containers are updated.

## 1. Prepare the Linux server

Use a supported Docker Engine installation with the Docker Compose v2 plugin. Check the server architecture:

The API's Python logger emits one JSON object per line to container stdout, with timestamp, severity, service, environment, event, and allowlisted request fields. View it with `docker compose logs -f api`. Uvicorn access logs are disabled because their raw URL can include query strings; the API's `request_completed` record contains a query-free path. This Compose file does not set a service logging driver, so check the host's active driver with `docker info --format '{{.LoggingDriver}}'` and configure rotation/retention in the Docker daemon before production. These messages are operational diagnostics; application audit events are stored separately in PostgreSQL.

```sh
uname -m
docker version
docker compose version
```

The workflow currently builds `linux/amd64` images. If `uname -m` reports `aarch64` or another architecture, update both `--platform` values in `.github/workflows/deploy.yml` to match, or configure a multi-platform build.

Choose a deployment directory. The examples use `/opt/hattutoring`:

```sh
sudo install -d -o "$USER" -g "$USER" -m 0750 /opt/hattutoring
```

If the app already runs on this host, use its current Compose directory so the existing PostgreSQL volume is retained. Do not create a second directory and accidentally start a new empty database.

Create `/opt/hattutoring/.env` from `.env.example` and set production values, including a strong database password, matching `DATABASE_URL`, a random `APP_SECRET_KEY`, and:

```dotenv
APP_ENV=production
PUBLIC_ORIGIN=https://tutor.tuan.au,https://aitutor.tuan.au
COOKIE_SECURE=true
TRUSTED_PROXY_CONFIGURED=true
TRUSTED_PROXY_TOKEN=replace-with-a-random-secret
TRUST_PROXY_CLIENT_IP=true
OPENAI_API_KEY=replace-with-a-server-side-OpenAI-key
OPENAI_MODEL=gpt-6.3-astra
OPENAI_TIMEOUT_SECONDS=60
```

Generate the shared proxy token with `openssl rand -hex 32`. Keep `OPENAI_API_KEY` in the server-side `.env`; never put it in the web app, browser, or repository. Question generation returns a configuration error until a valid key is set. The model can be changed with `OPENAI_MODEL`. The audit page uses the validated client address forwarded by Nginx only when the BFF receives this token from the configured proxy. Direct requests to the web service on port 3000 continue to work, but do not get to supply a trusted address. If the token or either proxy setting is unset, new audit events leave the IP blank instead of recording a proxy address. If Nginx is behind another proxy or load balancer, configure Nginx real-IP handling with only that upstream's trusted source CIDRs, then keep Nginx forwarding the resolved `$remote_addr`. Recreate the app containers after changing these settings; older audit rows keep the address recorded at the time.

Keep `.env` on the server and set its permissions:

```sh
chmod 600 /opt/hattutoring/.env
```

The certificate and key must already exist at `/etc/letsencrypt/live/tutor.tuan.au/fullchain.pem` and `/etc/letsencrypt/live/tutor.tuan.au/privkey.pem`, and the certificate must include both `tutor.tuan.au` and `aitutor.tuan.au` as DNS names. The ACME webroot directory `/var/www/certbot` should exist on the host (`sudo install -d -m 0755 /var/www/certbot`). The nginx service mounts both directories read-only. See the HTTPS certificate section in `README.md` if Certbot is not configured yet.

## 2. Configure GHCR access on the server

The workflow publishes these images:

- `ghcr.io/tuaninbox/hattutoring-api:<commit-sha>`
- `ghcr.io/tuaninbox/hattutoring-web:<commit-sha>`

After the first successful image publish, choose the package visibility in GitHub. Public packages can be pulled without credentials. For private packages, create a fine-scoped read-only package credential and log in on the server as the deployment user:

```sh
docker login ghcr.io --username tuaninbox
```

Enter the token at the password prompt. Do not put it in `.env`, shell history, or the repository. Docker stores registry credentials under the deployment user's Docker configuration; keep that directory private. This credential only needs package read access. The GitHub workflow uses its job-scoped `GITHUB_TOKEN` to publish images.

If you created either package before enabling this workflow, verify that the repository's Actions `GITHUB_TOKEN` has write access to that package. The workflow already requests `packages: write` for its build job.

## 3. Configure SSH deployment access

Create a dedicated SSH key on a trusted administrator machine and add only its public key to the server deployment user's `~/.ssh/authorized_keys`:

```sh
ssh-keygen -t ed25519 -f hattutoring-github-deploy -C hattutoring-github-actions
```

The deployment user needs write access to the deployment directory and Docker access to run Compose. Membership in the `docker` group grants root-equivalent control of the host, so protect this key and allow deployments only from the trusted branch. Do not run deployment jobs for pull requests or untrusted branches.

Collect the server host key on a trusted network and verify its fingerprint against the server before using it. The value placed in `DEPLOY_KNOWN_HOSTS` must be a `known_hosts` line for the exact hostname and port (for a non-default port, use `[hostname]:port`). Do not have the workflow trust an unverified `ssh-keyscan` result at deployment time.

In repository **Settings → Secrets and variables → Actions → Secrets**, add:

| Secret | Value |
| --- | --- |
| `DEPLOY_HOST` | Public hostname or reachable address of the Linux server |
| `DEPLOY_PORT` | SSH port; optional if it is `22` |
| `DEPLOY_USER` | Dedicated deployment account name |
| `DEPLOY_PATH` | Absolute Compose directory, for example `/opt/hattutoring` |
| `DEPLOY_SSH_PRIVATE_KEY` | Full private key from `hattutoring-github-deploy` |
| `DEPLOY_KNOWN_HOSTS` | Verified `known_hosts` entry for the server |

GitHub-hosted runners must be able to reach the SSH endpoint. If the server is behind NAT or only reachable on a private network, provide a private network route such as a VPN; do not expose the Docker API. If inbound SSH is public, use key-only SSH authentication and firewall restrictions appropriate to your network.

Protect `Phase-2-Account-Provisioning` with branch rules so only reviewed commits can trigger production deployment. If the production branch changes, update the branch under both `push.branches` and the deploy job condition in `.github/workflows/deploy.yml`.

## 4. Run and verify a deployment

Push a commit to the configured branch, or open **Actions → Build and deploy AI Tutor → Run workflow** and select that branch. The workflow:

1. Builds the API and web images and pushes them with the commit SHA as the tag.
2. Copies Compose, app source/build-context files, and deployment scripts to the server without touching `.env`.
3. Pulls and starts the tagged images with the HTTPS nginx profile.
4. Waits for the API health check, validates the nginx config, and reloads nginx.

Check the deployed commit on the host:

```sh
cat /opt/hattutoring/.deployed-image-tag
docker compose --project-directory /opt/hattutoring --profile https ps
```

To roll back containers to a previously deployed commit, pass its 40-character SHA to the server script:

```sh
/opt/hattutoring/deploy/deploy-compose.sh <previous-commit-sha>
```

Database migrations run during API startup. A container rollback cannot reverse a database migration; make and verify a database backup before deployments that change schema.

## 5. Renew the Certbot certificate automatically without stopping nginx

The repository's nginx config serves `/.well-known/acme-challenge/` from `/var/www/certbot` (mounted read-only from the host), so Certbot can renew using `--webroot` while nginx stays running. Install Certbot on the Linux host using its supported Linux instructions and enable its systemd timer. The checked-in deploy hook reloads nginx only after a certificate is actually renewed. [Certbot renewal hooks](https://eff-certbot.readthedocs.io/en/stable/using.html#renewal)

On the server, create the webroot directory and switch an existing standalone certificate to webroot:

```sh
sudo install -d -m 0755 /var/www/certbot
sudo certbot certonly --webroot -w /var/www/certbot -d tutor.tuan.au -d aitutor.tuan.au
```

(If you previously installed the old stop/start hooks, remove them from `/etc/letsencrypt/renewal-hooks/pre/10-hattutoring-stop-nginx` and `/etc/letsencrypt/renewal-hooks/post/90-hattutoring-start-nginx`.)

Copy the reload deploy hook from the deployed directory into Certbot's `deploy` hook directory:

```sh
sudo install -d -m 0755 /etc/letsencrypt/renewal-hooks/deploy
sudo install -m 0755 /opt/hattutoring/deploy/certbot-deploy-reload.sh /etc/letsencrypt/renewal-hooks/deploy/10-hattutoring-reload-nginx
```

The script defaults to `/opt/hattutoring`. If the Compose directory differs, edit `deploy_dir` in the installed hook script to the actual directory. The Certbot service must run with permissions to control Docker. Check that the timer is active and test renewal:

```sh
systemctl list-timers --all | grep -i certbot
sudo certbot renew --dry-run
```

Certificate renewal remains host-owned and does not depend on GitHub Actions.

## 6. Configure encrypted database backup and restore

The web app queues Admin-only backup and restore operations. Install the host timer, age key, and mounted backup storage using [Backup runner setup](backup-runner-setup.md). The API and web containers do not need Docker access or the restore private key. Do not enable scheduled backups in the UI until the host runner and off-host storage are installed and verified.

## Manual setup checklist

- [ ] Linux host has Docker Engine and Compose v2.
- [ ] Production `.env` is present only on the host and has mode `0600`.
- [ ] Existing PostgreSQL volume is retained if this is an existing deployment.
- [ ] TLS certificate files exist at the configured nginx paths and `/var/www/certbot` exists on the host.
- [ ] Private GHCR packages have a host-side read-only pull credential, or package visibility is public.
- [ ] Deployment SSH account, key, verified host key, and repository secrets are configured.
- [ ] The workflow platform matches the server architecture.
- [ ] The deployment branch is protected and the workflow is enabled.
- [ ] Certbot's timer and deploy reload hook are installed and dry-run renewal succeeds.
- [ ] The encrypted host backup runner is enabled, backup storage is mounted, and a manual backup has succeeded.
