"""calibrações da Prática (issue #330, ADR 0040)

`practice_calibrations`: a constante de ida e volta de cada rodada, com o bruto dela. O celular
guarda o `id` e o cita em cada tentativa.

Revision ID: 0025
Revises: 0024
Create Date: 2026-12-22 21:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0025"
down_revision: str | Sequence[str] | None = "0024"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "practice_calibrations",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("output", sa.String(length=16), nullable=False),
        sa.Column("profile", sa.String(length=32), nullable=True),
        sa.Column("constant_ms", sa.Double(), nullable=False),
        sa.Column("spread_ms", sa.Double(), nullable=False),
        sa.Column("data", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_practice_calibrations")),
    )


def downgrade() -> None:
    op.drop_table("practice_calibrations")
