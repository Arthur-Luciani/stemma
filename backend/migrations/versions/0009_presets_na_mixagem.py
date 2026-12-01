"""mix_presets: "Na Mixagem", Original fixo e solo salvo (ADR 0023)

Cria `mixing_slot` (0 = o Original, 1 e 2 = os escolhidos), acha ou cria o Original, põe nos
lugares 1 e 2 os dois primeiros presets que estavam em "Mostrar no seletor", grava `solo: false`
em todo preset e apaga `visible`, `icon` e `color` (ADR 0019 substituída). Nenhum nome muda:
os de até 40 letras continuam como estão.

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-01 12:00:00.000000

"""

import uuid
from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0009"
down_revision: str | Sequence[str] | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Congelado aqui: a migration não importa o app, que muda depois.
_STEMS = ("vocals", "drums", "bass", "other")
_ORIGINAL = "Original"
_ORIGINAL_FALLBACK = "Original (100%)"
_PINNED = 2
# A marca de fábrica da 0006, devolvida no downgrade: (nome, ícone, cor).
_MARKS = (
    ("Original", "graphic_eq", None),
    ("Sem voz", "mic_off", "vocals"),
    ("Sem bateria", "volume_off", "drums"),
    ("Sem baixo", "volume_off", "bass"),
    ("Só voz", "mic", "vocals"),
)


def _presets(*extra: sa.Column[Any]) -> sa.TableClause:
    return sa.table(
        "mix_presets",
        sa.column("id", sa.Uuid()),
        sa.column("name", sa.String()),
        sa.column("position", sa.Integer()),
        sa.column("stems", sa.JSON()),
        *extra,
    )


def _level(stems: dict[str, Any], stem: str) -> dict[str, Any]:
    return {"volume": 100, "pan": 0, "mute": False, **(stems.get(stem) or {})}


def _neutral(stems: dict[str, Any]) -> bool:
    return all(
        (lv := _level(stems, s))["volume"] == 100 and lv["pan"] == 0 and not lv["mute"]
        for s in _STEMS
    )


def upgrade() -> None:
    with op.batch_alter_table("mix_presets", schema=None) as batch_op:
        batch_op.add_column(sa.Column("mixing_slot", sa.Integer(), nullable=True))
        batch_op.create_unique_constraint(op.f("uq_mix_presets_mixing_slot"), ["mixing_slot"])

    conn = op.get_bind()
    table = _presets(sa.column("visible", sa.Boolean()), sa.column("mixing_slot", sa.Integer()))
    rows = conn.execute(
        sa.select(
            table.c.id, table.c.name, table.c.position, table.c.visible, table.c.stems
        ).order_by(table.c.position, table.c.name)
    ).all()

    # O solo passa a ser salvo; os presets de antes não tinham nenhum.
    for row in rows:
        stems = {s: {**_level(row.stems or {}, s), "solo": False} for s in _STEMS}
        conn.execute(table.update().where(table.c.id == row.id).values(stems=stems))

    # O Original: o primeiro preset neutro (mesmo renomeado). Sem nenhum, nasce um no fim.
    original = next((r.id for r in rows if _neutral(r.stems or {})), None)
    if original is None:
        taken = {r.name.lower() for r in rows}
        name = _ORIGINAL
        n = 1
        while name.lower() in taken:
            # "Original (100%)", "Original (100%) 2"…: o nome é único.
            name = _ORIGINAL_FALLBACK if n == 1 else f"{_ORIGINAL_FALLBACK} {n}"
            n += 1
        original = uuid.uuid4()
        conn.execute(
            table.insert().values(
                id=original,
                name=name,
                position=max((r.position for r in rows), default=-1) + 1,
                visible=True,
                stems={s: {"volume": 100, "pan": 0, "mute": False, "solo": False} for s in _STEMS},
            )
        )
    conn.execute(table.update().where(table.c.id == original).values(mixing_slot=0))

    # Os lugares 1 e 2: os primeiros que estavam em "Mostrar no seletor".
    pinned = [r.id for r in rows if r.visible and r.id != original][:_PINNED]
    for slot, preset_id in enumerate(pinned, start=1):
        conn.execute(table.update().where(table.c.id == preset_id).values(mixing_slot=slot))

    with op.batch_alter_table("mix_presets", schema=None) as batch_op:
        batch_op.drop_column("visible")
        batch_op.drop_column("icon")
        batch_op.drop_column("color")


def downgrade() -> None:
    with op.batch_alter_table("mix_presets", schema=None) as batch_op:
        batch_op.add_column(sa.Column("visible", sa.Boolean(), server_default="1", nullable=False))
        batch_op.add_column(sa.Column("icon", sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column("color", sa.String(length=16), nullable=True))

    conn = op.get_bind()
    table = _presets(sa.column("visible", sa.Boolean()), sa.column("mixing_slot", sa.Integer()))
    # "Mostrar no seletor" volta só para quem estava na Mixagem: o seletor antigo mostra o mesmo.
    conn.execute(table.update().values(visible=table.c.mixing_slot.is_not(None)))
    for row in conn.execute(sa.select(table.c.id, table.c.stems)).all():
        stems = {
            s: {k: v for k, v in _level(row.stems or {}, s).items() if k != "solo"} for s in _STEMS
        }
        conn.execute(table.update().where(table.c.id == row.id).values(stems=stems))
    for name, icon, color in _MARKS:
        op.execute(
            sa.text(
                "UPDATE mix_presets SET icon = :icon, color = :color"
                " WHERE name = :name AND icon IS NULL AND color IS NULL"
            ).bindparams(name=name, icon=icon, color=color)
        )

    with op.batch_alter_table("mix_presets", schema=None) as batch_op:
        batch_op.drop_constraint(op.f("uq_mix_presets_mixing_slot"), type_="unique")
        batch_op.drop_column("mixing_slot")
