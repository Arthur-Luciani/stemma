"""sessions: origem da capa, escolha manual, nº da capa gerada e busca do álbum (ADR 0025)

Adiciona `cover_source`, `cover_manual`, `cover_seed` e `cover_album`. As sessões que já têm
capa vieram da thumb (ADR 0021): ficam com `cover_source = 'thumb'`. Nenhuma buscou o álbum
ainda (`cover_album` nulo); o Trocar capa busca uma vez quando for aberto.

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-02 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0010"
down_revision: str | Sequence[str] | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("sessions") as batch_op:
        batch_op.add_column(sa.Column("cover_source", sa.String(length=16), nullable=True))
        batch_op.add_column(
            sa.Column("cover_manual", sa.Boolean(), server_default=sa.false(), nullable=False)
        )
        batch_op.add_column(sa.Column("cover_seed", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("cover_album", sa.JSON(), nullable=True))
    op.execute("UPDATE sessions SET cover_source = 'thumb' WHERE cover IS NOT NULL")


def downgrade() -> None:
    with op.batch_alter_table("sessions") as batch_op:
        batch_op.drop_column("cover_album")
        batch_op.drop_column("cover_seed")
        batch_op.drop_column("cover_manual")
        batch_op.drop_column("cover_source")
