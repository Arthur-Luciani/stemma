"""ajuste manual do Tempo 1 do clique (issue #228, ADR 0034)

- `sessions.downbeat_offset`: quantas batidas (0–3) o acento anda em relação à fase medida.
  Músicas de antes ficam em 0 (como detectado).

Revision ID: 0019
Revises: 0018
Create Date: 2026-12-12 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0019"
down_revision: str | Sequence[str] | None = "0018"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("sessions") as batch_op:
        batch_op.add_column(
            sa.Column("downbeat_offset", sa.Integer(), nullable=False, server_default="0")
        )


def downgrade() -> None:
    with op.batch_alter_table("sessions") as batch_op:
        batch_op.drop_column("downbeat_offset")
