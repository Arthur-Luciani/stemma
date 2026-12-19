"""O histórico de um rudimento e o Seu treino (#297; ADR 0039, "Critérios").

Tudo é calculado na hora, a partir das tentativas guardadas (sem tabela de agregados), e as
definições ficam só aqui: BPM limpo, BPM limpo novo, ganho no mês, tempo tocando, o mapa por dia e
as tendências do histórico (as 3 primeiras tentativas contra as 3 últimas). O dia de cada
tentativa é o do aparelho: quem chama passa a diferença do fuso dele para o UTC.
"""

import statistics
import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Literal

from app.domain.practice.analysis import NivelNota, nivel_nota
from app.domain.practice.constants import (
    CALENDAR_WEEKS,
    FIRM_SD_MS,
    HANDS_SAME_MS,
    MONTH_DAYS,
    NOTE_OUT_MS,
    NOTES_ATTEMPTS,
    TREND_ATTEMPTS,
    TREND_MIN_ATTEMPTS,
    TREND_SAME_MS,
    WORST_NOTE_MS,
    Entrada,
)
from app.domain.rudiments import Mao, Rudimento


@dataclass(frozen=True, slots=True)
class TentativaResumo:
    """O que o histórico e o Seu treino leem de uma tentativa guardada."""

    id: uuid.UUID
    rudimento: int
    bpm: int
    entrada: Entrada
    # Com timezone (o banco guarda em UTC).
    quando: datetime
    limpa: bool
    tocado_ms: float
    pct_no_tempo: float
    firmeza_ms: float | None
    direita_ms: float | None
    esquerda_ms: float | None
    acentos: int
    # `None` quando a porta não mediu a força.
    acentos_fortes: int | None
    fortes_fora: int | None


def dia_local(quando: datetime, fuso: timedelta) -> date:
    """O dia da tentativa no aparelho (`fuso` = hora local menos UTC)."""
    return (quando + fuso).date()


def bpm_limpo(tentativas: Sequence[TentativaResumo]) -> int | None:
    """O maior BPM entre as tentativas limpas."""
    return max((t.bpm for t in tentativas if t.limpa), default=None)


def marcas_de_limpo(tentativas: Sequence[TentativaResumo]) -> set[uuid.UUID]:
    """As tentativas que subiram o BPM limpo do rudimento delas ("BPM limpo novo"), pela ordem
    em que foram tocadas: a primeira limpa conta."""
    melhor: dict[int, int] = {}
    out: set[uuid.UUID] = set()
    for t in sorted(tentativas, key=lambda x: x.quando):
        if t.limpa and t.bpm > melhor.get(t.rudimento, 0):
            melhor[t.rudimento] = t.bpm
            out.add(t.id)
    return out


# ---------------------------------------------------------------------------- histórico

# Tempo, "Está ficando no clique?": com poucas tentativas, só se está firme; depois, se ficou
# mais firme, mais solto ou igual (firmeza das 3 primeiras contra a das 3 últimas).
CodigoTendTempo = Literal["firm", "loose", "firmer", "looser", "same"]
# Mãos, "As mãos estão se igualando?": iguais (menos de 6 ms), se igualando ou a esquerda fora.
CodigoTendMaos = Literal["same", "converging", "apart"]
# Dinâmica, "Os acentos estão saindo?", nas 3 últimas tentativas com força medida.
CodigoTendDinamica = Literal["no_accents", "not_measured", "ok", "missing"]


@dataclass(frozen=True, slots=True)
class TendTempo:
    codigo: CodigoTendTempo
    # "firm"/"loose": a firmeza média das últimas; "firmer"/"looser": quanto mudou; senão `None`.
    ms: float | None


@dataclass(frozen=True, slots=True)
class TendMaos:
    codigo: CodigoTendMaos
    # A diferença média entre as mãos nas 3 últimas, em ms (sem sinal).
    ms: float


@dataclass(frozen=True, slots=True)
class TendDinamica:
    codigo: CodigoTendDinamica
    # Em quantas das últimas faltou acento ou saiu forte a mais, e de quantas.
    faltou: int = 0
    de: int = 0


@dataclass(frozen=True, slots=True)
class TendPosicao:
    """Uma nota da sequência nas últimas tentativas."""

    indice: int
    mao: Mao
    acento: bool
    # A média dos desvios médios dela em cada tentativa; `None` se não bateu nenhuma vez.
    desvio_medio_ms: float | None
    nivel: NivelNota
    # Em quantas tentativas ela passou de 9 ms em média.
    fora: int


