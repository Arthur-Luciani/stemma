"""sessions: caminho do áudio original guardado (#153)

Adiciona `source_audio` (relativo ao STORAGE_ROOT). As sessões que já existiam ficam sem
original (nulo) e baixam de novo ao reprocessar.

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-07 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0013"
down_revision: str | Sequence[str] | None = "0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("sessions") as batch_op:
        batch_op.add_column(sa.Column("source_audio", sa.Text(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("sessions") as batch_op:
        batch_op.drop_column("source_audio")
