"""Add exercise/test eligibility to questions.

Revision ID: d9e0f1a2b3c4
Revises: c7d8e9f0a1b2
Create Date: 2027-01-02
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "d9e0f1a2b3c4"
down_revision: str | None = "c7d8e9f0a1b2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("questions", sa.Column("use_for_exercise", sa.Boolean(), server_default=sa.true(), nullable=False))
    op.add_column("questions", sa.Column("use_for_test", sa.Boolean(), server_default=sa.true(), nullable=False))
    op.create_check_constraint("ck_questions_has_learning_use", "questions", "use_for_exercise OR use_for_test")


def downgrade() -> None:
    op.drop_constraint("ck_questions_has_learning_use", "questions", type_="check")
    op.drop_column("questions", "use_for_test")
    op.drop_column("questions", "use_for_exercise")
