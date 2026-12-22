"""tentativas da Prática com nomes em inglês (issue #321, adendo de 22/12 da ADR 0039)

- `practice_attempts.input`: `microfone` vira `microphone`.
- `practice_attempts.hits` e `practice_attempts.result` (JSON): as chaves e os valores em português
  viram os nomes em inglês do glossário. Nenhum número muda, e `analysis_version` fica como está.

O mapa fica escrito aqui, sem importar nada do app: a migration vale para o formato de hoje mesmo
que os nomes mudem de novo. Chave que o mapa não conhece passa como está.

Revision ID: 0022
Revises: 0021
Create Date: 2026-12-22 15:00:00.000000

"""

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0022"
down_revision: str | Sequence[str] | None = "0021"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


class Rename:
    """O nome novo de uma chave e o que fazer com o que ela guarda: `keys` renomeia as chaves do
    objeto (ou dos objetos da lista) e `values` troca o próprio valor."""

    def __init__(
        self,
        to: str,
        keys: "dict[str, Rename] | None" = None,
        values: dict[str, str] | None = None,
    ) -> None:
        self.to = to
        self.keys = keys or {}
        self.values = values or {}


def _names(pairs: dict[str, str]) -> dict[str, Rename]:
    return {old: Rename(new) for old, new in pairs.items()}


INPUTS = {"microfone": "microphone"}
PIECES = {
    "bumbo": "kick",
    "caixa": "snare",
    "chimbal": "hihat",
    "ataque": "crash",
    "ataque2": "crash2",
    "conducao": "ride",
}
ZONES = {"pele": "head", "aro": "rim"}

HIT = {
    "forca": Rename("force"),
    "peca": Rename("piece", values=PIECES),
    "zona": Rename("zone", values=ZONES),
}

_HAND_RESULT = _names(
    {
        "notas": "notes",
        "batidas": "hits",
        "media_ms": "mean_ms",
        "firmeza_ms": "firmness_ms",
        "pct_no_tempo": "pct_in_time",
    }
)
_TOTALS = {
    **_names(
        {
            "notas": "notes",
            "batidas": "hits",
            "faltas": "missed",
            "no_tempo": "in_time",
            "pct_no_tempo": "pct_in_time",
            "media_ms": "mean_ms",
            "mediana_ms": "median_ms",
            "firmeza_ms": "firmness_ms",
            "quartos_ms": "quarters_ms",
            "aceleracao_ms": "drift_ms",
            "esquerda_menos_direita_ms": "left_minus_right_ms",
            "acentos": "accents",
            "acentos_fortes": "accents_strong",
            "fortes_fora": "strong_misplaced",
            "contraste": "contrast",
            "enfeites_pedidos": "graces_expected",
            "enfeites_achados": "graces_found",
            "enfeites_chapados": "graces_flat",
            "enfeite_medio_ms": "mean_grace_ms",
            "limpa": "clean",
            "criterio_pct": "criterion_pct",
            "criterio_ms": "criterion_ms",
            "limiar_forte": "strong_threshold",
        }
    ),
    "direita": Rename("right", keys=_HAND_RESULT),
    "esquerda": Rename("left", keys=_HAND_RESULT),
}
_POSITION = _names(
    {
        "indice": "index",
        "mao": "hand",
        "acento": "accent",
        "notas": "notes",
        "batidas": "hits",
        "faltas": "missed",
        "desvio_medio_ms": "mean_deviation_ms",
        "escaparam": "escaped",
        "forca_media": "mean_force",
        "forca_dp": "force_sd",
        "fortes": "strong",
    }
)
_BAR = _names(
    {
        "compasso": "bar",
        "notas": "notes",
        "no_tempo": "in_time",
        "pct_no_tempo": "pct_in_time",
        "tempo_ok": "time_ok",
        "forca_ok": "force_ok",
    }
)
_GRACE = _names(
    {
        "pedidos": "expected",
        "achados": "found",
        "distancia_ms": "distance_ms",
        "chapado": "flat",
    }
)
_NOTE = {
    **_names(
        {
            "compasso": "bar",
            "tempo": "beat",
            "indice": "index",
            "mao": "hand",
            "acento": "accent",
            "desvio_ms": "deviation_ms",
            "no_tempo": "in_time",
            "forca": "force",
            "forte": "strong",
        }
    ),
    "peca": Rename("piece", values=PIECES),
    "zona": Rename("zone", values=ZONES),
    "enfeite": Rename("grace", keys=_GRACE),
}
_FACTS = {
    "tempo": Rename(
        "timing",
        keys=_names(
            {
                "codigo": "code",
                "media_ms": "mean_ms",
                "firmeza_ms": "firmness_ms",
                "aceleracao_ms": "drift_ms",
                "lado": "side",
                "firmeza": "firmness",
                "fim": "ending",
            }
        ),
    ),
    "maos": Rename(
        "hands",
        keys={
            "escapa": Rename(
                "escaping",
                keys=_names(
                    {"indice": "index", "mao": "hand", "desvio_medio_ms": "mean_deviation_ms"}
                ),
            ),
            **_names(
                {
                    "esquerda_menos_direita_ms": "left_minus_right_ms",
                    "lados": "sides",
                    "niveis": "levels",
                }
            ),
        },
    ),
    "dinamica": Rename(
        "dynamics",
        keys=_names(
            {
                "codigo": "code",
                "acentos": "accents",
                "fracos": "weak",
                "fortes_fora": "strong_misplaced",
                "fracas": "soft",
            }
        ),
    ),
    "notas": Rename("notes", keys=_names({"compassos_com_erro": "bars_with_errors"})),
    "motivo": Rename(
        "reason",
        keys=_names(
            {
                "codigo": "code",
                "faltou_pct": "missing_pct",
                "porque": "cause",
                "indice": "index",
                "mao": "hand",
                "quantos": "count",
                "de": "total",
            }
        ),
    ),
}
RESULT = {
    "medido": Rename(
        "measured",
        keys={
            "tempo": Rename("time"),
            "forca": Rename("force", values={"medido": "measured", "estimado": "estimated"}),
            "onde_bateu": Rename("where_hit"),
        },
    ),
    "tentativa": Rename("totals", keys=_TOTALS),
    "posicoes": Rename("positions", keys=_POSITION),
    "compassos": Rename("bars", keys=_BAR),
    "notas": Rename("notes", keys=_NOTE),
    "extras": Rename("extras", keys=_names({"compasso": "bar", "forca": "force"})),
    "fatos": Rename("facts", keys=_FACTS),
    "som": Rename(
        "sound",
        keys=_names(
            {
                "saida": "output",
                "atraso_ms": "delay_ms",
                "atraso_min_ms": "delay_min_ms",
                "atraso_max_ms": "delay_max_ms",
                "casas": "slots",
            }
        ),
    ),
}