@dataclass(frozen=True, slots=True)
class TendNotas:
    tentativas: int
    posicoes: list[TendPosicao]
    # A nota que mais escapa, quando passa de 8 ms em média; `None` = nenhuma.
    escapa: int | None


@dataclass(frozen=True, slots=True)
class TendenciasDoHistorico:
    tempo: TendTempo | None
    maos: TendMaos | None
    dinamica: TendDinamica
    notas: TendNotas | None


def _media(xs: Sequence[float]) -> float | None:
    return statistics.fmean(xs) if xs else None


def _r(x: float | None) -> float | None:
    return None if x is None else round(x, 1)


def _tempo(tentativas: Sequence[TentativaResumo]) -> TendTempo | None:
    sd = [t.firmeza_ms for t in tentativas if t.firmeza_ms is not None]
    if not sd:
        return None
    fim = statistics.fmean(sd[-TREND_ATTEMPTS:])
    if len(sd) < TREND_MIN_ATTEMPTS:
        return TendTempo("firm" if fim <= FIRM_SD_MS else "loose", _r(fim))
    mudou = fim - statistics.fmean(sd[:TREND_ATTEMPTS])
    if mudou < -TREND_SAME_MS:
        return TendTempo("firmer", _r(-mudou))
    if mudou > TREND_SAME_MS:
        return TendTempo("looser", _r(mudou))
    return TendTempo("same", None)


def _maos(tentativas: Sequence[TentativaResumo]) -> TendMaos | None:
    gap = [
        abs(t.esquerda_ms - t.direita_ms)
        for t in tentativas
        if t.esquerda_ms is not None and t.direita_ms is not None
    ]
    if not gap:
        return None
    fim = statistics.fmean(gap[-TREND_ATTEMPTS:])
    comeco = statistics.fmean(gap[:TREND_ATTEMPTS])
    if fim < HANDS_SAME_MS:
        codigo: CodigoTendMaos = "same"
    elif fim < comeco - TREND_SAME_MS:
        codigo = "converging"
    else:
        codigo = "apart"
    return TendMaos(codigo, round(fim, 1))


def _dinamica(rudimento: Rudimento, tentativas: Sequence[TentativaResumo]) -> TendDinamica:
    if not any(n.acento for n in rudimento.notas):
        return TendDinamica("no_accents")
    medidas = [t for t in tentativas if t.acentos_fortes is not None][-TREND_ATTEMPTS:]
    if not medidas:
        return TendDinamica("not_measured")
    faltou = sum((t.acentos_fortes or 0) < t.acentos or bool(t.fortes_fora) for t in medidas)
    return TendDinamica("missing" if faltou else "ok", faltou=faltou, de=len(medidas))


def _notas(rudimento: Rudimento, desvios: Sequence[Sequence[float | None]]) -> TendNotas | None:
    """`desvios`: das últimas tentativas, o desvio médio de cada nota da sequência."""
    if not desvios:
        return None
    posicoes: list[TendPosicao] = []
    for indice, nota in enumerate(rudimento.notas):
        valores = [v for d in desvios if indice < len(d) and (v := d[indice]) is not None]
        m = _r(_media(valores))
        posicoes.append(
            TendPosicao(
                indice=indice,
                mao=nota.mao,
                acento=nota.acento,
                desvio_medio_ms=m,
                nivel=nivel_nota(m),
                fora=sum(abs(v) > NOTE_OUT_MS for v in valores),
            )
        )
    candidatas = [p for p in posicoes if p.desvio_medio_ms is not None]
    pior = max(candidatas, key=lambda p: abs(p.desvio_medio_ms or 0.0), default=None)
    escapa = (
        pior.indice
        if pior is not None and abs(pior.desvio_medio_ms or 0.0) >= WORST_NOTE_MS
        else None
    )
    return TendNotas(tentativas=len(desvios), posicoes=posicoes, escapa=escapa)


def tendencias(
    rudimento: Rudimento,
    tentativas: Sequence[TentativaResumo],
    desvios_ultimas: Sequence[Sequence[float | None]],
) -> TendenciasDoHistorico:
    """As quatro perguntas do histórico. `tentativas` na ordem em que foram tocadas;
    `desvios_ultimas` são os desvios médios por nota das últimas 5 (da mais antiga à mais nova)."""
    return TendenciasDoHistorico(
        tempo=_tempo(tentativas),
        maos=_maos(tentativas),
        dinamica=_dinamica(rudimento, tentativas),
        notas=_notas(rudimento, desvios_ultimas[-NOTES_ATTEMPTS:]),
    )


