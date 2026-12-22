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

from app.domain.practice.analysis import NoteLevel, note_level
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
    PortId,
)
from app.domain.rudiments import Hand, Rudiment


@dataclass(frozen=True, slots=True)
class AttemptSummary:
    """O que o histórico e o Seu treino leem de uma tentativa guardada."""

    id: uuid.UUID
    rudiment: int
    bpm: int
    input: PortId
    # Com timezone (o banco guarda em UTC).
    at: datetime
    clean: bool
    played_ms: float
    pct_in_time: float
    firmness_ms: float | None
    right_ms: float | None
    left_ms: float | None
    accents: int
    # `None` quando a porta não mediu a força.
    accents_strong: int | None
    strong_misplaced: int | None


def local_day(at: datetime, utc_offset: timedelta) -> date:
    """O dia da tentativa no aparelho (`utc_offset` = hora local menos UTC)."""
    return (at + utc_offset).date()


def clean_bpm(attempts: Sequence[AttemptSummary]) -> int | None:
    """O maior BPM entre as tentativas limpas."""
    return max((t.bpm for t in attempts if t.clean), default=None)


def clean_bpm_marks(attempts: Sequence[AttemptSummary]) -> set[uuid.UUID]:
    """As tentativas que subiram o BPM limpo do rudimento delas ("BPM limpo novo"), pela ordem
    em que foram tocadas: a primeira limpa conta."""
    best: dict[int, int] = {}
    out: set[uuid.UUID] = set()
    for t in sorted(attempts, key=lambda x: x.at):
        if t.clean and t.bpm > best.get(t.rudiment, 0):
            best[t.rudiment] = t.bpm
            out.add(t.id)
    return out


# ---------------------------------------------------------------------------- histórico

# Tempo, "Está ficando no clique?": com poucas tentativas, só se está firme; depois, se ficou
# mais firme, mais solto ou igual (firmeza das 3 primeiras contra a das 3 últimas).
TimingTrendCode = Literal["firm", "loose", "firmer", "looser", "same"]
# Mãos, "As mãos estão se igualando?": iguais (menos de 6 ms), se igualando ou a esquerda fora.
HandsTrendCode = Literal["same", "converging", "apart"]
# Dinâmica, "Os acentos estão saindo?", nas 3 últimas tentativas com força medida.
DynamicsTrendCode = Literal["no_accents", "not_measured", "ok", "missing"]


@dataclass(frozen=True, slots=True)
class TimingTrend:
    code: TimingTrendCode
    # "firm"/"loose": a firmeza média das últimas; "firmer"/"looser": quanto mudou; senão `None`.
    ms: float | None


@dataclass(frozen=True, slots=True)
class HandsTrend:
    code: HandsTrendCode
    # A diferença média entre as mãos nas 3 últimas, em ms (sem sinal).
    ms: float


@dataclass(frozen=True, slots=True)
class DynamicsTrend:
    code: DynamicsTrendCode
    # Em quantas das últimas faltou acento ou saiu forte a mais, e de quantas.
    missing: int = 0
    total: int = 0


@dataclass(frozen=True, slots=True)
class PositionTrend:
    """Uma nota da sequência nas últimas tentativas."""

    index: int
    hand: Hand
    accent: bool
    # A média dos desvios médios dela em cada tentativa; `None` se não bateu nenhuma vez.
    mean_deviation_ms: float | None
    level: NoteLevel
    # Em quantas tentativas ela passou de 9 ms em média.
    out: int


@dataclass(frozen=True, slots=True)
class NotesTrend:
    attempts: int
    positions: list[PositionTrend]
    # A nota que mais escapa, quando passa de 8 ms em média; `None` = nenhuma.
    escaping: int | None


@dataclass(frozen=True, slots=True)
class HistoryTrends:
    timing: TimingTrend | None
    hands: HandsTrend | None
    dynamics: DynamicsTrend
    notes: NotesTrend | None


def _mean(xs: Sequence[float]) -> float | None:
    return statistics.fmean(xs) if xs else None


def _r(x: float | None) -> float | None:
    return None if x is None else round(x, 1)


def _timing(attempts: Sequence[AttemptSummary]) -> TimingTrend | None:
    sd = [t.firmness_ms for t in attempts if t.firmness_ms is not None]
    if not sd:
        return None
    recent = statistics.fmean(sd[-TREND_ATTEMPTS:])
    if len(sd) < TREND_MIN_ATTEMPTS:
        return TimingTrend("firm" if recent <= FIRM_SD_MS else "loose", _r(recent))
    change = recent - statistics.fmean(sd[:TREND_ATTEMPTS])
    if change < -TREND_SAME_MS:
        return TimingTrend("firmer", _r(-change))
    if change > TREND_SAME_MS:
        return TimingTrend("looser", _r(change))
    return TimingTrend("same", None)


def _hands(attempts: Sequence[AttemptSummary]) -> HandsTrend | None:
    gap = [
        abs(t.left_ms - t.right_ms)
        for t in attempts
        if t.left_ms is not None and t.right_ms is not None
    ]
    if not gap:
        return None
    recent = statistics.fmean(gap[-TREND_ATTEMPTS:])
    early = statistics.fmean(gap[:TREND_ATTEMPTS])
    if recent < HANDS_SAME_MS:
        code: HandsTrendCode = "same"
    elif recent < early - TREND_SAME_MS:
        code = "converging"
    else:
        code = "apart"
    return HandsTrend(code, round(recent, 1))


