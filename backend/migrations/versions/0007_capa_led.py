"""sessions: ícone da capa em LED (ADR 0021)

Adiciona `cover` (opcional). As sessões que já existem ficam sem capa até o
`python -m app.cli covers` (a thumb precisa ser baixada de novo; migration não usa rede).

Revision ID: 0007
Revises: 0006
Create Date: 2026-11-30 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0007"
down_revision: str | Sequence[str] | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("sessions") as batch_op:
        batch_op.add_column(sa.Column("cover", sa.Text(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("sessions") as batch_op:
        batch_op.drop_column("cover")
