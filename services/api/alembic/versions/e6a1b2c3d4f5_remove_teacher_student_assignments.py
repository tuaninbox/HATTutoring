"""Remove per-teacher student assignments.

Revision ID: e6a1b2c3d4f5
Revises: b4f8c1d2e6a0
Create Date: 2027-01-01 00:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "e6a1b2c3d4f5"
down_revision: str | None = "b4f8c1d2e6a0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_table("teacher_student_assignments")


def downgrade() -> None:
    op.create_table(
        "teacher_student_assignments",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("teacher_membership_id", sa.Uuid(), nullable=False),
        sa.Column("student_id", sa.Uuid(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(
            ["student_id", "tenant_id"],
            ["student_profiles.id", "student_profiles.tenant_id"],
            name="fk_teacher_assignment_student_tenant",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["teacher_membership_id", "tenant_id"],
            ["tenant_memberships.id", "tenant_memberships.tenant_id"],
            name="fk_teacher_assignment_membership_tenant",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "tenant_id", "teacher_membership_id", "student_id", name="uq_teacher_student_assignment"
        ),
    )
