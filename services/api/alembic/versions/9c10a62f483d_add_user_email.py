"""Add email fields to user accounts.

Revision ID: 9c10a62f483d
Revises: 2946f5f76369
Create Date: 2026-12-30 12:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "9c10a62f483d"
down_revision: str | None = "2946f5f76369"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("email", sa.String(length=254), nullable=True))
    op.add_column("users", sa.Column("email_normalized", sa.String(length=254), nullable=True))
    op.create_index("uq_users_email_normalized", "users", ["email_normalized"], unique=True)


def downgrade() -> None:
    op.drop_index("uq_users_email_normalized", table_name="users")
    op.drop_column("users", "email_normalized")
    op.drop_column("users", "email")
