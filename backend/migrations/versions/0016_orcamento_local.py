"""orçamento do disco local (ADR 0030, issue #175)

- `sessions.last_used_at`: quando a música foi aberta ou tocada por último (define "menos
  usada"). Nulo = nunca aberta; o `cloud_evict` usa `processed_at`/`created_at` no lugar;
- `sessions.pinned`: "Manter no PC";
- `setlists.keep_local`: "Deixar o repertório no PC".

O orçamento (`local_budget_bytes`) mora em `app_settings` (criada vazia na 0014): sem linha, vale
o padrão de 2 GiB.

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-08 20:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0016"
down_revision: str | Sequence[str] | None = "0015"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("sessions") as batch_op:
        batch_op.add_column(sa.Column("last_used_at", sa.DateTime(), nullable=True))
        batch_op.add_column(
            sa.Column("pinned", sa.Boolean(), server_default=sa.false(), nullable=False)
        )
    with op.batch_alter_table("setlists") as batch_op:
        batch_op.add_column(
            sa.Column("keep_local", sa.Boolean(), server_default=sa.false(), nullable=False)
        )


def downgrade() -> None:
    with op.batch_alter_table("setlists") as batch_op:
        batch_op.drop_column("keep_local")
    with op.batch_alter_table("sessions") as batch_op:
        batch_op.drop_column("pinned")
        batch_op.drop_column("last_used_at")
    # O job do orçamento não existe no esquema antigo.
    op.execute("DELETE FROM jobs WHERE kind = 'cloud_evict'")
