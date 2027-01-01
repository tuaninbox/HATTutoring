"""Classify audit records and store safe semantic details.

Revision ID: a1b2c3d4e5f6
Revises: f1a2b3c4d5e6
Create Date: 2027-01-01 00:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a1b2c3d4e5f6"
down_revision: str | None = "f1a2b3c4d5e6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "audit_events",
        sa.Column("event_class", sa.String(length=24), nullable=False, server_default="activity"),
    )
    op.add_column("audit_events", sa.Column("details", sa.JSON(), nullable=True))
    op.execute(
        "UPDATE audit_events SET event_class = 'technical_request' "
        "WHERE action IN ('api_request', 'api_request_failed')"
    )
    op.create_check_constraint(
        "ck_audit_event_class", "audit_events", "event_class IN ('technical_request', 'activity')"
    )
def downgrade() -> None:
    op.drop_constraint("ck_audit_event_class", "audit_events", type_="check")
    op.drop_column("audit_events", "details")
    op.drop_column("audit_events", "event_class")
