"""bruto das tentativas da Prática e a conta do ClockSync (issue #328, ADR 0040)

- `practice_attempt_raws`: a tentativa como o celular mandou, com o plano que ela tocou;
- `practice_attempts.clock_sync`: o que o ClockSync fez.

As tentativas de antes ficam como estão, sem bruto e com `clock_sync` vazio.

Revision ID: 0024
Revises: 0023
Create Date: 2026-12-22 20:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0024"
down_revision: str | Sequence[str] | None = "0023"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "practice_attempt_raws",
        sa.Column("attempt_id", sa.Uuid(), nullable=False),
        sa.Column("plan_id", sa.Uuid(), nullable=False),
        sa.Column("data", sa.JSON(), nullable=False),
        sa.ForeignKeyConstraint(
            ["attempt_id"],
            ["practice_attempts.id"],
            name=op.f("fk_practice_attempt_raws_attempt_id_practice_attempts"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["plan_id"],
            ["practice_plans.id"],
            name=op.f("fk_practice_attempt_raws_plan_id_practice_plans"),
        ),
        sa.PrimaryKeyConstraint("attempt_id", name=op.f("pk_practice_attempt_raws")),
    )
    with op.batch_alter_table("practice_attempts") as batch_op:
        batch_op.add_column(sa.Column("clock_sync", sa.JSON(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("practice_attempts") as batch_op:
        batch_op.drop_column("clock_sync")
    op.drop_table("practice_attempt_raws")