# ---------------------------------------------------------------------------- Seu treino


@dataclass(frozen=True, slots=True)
class DiaDeTreino:
    dia: date
    tentativas: int


@dataclass(frozen=True, slots=True)
class Ganho:
    """Quanto o BPM limpo subiu no mês, somando os rudimentos que subiram."""

    bpm: int
    rudimentos: int
    # O primeiro dia do mês contado (hoje menos 30 dias).
    desde: date


@dataclass(frozen=True, slots=True)
class ResumoDoTreino:
    hoje: date
    # A segunda-feira da primeira das 7 semanas do mapa.
    inicio_mapa: date
    # Só os dias com tentativa, dentro do mapa.
    dias: list[DiaDeTreino]
    dias_nesta_semana: int
    ganho: Ganho
    tocado_ms_mapa: float
    tocado_ms_semana: float
    tentativas_no_mes: int
    limpas_no_mes: int
    rudimentos_tocados: int
    # Do último tocado ao primeiro.
    rudimentos_recentes: list[int] = field(default_factory=list)


def ganho_no_mes(
    tentativas: Sequence[TentativaResumo], desde: date, fuso: timedelta
) -> tuple[int, int]:
    """Para cada rudimento, o BPM limpo de hoje menos o maior de antes de `desde` (ou, sem limpa
    antes, a primeira limpa depois); soma os ganhos positivos. Devolve a soma e quantos subiram."""
    por_rudimento: dict[int, list[TentativaResumo]] = {}
    for t in sorted(tentativas, key=lambda x: x.quando):
        por_rudimento.setdefault(t.rudimento, []).append(t)
    soma = subiram = 0
    for daqui in por_rudimento.values():
        agora = bpm_limpo(daqui)
        if agora is None:
            continue
        antes = [t.bpm for t in daqui if t.limpa and dia_local(t.quando, fuso) < desde]
        depois = (t.bpm for t in daqui if t.limpa and dia_local(t.quando, fuso) >= desde)
        primeira = next(depois, None)
        base = max(antes) if antes else primeira if primeira is not None else agora
        if agora > base:
            soma += agora - base
            subiram += 1
    return soma, subiram


def resumo(
    tentativas: Sequence[TentativaResumo], agora: datetime, fuso: timedelta
) -> ResumoDoTreino:
    """Os números do Seu treino, no dia do aparelho."""
    hoje = dia_local(agora, fuso)
    segunda = hoje - timedelta(days=hoje.weekday())
    inicio = segunda - timedelta(weeks=CALENDAR_WEEKS - 1)
    desde = hoje - timedelta(days=MONTH_DAYS)

    por_dia: dict[date, int] = {}
    tocado_mapa = tocado_semana = 0.0
    no_mes = limpas = 0
    ultima: dict[int, datetime] = {}
    for t in tentativas:
        dia = dia_local(t.quando, fuso)
        if inicio <= dia <= hoje:
            por_dia[dia] = por_dia.get(dia, 0) + 1
            tocado_mapa += t.tocado_ms
            if dia >= segunda:
                tocado_semana += t.tocado_ms
        if desde <= dia <= hoje:
            no_mes += 1
            limpas += t.limpa
        if t.rudimento not in ultima or t.quando > ultima[t.rudimento]:
            ultima[t.rudimento] = t.quando

    soma, subiram = ganho_no_mes(tentativas, desde, fuso)
    return ResumoDoTreino(
        hoje=hoje,
        inicio_mapa=inicio,
        dias=[DiaDeTreino(d, n) for d, n in sorted(por_dia.items())],
        dias_nesta_semana=sum(1 for d in por_dia if d >= segunda),
        ganho=Ganho(bpm=soma, rudimentos=subiram, desde=desde),
        tocado_ms_mapa=round(tocado_mapa, 1),
        tocado_ms_semana=round(tocado_semana, 1),
        tentativas_no_mes=no_mes,
        limpas_no_mes=limpas,
        rudimentos_tocados=len(ultima),
        rudimentos_recentes=sorted(ultima, key=lambda n: ultima[n], reverse=True),
    )
