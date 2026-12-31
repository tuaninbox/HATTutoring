"""Add first and last names to accounts.

Revision ID: 53a0c7d12f84
Revises: 7d4e8c2a910b
Create Date: 2026-12-31 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "53a0c7d12f84"
down_revision: str | None = "7d4e8c2a910b"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("first_name", sa.String(length=80), server_default="", nullable=False),
    )
    op.add_column(
        "users",
        sa.Column("last_name", sa.String(length=80), server_default="", nullable=False),
    )
    op.alter_column("users", "first_name", server_default=None)
    op.alter_column("users", "last_name", server_default=None)


def downgrade() -> None:
    op.drop_column("users", "last_name")
    op.drop_column("users", "first_name")
