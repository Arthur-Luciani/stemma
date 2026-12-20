"""saída do som da tentativa da Prática (adendo de 19/12 da ADR 0039)

- `practice_attempts.audio_output`: `speaker` (alto-falante do celular) ou `bluetooth`. Com
  `bluetooth`, a análise mede o tempo em volta do atraso do som calculado pelas batidas.
  Tentativas de antes ficam em `speaker` (como foram analisadas).

Revision ID: 0021
Revises: 0020
Create Date: 2026-12-19 18:40:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0021"
down_revision: str | Sequence[str] | None = "0020"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("practice_attempts") as batch_op:
        batch_op.add_column(
            sa.Column("audio_output", sa.String(16), nullable=False, server_default="speaker")
        )


def downgrade() -> None:
    with op.batch_alter_table("practice_attempts") as batch_op:
        batch_op.drop_column("audio_output")
