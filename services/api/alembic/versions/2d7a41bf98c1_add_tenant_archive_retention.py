"""Add organization-specific account archive retention."""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "2d7a41bf98c1"
down_revision: str | None = "53a0c7d12f84"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "tenants",
        sa.Column("archive_retention_days", sa.Integer(), server_default="30", nullable=False),
    )
    op.create_check_constraint(
        "ck_tenants_archive_retention_days",
        "tenants",
        "archive_retention_days BETWEEN 1 AND 3650",
    )


def downgrade() -> None:
    op.drop_constraint("ck_tenants_archive_retention_days", "tenants", type_="check")
    op.drop_column("tenants", "archive_retention_days")
