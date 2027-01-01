"""Add tenant-scoped learner permissions and persisted user preferences.

Revision ID: b4f8c1d2e6a0
Revises: 2d7a41bf98c1
Create Date: 2027-01-01 00:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "b4f8c1d2e6a0"
down_revision: str | None = "2d7a41bf98c1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("preferences", sa.JSON(), nullable=False, server_default=sa.text("'{}'")),
    )
    op.add_column(
        "tenant_memberships",
        sa.Column("copy_content_allowed", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "tenant_memberships",
        sa.Column("exercise_pdf_export_allowed", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.alter_column("users", "preferences", server_default=None)
    op.alter_column("tenant_memberships", "copy_content_allowed", server_default=None)
    op.alter_column("tenant_memberships", "exercise_pdf_export_allowed", server_default=None)


def downgrade() -> None:
    op.drop_column("tenant_memberships", "exercise_pdf_export_allowed")
    op.drop_column("tenant_memberships", "copy_content_allowed")
    op.drop_column("users", "preferences")
