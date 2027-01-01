"""Add tenant-scoped generated question banks.

Revision ID: b2c3d4e5f6a7
Revises: a1b2c3d4e5f6
Create Date: 2027-01-01 00:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "b2c3d4e5f6a7"
down_revision: str | None = "a1b2c3d4e5f6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "question_sets",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("created_by_user_id", sa.Uuid(), nullable=True),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("subject", sa.String(length=32), nullable=False),
        sa.Column("topic", sa.String(length=120), nullable=False),
        sa.Column("subtopic", sa.String(length=120), nullable=False),
        sa.Column("learning_objective", sa.String(length=500), nullable=False),
        sa.Column("year_levels", sa.JSON(), nullable=False),
        sa.Column("difficulty_level", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("schema_version", sa.String(length=32), nullable=False),
        sa.Column("provider_model", sa.String(length=120), nullable=False),
        sa.Column("provider_response_id", sa.String(length=120), nullable=True),
        sa.Column("generation_duration_ms", sa.Integer(), nullable=False),
        sa.Column("input_tokens", sa.Integer(), nullable=True),
        sa.Column("output_tokens", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("difficulty_level BETWEEN 1 AND 5", name="ck_question_sets_difficulty"),
        sa.CheckConstraint("subject IN ('math', 'english', 'science', 'chemistry', 'physics')", name="ck_question_sets_subject"),
        sa.CheckConstraint("status IN ('draft', 'published', 'archived')", name="ck_question_sets_status"),
        sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_question_sets_id_tenant"),
    )
    op.create_index("ix_question_sets_tenant_created", "question_sets", ["tenant_id", "created_at"])
    op.create_table(
        "questions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("question_set_id", sa.Uuid(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("question_text", sa.Text(), nullable=False),
        sa.Column("answer_type", sa.String(length=24), nullable=False),
        sa.Column("choices", sa.JSON(), nullable=False),
        sa.Column("answer_key", sa.Text(), nullable=False),
        sa.Column("explanation", sa.Text(), nullable=False),
        sa.Column("year_levels", sa.JSON(), nullable=False),
        sa.Column("difficulty_level", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "answer_type IN ('multiple_choice', 'short_text', 'numeric', 'true_false')",
            name="ck_questions_answer_type",
        ),
        sa.CheckConstraint("difficulty_level BETWEEN 1 AND 5", name="ck_questions_difficulty"),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["question_set_id", "tenant_id"],
            ["question_sets.id", "question_sets.tenant_id"],
            ondelete="CASCADE",
            name="fk_questions_set_tenant",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("question_set_id", "position", name="uq_questions_set_position"),
    )
    op.create_index("ix_questions_tenant_set", "questions", ["tenant_id", "question_set_id"])


def downgrade() -> None:
    op.drop_index("ix_questions_tenant_set", table_name="questions")
    op.drop_table("questions")
    op.drop_index("ix_question_sets_tenant_created", table_name="question_sets")
    op.drop_table("question_sets")
