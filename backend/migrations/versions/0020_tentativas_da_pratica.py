"""tentativas da Prática (issue #295, ADR 0039)

- `practice_attempts`: rudimento, BPM, entrada, duração pedida e tocada, data, latência, batidas
  brutas em JSON, resultado e versão da análise.

Revision ID: 0020
Revises: 0019
Create Date: 2026-12-19 03:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0020"
down_revision: str | Sequence[str] | None = "0019"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "practice_attempts",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("rudiment", sa.Integer(), nullable=False),
        sa.Column("bpm", sa.Integer(), nullable=False),
        sa.Column("input", sa.String(length=16), nullable=False),
        sa.Column("bars_requested", sa.Integer(), nullable=False),
        sa.Column("bars_played", sa.Integer(), nullable=False),
        sa.Column("played_ms", sa.Double(), nullable=False),
        sa.Column("t0_ms", sa.Double(), nullable=False),
        sa.Column("latency_ms", sa.Double(), nullable=True),
        sa.Column("hits", sa.JSON(), nullable=False),
        sa.Column("result", sa.JSON(), nullable=False),
        sa.Column("clean", sa.Boolean(), nullable=False),
        sa.Column("analysis_version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_practice_attempts")),
    )
    op.create_index(
        "ix_practice_attempts_rudiment_created_at",
        "practice_attempts",
        ["rudiment", "created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_practice_attempts_rudiment_created_at", table_name="practice_attempts")
    op.drop_table("practice_attempts")
