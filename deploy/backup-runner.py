#!/usr/bin/env python3
"""Host-side encrypted PostgreSQL backup and restore job runner."""

from __future__ import annotations

import fcntl
import os
import re
import subprocess
import sys
import time
import uuid
from pathlib import Path


COMPOSE_FILE = Path(os.environ["COMPOSE_FILE"]).resolve()
COMPOSE_ENV_FILE = Path(os.environ["COMPOSE_ENV_FILE"]).resolve()
BACKUP_DIR = Path(os.environ["BACKUP_DIR"]).resolve()
AGE_RECIPIENT = os.environ["AGE_RECIPIENT"]
AGE_IDENTITY_FILE = Path(os.environ["AGE_IDENTITY_FILE"]).resolve()
POSTGRES_USER = os.environ["POSTGRES_USER"]
POSTGRES_DB = os.environ["POSTGRES_DB"]
BACKUP_REQUIRE_MOUNT = os.environ.get("BACKUP_REQUIRE_MOUNT", "true").lower() == "true"
LOCK_FILE = Path(os.environ.get("BACKUP_RUNNER_LOCK", "/run/lock/hattutoring-backup-runner.lock"))
UUID_PATTERN = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
ARTIFACT_PATTERN = re.compile(r"^hattutoring-[0-9a-f-]{36}\.sql\.age$")


def compose(*args: str, capture: bool = False, check: bool = True) -> subprocess.CompletedProcess[str]:
    command = [
        "docker", "compose", "--env-file", str(COMPOSE_ENV_FILE),
        "--project-directory", str(COMPOSE_FILE.parent), "-f", str(COMPOSE_FILE), *args,
    ]
    return subprocess.run(command, check=check, text=True, capture_output=capture)


def sql(query: str) -> str:
    result = compose(
        "exec", "-T", "db", "psql", "-X", "-A", "-t", "-F", "|",
        "-v", "ON_ERROR_STOP=1", "-U", POSTGRES_USER, "-d", POSTGRES_DB,
        "-c", query, capture=True,
    )
    return result.stdout.strip()


def require_uuid(value: str) -> str:
    if not UUID_PATTERN.fullmatch(value):
        raise ValueError("Invalid backup job identifier")
    return value


