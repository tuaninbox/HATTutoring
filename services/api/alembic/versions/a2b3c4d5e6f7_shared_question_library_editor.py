"""Add shared question library and platform Editor role support."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "a2b3c4d5e6f7"
down_revision: str | tuple[str, ...] | None = (
    "d9e0f1a2b3c4",
    "e6a1b2c3d4f5",
)
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_unique_constraint("uq_questions_id_tenant", "questions", ["id", "tenant_id"])
    op.create_table(
        "shared_questions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("source_tenant_id", sa.Uuid(), nullable=True),
        sa.Column("source_question_id", sa.Uuid(), nullable=True),
        sa.Column("created_by_user_id", sa.Uuid(), nullable=True),
        sa.Column("reviewed_by_user_id", sa.Uuid(), nullable=True),
        sa.Column("supersedes_id", sa.Uuid(), nullable=True),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("subject", sa.String(length=32), nullable=False),
        sa.Column("topic", sa.String(length=120), nullable=False),
        sa.Column("subtopic", sa.String(length=120), nullable=False),
        sa.Column("learning_objective", sa.String(length=500), nullable=False),
        sa.Column("question_text", sa.Text(), nullable=False),
        sa.Column("answer_type", sa.String(length=24), nullable=False),
        sa.Column("choices", sa.JSON(), nullable=False),
        sa.Column("answer_key", sa.Text(), nullable=False),
        sa.Column("explanation", sa.Text(), nullable=False),
        sa.Column("year_levels", sa.JSON(), nullable=False),
        sa.Column("difficulty_level", sa.Integer(), nullable=False),
        sa.Column("use_for_exercise", sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column("use_for_test", sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column("status", sa.String(length=16), server_default="draft", nullable=False),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("subject IN ('math', 'english', 'science', 'chemistry', 'physics')", name="ck_shared_questions_subject"),
        sa.CheckConstraint("answer_type IN ('multiple_choice', 'short_text', 'numeric', 'true_false')", name="ck_shared_questions_answer_type"),
        sa.CheckConstraint("difficulty_level BETWEEN 1 AND 5", name="ck_shared_questions_difficulty"),
        sa.CheckConstraint("use_for_exercise OR use_for_test", name="ck_shared_questions_has_use"),
        sa.CheckConstraint("status IN ('draft', 'published')", name="ck_shared_questions_status"),
        sa.CheckConstraint("version >= 1", name="ck_shared_questions_version"),
        sa.ForeignKeyConstraint(["source_question_id", "source_tenant_id"], ["questions.id", "questions.tenant_id"], ondelete="SET NULL", name="fk_shared_questions_source_question_tenant"),
        sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["reviewed_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["supersedes_id"], ["shared_questions.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("source_tenant_id", "source_question_id", name="uq_shared_questions_source"),
        sa.UniqueConstraint("supersedes_id", name="uq_shared_questions_single_successor"),
    )
    op.create_index("ix_shared_questions_status_subject", "shared_questions", ["status", "subject"])
    op.add_column("questions", sa.Column("source_shared_question_id", sa.Uuid(), nullable=True))
    op.create_foreign_key("fk_questions_source_shared_question", "questions", "shared_questions", ["source_shared_question_id"], ["id"], ondelete="SET NULL")
    op.create_unique_constraint("uq_questions_tenant_shared_source", "questions", ["tenant_id", "source_shared_question_id"])


def downgrade() -> None:
    op.drop_constraint("uq_questions_tenant_shared_source", "questions", type_="unique")
    op.drop_constraint("fk_questions_source_shared_question", "questions", type_="foreignkey")
    op.drop_column("questions", "source_shared_question_id")
    op.drop_index("ix_shared_questions_status_subject", table_name="shared_questions")
    op.drop_table("shared_questions")
    op.drop_constraint("uq_questions_id_tenant", "questions", type_="unique")
