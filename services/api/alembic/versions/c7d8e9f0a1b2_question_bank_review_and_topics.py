"""Add curriculum objectives and question review workflow.

Revision ID: c7d8e9f0a1b2
Revises: b2c3d4e5f6a7
Create Date: 2027-01-01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c7d8e9f0a1b2"
down_revision: str | None = "b2c3d4e5f6a7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("question_sets", sa.Column("source_prompt", sa.Text(), nullable=True))
    op.add_column("questions", sa.Column("status", sa.String(16), server_default="draft", nullable=False))
    op.add_column("questions", sa.Column("teacher_feedback", sa.Text(), nullable=True))
    op.add_column("questions", sa.Column("approved_by_user_id", sa.Uuid(), nullable=True))
    op.add_column("questions", sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True))
    op.create_foreign_key("fk_questions_approved_by_user", "questions", "users", ["approved_by_user_id"], ["id"], ondelete="SET NULL")
    op.create_check_constraint("ck_questions_status", "questions", "status IN ('draft', 'approved')")
    op.create_index("ix_questions_tenant_status", "questions", ["tenant_id", "status"])
    op.create_table(
        "curriculum_objectives",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("subject", sa.String(32), nullable=False),
        sa.Column("year_level", sa.Integer(), nullable=False),
        sa.Column("topic", sa.String(120), nullable=False),
        sa.Column("subtopic", sa.String(120), nullable=False),
        sa.Column("objective", sa.String(500), nullable=False),
        sa.Column("created_by_user_id", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("subject IN ('math', 'english', 'science', 'chemistry', 'physics')", name="ck_curriculum_objectives_subject"),
        sa.CheckConstraint("year_level BETWEEN 1 AND 12", name="ck_curriculum_objectives_year"),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("tenant_id", "subject", "year_level", "topic", "subtopic", "objective", name="uq_curriculum_objective"),
    )
    op.create_index("ix_curriculum_objectives_tenant_year", "curriculum_objectives", ["tenant_id", "year_level"])


def downgrade() -> None:
    op.drop_index("ix_curriculum_objectives_tenant_year", table_name="curriculum_objectives")
    op.drop_table("curriculum_objectives")
    op.drop_index("ix_questions_tenant_status", table_name="questions")
    op.drop_constraint("ck_questions_status", "questions", type_="check")
    op.drop_constraint("fk_questions_approved_by_user", "questions", type_="foreignkey")
    op.drop_column("questions", "approved_at")
    op.drop_column("questions", "approved_by_user_id")
    op.drop_column("questions", "teacher_feedback")
    op.drop_column("questions", "status")
    op.drop_column("question_sets", "source_prompt")
