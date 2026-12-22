"""sequências das tentativas da Prática, montadas no PC (issue #327, ADR 0040)

- `practice_plans`: o pedido (rudimento, BPM, compassos, saída e perfil da bateria) e a sequência
  como foi para o celular (sons e notas esperadas, em JSON).

Revision ID: 0023
Revises: 0022
Create Date: 2026-12-22 19:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0023"
down_revision: str | Sequence[str] | None = "0022"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "practice_plans",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("rudiment", sa.Integer(), nullable=False),
        sa.Column("bpm", sa.Integer(), nullable=False),
        sa.Column("bars", sa.Integer(), nullable=False),
        sa.Column("output", sa.String(length=16), nullable=False),
        sa.Column("profile", sa.String(length=32), nullable=True),
        sa.Column("slot_ms", sa.Double(), nullable=False),
        sa.Column("sounds", sa.JSON(), nullable=False),
        sa.Column("notes", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_practice_plans")),
    )


def downgrade() -> None:
    op.drop_table("practice_plans")
