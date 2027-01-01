"""Add endpoint audit metadata and backup job tables.

Revision ID: f1a2b3c4d5e6
Revises: b4f8c1d2e6a0
Create Date: 2027-01-01 00:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "f1a2b3c4d5e6"
down_revision: str | None = "e6a1b2c3d4f5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("audit_events", sa.Column("request_id", sa.String(length=64), nullable=True))
    op.add_column("audit_events", sa.Column("request_method", sa.String(length=10), nullable=True))
    op.add_column("audit_events", sa.Column("request_path", sa.String(length=512), nullable=True))
    op.add_column("audit_events", sa.Column("referrer", sa.String(length=512), nullable=True))
    op.add_column("audit_events", sa.Column("client_ip", sa.String(length=45), nullable=True))
    op.add_column("audit_events", sa.Column("user_agent", sa.String(length=512), nullable=True))
    op.add_column("audit_events", sa.Column("status_code", sa.Integer(), nullable=True))
    op.add_column("audit_events", sa.Column("duration_ms", sa.Integer(), nullable=True))
    op.create_table(
        "backup_schedules",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("interval_hours", sa.Integer(), nullable=False),
        sa.Column("retention_days", sa.Integer(), nullable=False),
        sa.Column("next_backup_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_by", sa.Uuid(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("id = 1", name="ck_backup_schedule_singleton"),
        sa.CheckConstraint("interval_hours BETWEEN 6 AND 168", name="ck_backup_schedule_interval"),
        sa.CheckConstraint("retention_days BETWEEN 1 AND 3650", name="ck_backup_schedule_retention"),
        sa.ForeignKeyConstraint(["updated_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_table(
        "backup_jobs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("requested_by", sa.Uuid(), nullable=True),
        sa.Column("source_backup_id", sa.Uuid(), nullable=True),
        sa.Column("artifact_name", sa.String(length=128), nullable=True),
        sa.Column("message", sa.String(length=240), nullable=True),
        sa.Column("requested_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("size_bytes", sa.Integer(), nullable=True),
        sa.CheckConstraint("kind IN ('backup', 'restore')", name="ck_backup_job_kind"),
        sa.CheckConstraint("status IN ('queued', 'running', 'succeeded', 'failed', 'expired')", name="ck_backup_job_status"),
        sa.ForeignKeyConstraint(["requested_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_backup_jobs_status_requested", "backup_jobs", ["status", "requested_at"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_backup_jobs_status_requested", table_name="backup_jobs")
    op.drop_table("backup_jobs")
    op.drop_table("backup_schedules")
    op.drop_column("audit_events", "duration_ms")
    op.drop_column("audit_events", "status_code")
    op.drop_column("audit_events", "user_agent")
    op.drop_column("audit_events", "client_ip")
    op.drop_column("audit_events", "referrer")
    op.drop_column("audit_events", "request_path")
    op.drop_column("audit_events", "request_method")
    op.drop_column("audit_events", "request_id")
