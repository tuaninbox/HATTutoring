"""Add per-account timezone preference.

Revision ID: 7d4e8c2a910b
Revises: 9c10a62f483d
Create Date: 2026-12-30 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "7d4e8c2a910b"
down_revision: str | None = "9c10a62f483d"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("timezone", sa.String(length=64), server_default="UTC", nullable=False),
    )


def downgrade() -> None:
    op.drop_column("users", "timezone")