def rename(data: Any, keys: dict[str, Rename]) -> Any:
    """`data` com as chaves (e os valores) trocados pelo mapa; numa lista, em cada item."""
    if isinstance(data, list):
        return [rename(item, keys) for item in data]
    if not isinstance(data, dict):
        return data
    out: dict[str, Any] = {}
    for key, value in data.items():
        to = keys.get(key)
        if to is None:
            out[key] = value
        elif isinstance(value, str):
            out[to.to] = to.values.get(value, value)
        else:
            out[to.to] = rename(value, to.keys)
    return out


def inverse(keys: dict[str, Rename]) -> dict[str, Rename]:
    """O mapa de volta, para o downgrade."""
    return {
        r.to: Rename(old, keys=inverse(r.keys), values={new: v for v, new in r.values.items()})
        for old, r in keys.items()
    }


def _convert(inputs: dict[str, str], hit: dict[str, Rename], result: dict[str, Rename]) -> None:
    attempts = sa.table(
        "practice_attempts",
        # O id só identifica a linha: fica como o banco guarda, sem passar por `Uuid`.
        sa.column("id", sa.String()),
        sa.column("input", sa.String()),
        sa.column("hits", sa.JSON()),
        sa.column("result", sa.JSON()),
    )
    conn = op.get_bind()
    for row in conn.execute(sa.select(attempts)).all():
        conn.execute(
            sa.update(attempts)
            .where(attempts.c.id == row.id)
            .values(
                input=inputs.get(row.input, row.input),
                hits=rename(row.hits, hit),
                result=rename(row.result, result),
            )
        )


def upgrade() -> None:
    _convert(INPUTS, HIT, RESULT)


def downgrade() -> None:
    _convert({new: old for old, new in INPUTS.items()}, inverse(HIT), inverse(RESULT))