def _dynamics(rudiment: Rudiment, attempts: Sequence[AttemptSummary]) -> DynamicsTrend:
    if not any(n.accent for n in rudiment.notes):
        return DynamicsTrend("no_accents")
    measured = [t for t in attempts if t.accents_strong is not None][-TREND_ATTEMPTS:]
    if not measured:
        return DynamicsTrend("not_measured")
    missing = sum((t.accents_strong or 0) < t.accents or bool(t.strong_misplaced) for t in measured)
    return DynamicsTrend("missing" if missing else "ok", missing=missing, total=len(measured))


def _notes(rudiment: Rudiment, deviations: Sequence[Sequence[float | None]]) -> NotesTrend | None:
    """`deviations`: das últimas tentativas, o desvio médio de cada nota da sequência."""
    if not deviations:
        return None
    positions: list[PositionTrend] = []
    for index, note in enumerate(rudiment.notes):
        values = [v for d in deviations if index < len(d) and (v := d[index]) is not None]
        m = _r(_mean(values))
        positions.append(
            PositionTrend(
                index=index,
                hand=note.hand,
                accent=note.accent,
                mean_deviation_ms=m,
                level=note_level(m),
                out=sum(abs(v) > NOTE_OUT_MS for v in values),
            )
        )
    candidates = [p for p in positions if p.mean_deviation_ms is not None]
    worst = max(candidates, key=lambda p: abs(p.mean_deviation_ms or 0.0), default=None)
    escaping = (
        worst.index
        if worst is not None and abs(worst.mean_deviation_ms or 0.0) >= WORST_NOTE_MS
        else None
    )
    return NotesTrend(attempts=len(deviations), positions=positions, escaping=escaping)


def history_trends(
    rudiment: Rudiment,
    attempts: Sequence[AttemptSummary],
    recent_deviations: Sequence[Sequence[float | None]],
) -> HistoryTrends:
    """As quatro perguntas do histórico. `attempts` na ordem em que foram tocadas;
    `recent_deviations` são os desvios médios por nota das últimas 5, da mais antiga à mais nova."""
    return HistoryTrends(
        timing=_timing(attempts),
        hands=_hands(attempts),
        dynamics=_dynamics(rudiment, attempts),
        notes=_notes(rudiment, recent_deviations[-NOTES_ATTEMPTS:]),
    )


# ---------------------------------------------------------------------------- Seu treino


@dataclass(frozen=True, slots=True)
class TrainingDay:
    day: date
    attempts: int


@dataclass(frozen=True, slots=True)
class Gain:
    """Quanto o BPM limpo subiu no mês, somando os rudimentos que subiram."""

    bpm: int
    rudiments: int
    # O primeiro dia do mês contado (hoje menos 30 dias).
    since: date


@dataclass(frozen=True, slots=True)
class PracticeSummary:
    today: date
    # A segunda-feira da primeira das 7 semanas do mapa.
    map_start: date
    # Só os dias com tentativa, dentro do mapa.
    days: list[TrainingDay]
    days_this_week: int
    gain: Gain
    played_ms_map: float
    played_ms_week: float
    attempts_in_month: int
    clean_in_month: int
    rudiments_played: int
    # Do último tocado ao primeiro.
    recent_rudiments: list[int] = field(default_factory=list)


def month_gain(
    attempts: Sequence[AttemptSummary], since: date, utc_offset: timedelta
) -> tuple[int, int]:
    """Para cada rudimento, o BPM limpo de hoje menos o maior de antes de `since` (ou, sem limpa
    antes, a primeira limpa depois); soma os ganhos positivos. Devolve a soma e quantos subiram."""
    by_rudiment: dict[int, list[AttemptSummary]] = {}
    for t in sorted(attempts, key=lambda x: x.at):
        by_rudiment.setdefault(t.rudiment, []).append(t)
    total = improved = 0
    for own in by_rudiment.values():
        now = clean_bpm(own)
        if now is None:
            continue
        before = [t.bpm for t in own if t.clean and local_day(t.at, utc_offset) < since]
        after = (t.bpm for t in own if t.clean and local_day(t.at, utc_offset) >= since)
        first = next(after, None)
        base = max(before) if before else first if first is not None else now
        if now > base:
            total += now - base
            improved += 1
    return total, improved


def summarize(
    attempts: Sequence[AttemptSummary], now: datetime, utc_offset: timedelta
) -> PracticeSummary:
    """Os números do Seu treino, no dia do aparelho."""
    today = local_day(now, utc_offset)
    monday = today - timedelta(days=today.weekday())
    start = monday - timedelta(weeks=CALENDAR_WEEKS - 1)
    since = today - timedelta(days=MONTH_DAYS)

    per_day: dict[date, int] = {}
    played_map = played_week = 0.0
    in_month = clean_count = 0
    last_played: dict[int, datetime] = {}
    for t in attempts:
        day = local_day(t.at, utc_offset)
        if start <= day <= today:
            per_day[day] = per_day.get(day, 0) + 1
            played_map += t.played_ms
            if day >= monday:
                played_week += t.played_ms
        if since <= day <= today:
            in_month += 1
            clean_count += t.clean
        if t.rudiment not in last_played or t.at > last_played[t.rudiment]:
            last_played[t.rudiment] = t.at

    total, improved = month_gain(attempts, since, utc_offset)
    return PracticeSummary(
        today=today,
        map_start=start,
        days=[TrainingDay(d, n) for d, n in sorted(per_day.items())],
        days_this_week=sum(1 for d in per_day if d >= monday),
        gain=Gain(bpm=total, rudiments=improved, since=since),
        played_ms_map=round(played_map, 1),
        played_ms_week=round(played_week, 1),
        attempts_in_month=in_month,
        clean_in_month=clean_count,
        rudiments_played=len(last_played),
        recent_rudiments=sorted(last_played, key=lambda n: last_played[n], reverse=True),
    )
