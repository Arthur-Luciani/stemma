"""andamento da música (issue #212, ADR 0033)

- `sessions.bpm`: o BPM medido (ou informado) da música; nulo sem andamento;
- `sessions.bpm_status`: como veio (`high`, `medium`, `none`, `manual`). Nulo = a análise nunca
  rodou: as músicas de antes da #212 ficam assim e são medidas na primeira vez que o Treino abre.

Revision ID: 0017
Revises: 0016
Create Date: 2026-12-11 10:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0017"
down_revision: str | Sequence[str] | None = "0016"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("sessions") as batch_op:
        batch_op.add_column(sa.Column("bpm", sa.Double(), nullable=True))
        batch_op.add_column(sa.Column("bpm_status", sa.String(length=16), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("sessions") as batch_op:
        batch_op.drop_column("bpm_status")
        batch_op.drop_column("bpm")
