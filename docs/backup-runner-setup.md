# Host backup runner setup

The web application queues backup and restore requests in PostgreSQL. A host-level systemd timer runs `deploy/backup-runner.py` once a minute, uses the Compose database container to make or restore a full PostgreSQL cluster dump (all databases and roles), and encrypts every dump with age. The API and web containers do not receive Docker socket access or backup decryption keys.

## 1. Prepare the host

Install Python 3, Docker Compose v2, and age. Create a dedicated service account and a mount point for off-host or separately managed backup storage:

```sh
sudo useradd --system --home /nonexistent --shell /usr/sbin/nologin hattutoring-backup
sudo usermod -aG docker hattutoring-backup
sudo install -d -o hattutoring-backup -g hattutoring-backup -m 0700 /srv/hattutoring-backups
sudo install -d -o root -g hattutoring-backup -m 0750 /etc/hattutoring
```

The `docker` group has root-equivalent host access. Keep the runner script and systemd units owned by root and writable only by deployment administrators. Mount a backup disk or remote filesystem directly at `/srv/hattutoring-backups`; the runner refuses to write if `BACKUP_REQUIRE_MOUNT=true` and that mount is absent.

## 2. Create the encryption key

Create the age identity on the host and keep its private key out of the repository, Compose environment, and app containers:

```sh
sudo age-keygen -o /etc/hattutoring/backup.agekey
sudo chown hattutoring-backup:hattutoring-backup /etc/hattutoring/backup.agekey
sudo chmod 0600 /etc/hattutoring/backup.agekey
sudo age-keygen -y /etc/hattutoring/backup.agekey
```

Copy the printed public `age1…` recipient into the runner environment file. Keep an offline copy of the private identity in the deployment's approved secrets store; encrypted backups cannot be restored without it.

## 3. Configure the runner

Copy `deploy/backup-runner.env.example` to `/etc/hattutoring/backup-runner.env`. Update the Compose paths, public age recipient, identity path, PostgreSQL user/database names, and backup mount. Set permissions:

```sh
sudo chown root:hattutoring-backup /etc/hattutoring/backup-runner.env
sudo chmod 0640 /etc/hattutoring/backup-runner.env
```

The runner account must be able to read the Compose env file because Compose needs it to render the database container configuration. If the deployment `.env` is mode `0600`, create a root-owned Docker-group-readable copy and point `COMPOSE_ENV_FILE` to it:

```sh
sudo install -o root -g docker -m 0640 /opt/hattutoring/.env /etc/hattutoring/compose.env
```

Keep both files private; a Docker-group account can already control containers on the host. Update the copy whenever the deployment environment changes.

Install the repository at the configured Compose path and install the service units:

```sh
sudo install -o root -g root -m 0755 deploy/backup-runner.py /opt/hattutoring/deploy/backup-runner.py
sudo install -o root -g root -m 0644 deploy/systemd/hattutoring-backup-runner.service /etc/systemd/system/
sudo install -o root -g root -m 0644 deploy/systemd/hattutoring-backup-runner.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now hattutoring-backup-runner.timer
```

The timer checks for scheduled work and queued UI requests every minute. Admins set the interval and retention in **Administration → Backup and restore**. Manual backups and restores are queued there as well. The runner writes an encrypted, verified PostgreSQL dump, updates its job status, and records completion/failure in the audit trail. Before a restore it creates a safety backup, stops the web and API containers, restores the selected artifact, restarts the app (which applies migrations), and checks API health.

## 4. Verify operations

First check the timer and service logs:

```sh
systemctl status hattutoring-backup-runner.timer
sudo systemctl start hattutoring-backup-runner.service
journalctl -u hattutoring-backup-runner.service -n 100 --no-pager
```

Then sign in as a Platform Admin, save a schedule, request a manual backup, and verify the job reaches **succeeded** in the UI. Perform a restore only in an approved maintenance window and verify account access, tenant boundaries, and the Audit page after the app returns.

## 5. Kubernetes migration

This runner is for the current Compose deployment. For Kubernetes, replace it with a restricted backup/restore Job or operator using a dedicated service account, encrypted persistent/object storage, and an explicit maintenance gate. Do not give the web/API Pods host Docker socket access.
