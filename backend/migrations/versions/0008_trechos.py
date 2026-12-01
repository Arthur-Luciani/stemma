"""session_sections: trechos da música com nome (ADR 0022)

Cria `session_sections`, transforma cada loop A–B salvo no mix num trecho "Loop salvo" e
remove `mix_states.loop_a_s`/`loop_b_s` (o loop passa a ser o trecho ativo na tela).

Revision ID: 0008
Revises: 0007
Create Date: 2026-11-30 18:00:00.000000

"""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0008"
down_revision: str | Sequence[str] | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Congelado aqui: a migration não importa o app, que muda depois.
_LEGACY_LOOP_NAME = "Loop salvo"
# O trecho mais curto que vale como loop (MIN_SECTION_S): loop salvo menor ganha esse tamanho.
_MIN_SECTION_S = 0.5


def upgrade() -> None:
    sections = op.create_table(
        "session_sections",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("session_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=40), nullable=False),
        sa.Column("start_s", sa.Double(), nullable=False),
        sa.Column("end_s", sa.Double(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(
            ["session_id"],
            ["sessions.id"],
            name=op.f("fk_session_sections_session_id_sessions"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_session_sections")),
    )
    with op.batch_alter_table("session_sections", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_session_sections_session_id"), ["session_id"], unique=False
        )

    mix_states = sa.table(
        "mix_states",
        sa.column("session_id", sa.Uuid()),
        sa.column("loop_a_s", sa.Double()),
        sa.column("loop_b_s", sa.Double()),
    )
    loops = op.get_bind().execute(
        sa.select(mix_states.c.session_id, mix_states.c.loop_a_s, mix_states.c.loop_b_s).where(
            mix_states.c.loop_a_s.is_not(None),
            mix_states.c.loop_b_s.is_not(None),
            mix_states.c.loop_a_s < mix_states.c.loop_b_s,
        )
    )
    now = datetime.now(UTC).replace(tzinfo=None)
    rows = [
        {
            "id": uuid.uuid4(),
            "session_id": session_id,
            "name": _LEGACY_LOOP_NAME,
            "start_s": a,
            # Um loop curto demais viraria um trecho que o app não deixa ajustar.
            "end_s": max(b, a + _MIN_SECTION_S),
            "created_at": now,
            "updated_at": now,
        }
        for session_id, a, b in loops
    ]
    if rows:
        op.bulk_insert(sections, rows)

    with op.batch_alter_table("mix_states", schema=None) as batch_op:
        batch_op.drop_column("loop_b_s")
        batch_op.drop_column("loop_a_s")


def downgrade() -> None:
    # Os trechos não voltam a ser loop: o loop salvo nunca dependeu deles.
    with op.batch_alter_table("mix_states", schema=None) as batch_op:
        batch_op.add_column(sa.Column("loop_a_s", sa.Double(), nullable=True))
        batch_op.add_column(sa.Column("loop_b_s", sa.Double(), nullable=True))

    with op.batch_alter_table("session_sections", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_session_sections_session_id"))
    op.drop_table("session_sections")
