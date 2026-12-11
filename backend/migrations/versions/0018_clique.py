"""clique do Treino (issue #214, ADR 0034)

- `sessions.beats` / `sessions.has_beats`: as batidas reais da música (JSON) e se a análise já
  rodou (nulo = nunca; falso = rodou e não achou). Músicas de antes ficam nulas e são analisadas
  na primeira vez que o Treino abre;
- `mix_states.click` e `mix_presets.click`: volume e mudo do clique (JSON; nulo = o padrão).

Revision ID: 0018
Revises: 0017
Create Date: 2026-12-11 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0018"
down_revision: str | Sequence[str] | None = "0017"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("sessions") as batch_op:
        batch_op.add_column(sa.Column("beats", sa.JSON(), nullable=True))
        batch_op.add_column(sa.Column("has_beats", sa.Boolean(), nullable=True))
    with op.batch_alter_table("mix_states") as batch_op:
        batch_op.add_column(sa.Column("click", sa.JSON(), nullable=True))
    with op.batch_alter_table("mix_presets") as batch_op:
        batch_op.add_column(sa.Column("click", sa.JSON(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("mix_presets") as batch_op:
        batch_op.drop_column("click")
    with op.batch_alter_table("mix_states") as batch_op:
        batch_op.drop_column("click")
    with op.batch_alter_table("sessions") as batch_op:
        batch_op.drop_column("has_beats")
        batch_op.drop_column("beats")