def create_backup(job_id: str, requested_by: str, message: str) -> None:
    require_uuid(job_id)
    requester_sql = f"'{require_uuid(requested_by)}'" if requested_by else "NULL"
    artifact_name = f"hattutoring-{job_id}.sql.age"
    final_path = BACKUP_DIR / artifact_name
    partial_path = BACKUP_DIR / f".{artifact_name}.partial"
    BACKUP_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(BACKUP_DIR, 0o700)
    sql(
        "INSERT INTO backup_jobs (id, kind, status, requested_by, artifact_name, message, requested_at, started_at) "
        f"VALUES ('{job_id}', 'backup', 'running', {requester_sql}, '{artifact_name}', '{message}', now(), now()) "
        "ON CONFLICT (id) DO UPDATE SET kind='backup', status='running', started_at=now()"
    )
    try:
        with partial_path.open("wb") as encrypted_output:
            dump_process = subprocess.Popen(
                [*compose_command(), "exec", "-T", "db", "pg_dumpall", "-U", POSTGRES_USER],
                stdout=subprocess.PIPE,
            )
            assert dump_process.stdout is not None
            age_process = subprocess.Popen(
                ["age", "-r", AGE_RECIPIENT], stdin=dump_process.stdout, stdout=encrypted_output
            )
            dump_process.stdout.close()
            age_code = age_process.wait()
            dump_code = dump_process.wait()
            if age_code != 0 or dump_code != 0:
                raise RuntimeError("Database dump or backup encryption failed")
            encrypted_output.flush()
            os.fsync(encrypted_output.fileno())
        os.chmod(partial_path, 0o600)
        verify = subprocess.run(
            ["age", "-d", "-i", str(AGE_IDENTITY_FILE), str(partial_path)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )
        if verify.returncode != 0 or partial_path.stat().st_size == 0:
            raise RuntimeError("Encrypted backup verification failed")
        os.replace(partial_path, final_path)
        os.chmod(final_path, 0o600)
        size_bytes = final_path.stat().st_size
        sql(
            f"UPDATE backup_jobs SET status='succeeded', artifact_name='{artifact_name}', "
            f"size_bytes={size_bytes}, message='{message}', completed_at=now() WHERE id='{job_id}'"
        )
        sql(
            "INSERT INTO audit_events (id, actor_user_id, action, resource_type, resource_id, outcome, reason, created_at) "
            f"VALUES ('{uuid.uuid4()}', {requester_sql}, 'backup_completed', 'backup_job', '{job_id}', 'success', 'Encrypted database backup verified.', now())"
        )
    except Exception:
        partial_path.unlink(missing_ok=True)
        final_path.unlink(missing_ok=True)
        sql(f"UPDATE backup_jobs SET status='failed', message='Backup failed; see host service log.', completed_at=now() WHERE id='{job_id}'")
        sql(
            "INSERT INTO audit_events (id, actor_user_id, action, resource_type, resource_id, outcome, reason, created_at) "
            f"VALUES ('{uuid.uuid4()}', {requester_sql}, 'backup_failed', 'backup_job', '{job_id}', 'failure', 'See protected host service log.', now())"
        )
        raise


def compose_command() -> list[str]:
    return [
        "docker", "compose", "--env-file", str(COMPOSE_ENV_FILE),
        "--project-directory", str(COMPOSE_FILE.parent), "-f", str(COMPOSE_FILE),
    ]


def schedule_due_backup() -> None:
    requester = sql(
        "UPDATE backup_schedules SET next_backup_at=now() + interval_hours * interval '1 hour', updated_at=now() "
        "WHERE id=1 AND enabled=true AND next_backup_at <= now() RETURNING coalesce(updated_by::text, '')"
    )
    if not requester:
        return
    job_id = str(uuid.uuid4())
    requester_sql = f"'{require_uuid(requester)}'" if requester else "NULL"
    sql(
        "INSERT INTO backup_jobs (id, kind, status, requested_by, message, requested_at) "
        f"VALUES ('{job_id}', 'backup', 'queued', {requester_sql}, 'Scheduled backup queued.', now())"
    )
    sql(
        "INSERT INTO audit_events (id, actor_user_id, action, resource_type, resource_id, outcome, reason, created_at) "
        f"VALUES ('{uuid.uuid4()}', {requester_sql}, 'backup_scheduled', 'backup_job', '{job_id}', 'success', 'Scheduled backup became due.', now())"
    )


def claim_next_job() -> tuple[str, str, str, str] | None:
    row = sql(
        "WITH next_job AS (SELECT id FROM backup_jobs WHERE status='queued' ORDER BY requested_at, id "
        "FOR UPDATE SKIP LOCKED LIMIT 1) UPDATE backup_jobs SET status='running', started_at=now() "
        "WHERE id=(SELECT id FROM next_job) RETURNING id::text, kind, coalesce(source_backup_id::text, ''), coalesce(requested_by::text, '')"
    )
    if not row:
        return None
    fields = row.split("|")
    if len(fields) != 4:
        raise RuntimeError("Could not read queued backup operation")
    return require_uuid(fields[0]), fields[1], fields[2], fields[3]


def restore_backup(job_id: str, source_backup_id: str, requested_by: str) -> None:
    require_uuid(job_id)
    require_uuid(source_backup_id)
    source = sql(
        f"SELECT artifact_name FROM backup_jobs WHERE id='{source_backup_id}' AND kind='backup' AND status='succeeded'"
    )
    if not ARTIFACT_PATTERN.fullmatch(source):
        raise RuntimeError("Selected backup artifact is missing or invalid")
    source_path = (BACKUP_DIR / source).resolve()
    if source_path.parent != BACKUP_DIR or not source_path.is_file():
        raise RuntimeError("Selected backup artifact is unavailable")

    safety_id = str(uuid.uuid4())
    create_backup(safety_id, requested_by, "Automatic safety backup before restore.")
    services_stopped = False
    try:
        compose("stop", "web", "api")
        services_stopped = True
        decrypt = subprocess.Popen(
            ["age", "-d", "-i", str(AGE_IDENTITY_FILE), str(source_path)], stdout=subprocess.PIPE
        )
        assert decrypt.stdout is not None
        restore = subprocess.run(
            [*compose_command(), "exec", "-T", "db", "psql", "-X", "-v", "ON_ERROR_STOP=1", "-U", POSTGRES_USER, "-d", "postgres"],
            stdin=decrypt.stdout,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )
        decrypt.stdout.close()
        decrypt_code = decrypt.wait()
        if decrypt_code != 0 or restore.returncode != 0:
            raise RuntimeError("Database restore failed; see host service log")
    finally:
        if services_stopped:
            compose("up", "-d", "api", "web", check=False)

    for _ in range(120):
        try:
            compose("exec", "-T", "api", "python", "-c", "from urllib.request import urlopen; urlopen('http://127.0.0.1:8000/healthz', timeout=2)")
            break
        except subprocess.CalledProcessError:
            time.sleep(2)
    else:
        raise RuntimeError("Application did not become healthy after restore")

    # A restore replaces the audit/job tables with the selected snapshot. Recreate the
    # current job result and completion event after Alembic has brought the schema forward.
    requester_sql = f"'{require_uuid(requested_by)}'" if requested_by else "NULL"
    sql(
        "INSERT INTO backup_jobs (id, kind, status, requested_by, source_backup_id, message, requested_at, started_at, completed_at) "
        f"VALUES ('{job_id}', 'restore', 'succeeded', {requester_sql}, '{source_backup_id}', 'Restore completed and application health check passed.', now(), now(), now()) "
        "ON CONFLICT (id) DO UPDATE SET status='succeeded', completed_at=now(), message='Restore completed and application health check passed.'"
    )
    safety_artifact = f"hattutoring-{safety_id}.sql.age"
    safety_size = (BACKUP_DIR / safety_artifact).stat().st_size
    sql(
        "INSERT INTO backup_jobs (id, kind, status, requested_by, artifact_name, message, requested_at, started_at, completed_at, size_bytes) "
        f"VALUES ('{safety_id}', 'backup', 'succeeded', {requester_sql}, '{safety_artifact}', 'Automatic safety backup before restore.', now(), now(), now(), {safety_size}) "
        "ON CONFLICT (id) DO UPDATE SET status='succeeded', artifact_name=EXCLUDED.artifact_name, size_bytes=EXCLUDED.size_bytes"
    )
    event_id = str(uuid.uuid4())
    sql(
        "INSERT INTO audit_events (id, actor_user_id, action, resource_type, resource_id, outcome, reason, created_at) "
        f"VALUES ('{event_id}', {requester_sql}, 'backup_restore_completed', 'backup_job', '{job_id}', 'success', 'source_backup_id:{source_backup_id}', now())"
    )
    sql(
        "INSERT INTO audit_events (id, actor_user_id, action, resource_type, resource_id, outcome, reason, created_at) "
        f"VALUES ('{uuid.uuid4()}', {requester_sql}, 'backup_completed', 'backup_job', '{safety_id}', 'success', 'Automatic safety backup before restore.', now())"
    )


def expire_old_backups() -> None:
    retention = sql("SELECT retention_days FROM backup_schedules WHERE id=1") or "30"
    if not retention.isdigit() or not 1 <= int(retention) <= 3650:
        raise RuntimeError("Backup retention setting is invalid")
    cutoff = time.time() - int(retention) * 86400
    for artifact in BACKUP_DIR.glob("hattutoring-*.sql.age"):
        if artifact.is_file() and artifact.stat().st_mtime < cutoff:
            match = re.fullmatch(r"hattutoring-([0-9a-f-]{36})\.sql\.age", artifact.name)
            if match and UUID_PATTERN.fullmatch(match.group(1)):
                artifact.unlink()
                sql(f"UPDATE backup_jobs SET status='expired', artifact_name=NULL, message='Backup expired by retention policy.' WHERE id='{match.group(1)}' AND kind='backup' AND status='succeeded'")
                sql(
                    "INSERT INTO audit_events (id, action, resource_type, resource_id, outcome, reason, created_at) "
                    f"VALUES ('{uuid.uuid4()}', 'backup_expired', 'backup_job', '{match.group(1)}', 'success', 'Retention policy removed encrypted artifact.', now())"
                )


def main() -> int:
    if not AGE_RECIPIENT or not AGE_IDENTITY_FILE.is_file():
        raise RuntimeError("Configure the age recipient and private identity file first")
    if BACKUP_REQUIRE_MOUNT and subprocess.run(["mountpoint", "-q", str(BACKUP_DIR)], check=False).returncode != 0:
        raise RuntimeError("Encrypted backup storage is not mounted; refusing to write to local disk")
    LOCK_FILE.parent.mkdir(parents=True, exist_ok=True)
    with LOCK_FILE.open("w") as lock_handle:
        try:
            fcntl.flock(lock_handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return 0
        BACKUP_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
        schedule_due_backup()
        job = claim_next_job()
        if job:
            job_id, kind, source_backup_id, requested_by = job
            try:
                if kind == "backup":
                    create_backup(job_id, requested_by, "Backup completed.")
                elif kind == "restore":
                    restore_backup(job_id, source_backup_id, requested_by)
                else:
                    raise RuntimeError("Unsupported backup operation")
            except Exception as exc:
                print(f"Backup operation {job_id} failed: {exc}", file=sys.stderr)
                try:
                    sql(f"UPDATE backup_jobs SET status='failed', message='Operation failed; see host service log.', completed_at=now() WHERE id='{job_id}'")
                    if requested_by:
                        sql(
                            "INSERT INTO audit_events (id, actor_user_id, action, resource_type, resource_id, outcome, reason, created_at) "
                            f"VALUES ('{uuid.uuid4()}', '{require_uuid(requested_by)}', 'backup_operation_failed', 'backup_job', '{job_id}', 'failure', 'See protected host service log.', now())"
                        )
                except Exception as update_error:
                    print(f"Could not store operation failure: {update_error}", file=sys.stderr)
                return 1
        expire_old_backups()
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"Backup runner failed: {error}", file=sys.stderr)
        raise SystemExit(1)
