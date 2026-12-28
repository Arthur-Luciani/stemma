"""O resultado da tentativa em quatro níveis, do mais fino ao veredito (ADR 0039, "Análise no PC").

Quem avalia é o `PerformanceEvaluator` (ADR 0040), com as batidas já em ms desde o primeiro tempo:
o horário é corrigido antes, no `ClockSync`. Só entra o que foi medido: sem força, os campos de
força ficam `None` e só o tempo decide se a tentativa ficou limpa. Forte é a nota que se destaca
das outras da mesma tentativa (#359); pelo microfone, a que passa de um volume fixo. A mão é sempre
a que a sequência pede. As frases ficam no front: aqui saem fatos com código e números (os selos das
abas e o motivo de não ficar limpa).
"""

import bisect
import math
import statistics
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Literal

from app.domain.practice.align import Hit, Match, align_hits
from app.domain.practice.constants import (
    CENTER_MS,
    CLEAN_PCT,
    DRIFT_MS,
    ESCAPES_MS,
    FIRM_SD_MS,
    GRACE_FLAT_MS,
    GRACE_MAX_MS,
    HANDS_SAME_MS,
    LOOSE_SD_MS,
    MIN_PLAIN_HITS,
    ON_TIME_MS,
    REASON_NOTE_MS,
    REASON_TENDENCY_MS,
    SOFT_EVEN,
    SOFT_SOME,
    STRAY_STRONG_PCT,
    STRONG_FIXED,
    STRONG_RATIO,
    WORST_NOTE_MS,
)
from app.domain.practice.grid import ExpectedNote, expected_notes, slot_ms
from app.domain.rudiments import Hand, Rudiment

# ---------------------------------------------------------------------------- códigos

# O selo da aba Tempo ("Ficou no clique?").
TimingCode = Literal["on_click", "rushed_end", "dragged_end", "ahead", "behind", "loose"]
# O selo da aba Dinâmica ("Os acentos saíram?").
DynamicsCode = Literal["not_measured", "no_accents", "all", "weak", "extra_strong"]
ReasonCode = Literal["time", "weak_accents", "strong_misplaced"]
# Por que faltou porcentagem no tempo.
ReasonCause = Literal["missed", "rushed", "dragged", "ahead", "behind", "note", "spread"]
ForceMeasurement = Literal["measured", "estimated"]
# Os rótulos das abas do resultado (#296), na ordem em que o protótipo os diz.
# Tempo, "Em média": no clique (até 5 ms), adiantado ou atrasado.
SideCode = Literal["on_click", "ahead", "behind"]
# Tempo, "Batida a batida": firme (até ±10 ms), ainda solto (até ±15 ms) ou espalhado.
FirmnessCode = Literal["firm", "loose", "spread"]
# Tempo, "Do começo ao fim": não mudou, acelerou ou atrasou (8 ms ou mais).
EndingCode = Literal["same", "rushed", "dragged"]
# Mãos, "Direita e esquerda": iguais (menos de 6 ms) ou a esquerda depois/antes.
HandsSideCode = Literal["same", "left_late", "left_early"]
# Mãos, cada nota da sequência: ok, solta (mais de 8 ms de média) ou escapa (mais de 15 ms).
NoteLevel = Literal["ok", "loose", "escapes"]
# Dinâmica, as notas fracas: iguais, variam pouco ou variam muito.
SoftNotesCode = Literal["even", "some", "uneven"]

# ---------------------------------------------------------------------------- níveis


@dataclass(frozen=True, slots=True)
class GraceResult:
    expected: int
    found: int
    # Da primeira batida do enfeite até a principal, em ms; `None` sem enfeite achado.
    distance_ms: float | None
    # As duas caíram juntas (menos de 5 ms).
    flat: bool


@dataclass(frozen=True, slots=True)
class NoteResult:
    k: int
    bar: int
    beat: int
    index: int
    pos: int
    hand: Hand
    accent: bool
    # ms da batida menos o esperado (negativo = adiantada); `None` = falta.
    deviation_ms: float | None
    in_time: bool
    force: float | None
    strong: bool | None
    piece: str | None
    zone: str | None
    grace: GraceResult | None


@dataclass(frozen=True, slots=True)
class PositionResult:
    """Uma nota da sequência ("a 4ª, o L"), somada em todos os ciclos."""

    index: int
    pos: int
    hand: Hand
    accent: bool
    notes: int
    hits: int
    missed: int
    mean_deviation_ms: float | None
    # Batidas a mais de 25 ms do clique.
    escaped: int
    mean_force: float | None
    # Desvio padrão da força (o traço "quanto variou" da aba Dinâmica) e quantas saíram fortes;
    # `None` sem força medida.
    force_sd: float | None = None
    strong: int | None = None


@dataclass(frozen=True, slots=True)
class BarResult:
    bar: int
    notes: int
    in_time: int
    pct_in_time: float
    # Nenhuma nota a mais de 25 ms e nenhuma falta.
    time_ok: bool
    # Todos os acentos fortes e nenhuma forte fora do lugar, sem a folga da limpa; `None` sem força
    # julgada.
    force_ok: bool | None


@dataclass(frozen=True, slots=True)
class HandResult:
    notes: int
    hits: int
    mean_ms: float | None
    firmness_ms: float | None
    pct_in_time: float


@dataclass(frozen=True, slots=True)
class AttemptTotals:
    notes: int
    hits: int
    missed: int
    extras: int
    in_time: int
    pct_in_time: float
    # Tendência: média (o "Em média" do protótipo) e mediana dos desvios.
    mean_ms: float | None
    median_ms: float | None
    # Firmeza: desvio padrão dos desvios (±ms).
    firmness_ms: float | None
    # Desvio médio de cada quarto da tentativa, pela ordem das notas.
    quarters_ms: list[float | None]
    # Fim contra começo (último quarto menos o primeiro): negativo = acelerou.
    drift_ms: float | None
    right: HandResult
    left: HandResult
    # Esquerda menos direita: positivo = a esquerda chega depois.
    left_minus_right_ms: float | None
    accents: int
    accents_strong: int | None
    strong_misplaced: int | None
    # Força média dos acentos sobre a das outras notas.
    contrast: float | None
    graces_expected: int
    graces_found: int
    graces_flat: int
    mean_grace_ms: float | None
    clean: bool
    # O critério com que esta tentativa foi julgada (#296): a tela mostra "precisa 90%", a faixa
    # de ±25 ms e a linha do forte sem repetir as constantes.
    criterion_pct: int = CLEAN_PCT
    criterion_ms: float = ON_TIME_MS
    # A partir de que força a nota contou como forte nesta tentativa; pode passar de 1, quando as
    # notas sem acento já saíram fortes. `None` sem força julgada. As de antes da #296 não guardaram
    # o corte, que era o fixo.
    strong_threshold: float | None = STRONG_FIXED
    # Os acentos e as fortes fora do lugar ficaram dentro da folga da limpa. `None` sem força
    # julgada e nas tentativas de antes da versão 3, que não tinham folga.
    force_ok: bool | None = None


@dataclass(frozen=True, slots=True)
class ExtraHit:
    """Batida que não casou com nota nenhuma."""

    t_ms: float
    bar: int
    force: float | None


@dataclass(frozen=True, slots=True)
class Measured:
    time: bool
    # "medido" (MIDI), "estimado" (microfone, pelo volume) ou `None` (nenhuma força chegou).
    force: ForceMeasurement | None
    where_hit: bool


# ---------------------------------------------------------------------------- fatos


@dataclass(frozen=True, slots=True)
class TimingFact:
    code: TimingCode
    mean_ms: float | None
    firmness_ms: float | None
    drift_ms: float | None
    side: SideCode = "on_click"
    firmness: FirmnessCode = "firm"
    ending: EndingCode = "same"


@dataclass(frozen=True, slots=True)
class EscapingNote:
    index: int
    hand: Hand
    mean_deviation_ms: float


@dataclass(frozen=True, slots=True)
class HandsFact:
    # Nenhuma nota passa de 8 ms em média: `None`.
    escaping: EscapingNote | None
    left_minus_right_ms: float | None
    # `None` quando uma das mãos não bateu nenhuma vez.
    sides: HandsSideCode | None = None
    # Uma por nota da sequência, na ordem do ciclo.
    levels: list[NoteLevel] = field(default_factory=list)


@dataclass(frozen=True, slots=True)
class DynamicsFact:
    code: DynamicsCode
    accents: int
    weak: int
    strong_misplaced: int
    # Como variou a força das notas sem acento; `None` sem força medida ou sem nota fraca.
    soft: SoftNotesCode | None = None


@dataclass(frozen=True, slots=True)
class NotesFact:
    bars_with_errors: list[int]


@dataclass(frozen=True, slots=True)
class Reason:
    """Um motivo de não ficar limpa.

    - `time`: faltou `missing_pct` no tempo, porque (`cause`): `missed` (`count` faltas),
      `rushed`/`dragged` (`ms` do começo ao fim), `ahead`/`behind` (`ms` no geral), `note` (a nota
      `index`, mão `hand`, chega `ms` adiantada se negativo) ou `spread` (variou ±`ms`).
    - `weak_accents`: `count` de `total` acentos saíram fracos.
    - `strong_misplaced`: `count` notas fortes fora do lugar.
    """

    code: ReasonCode
    missing_pct: int | None = None
    cause: ReasonCause | None = None
    ms: float | None = None
    index: int | None = None
    hand: Hand | None = None
    count: int | None = None
    total: int | None = None


@dataclass(frozen=True, slots=True)
class Facts:
    timing: TimingFact
    hands: HandsFact
    dynamics: DynamicsFact
    notes: NotesFact
    reason: list[Reason] = field(default_factory=list)


@dataclass(frozen=True, slots=True)
class AttemptResult:
    measured: Measured
    totals: AttemptTotals
    positions: list[PositionResult]
    bars: list[BarResult]
    notes: list[NoteResult]
    extras: list[ExtraHit]
    facts: Facts


# ---------------------------------------------------------------------------- cálculo


class PerformanceEvaluator:
    """Confere tempo, mãos e acentos de uma tentativa (ADR 0040).

    Não sabe por onde o som saiu, nem de relógio, calibração ou bateria: toma o horário das batidas
    como certo. Um atraso que tenha sobrado aparece como a pessoa tocando atrasada.
    """

    def __init__(self, rudiment: Rudiment, bpm: float, bars: int, played_ms: float) -> None:
        self.rudiment = rudiment
        self.bpm = bpm
        # O que se espera de quem tocou até `played_ms`.
        self.expected = expected_notes(rudiment, bpm, bars, played_ms)

    def evaluate(self, hits: Sequence[Hit], force: ForceMeasurement = "measured") -> AttemptResult:
        """`hits` em ms desde o primeiro tempo, já corrigidas. `force` diz se a força delas foi
        medida ou estimada; sem força nenhuma, não conta."""
        expected = self.expected
        half_slot = slot_ms(self.rudiment, self.bpm) / 2
        # Fora da janela da tentativa (a contagem, o que chegou depois do fim) não conta nada.
        end = (expected[-1].t if expected else 0.0) + half_slot
        in_window = sorted(
            (b for b in hits if -half_slot - GRACE_MAX_MS <= b.t <= end), key=lambda b: b.t
        )
        matches = align_hits(expected, in_window, half_slot)

        used: set[int] = set()
        for c in matches:
            if c.main is not None:
                used.add(c.main)
            used.update(c.graces)
        _absorb_buzz(expected, matches, in_window, half_slot, used)

        threshold = _strong_threshold(expected, matches, in_window, force)
        force_measured = threshold is not None
        notes = [
            _note_result(e, c, in_window, threshold) for e, c in zip(expected, matches, strict=True)
        ]
        beat_ms = 60000.0 / self.bpm
        extras = [
            ExtraHit(
                t_ms=round(b.t, 1),
                bar=max(1, int(b.t / beat_ms // 4) + 1),
                force=b.force,
            )
            for i, b in enumerate(in_window)
            if i not in used
        ]
        totals = _totals(notes, len(extras), threshold)
        positions = _positions(self.rudiment, notes)
        bar_results = _bar_results(notes, force_measured)
        return AttemptResult(
            measured=Measured(
                time=True,
                force=force if force_measured else None,
                where_hit=any(n.piece is not None for n in notes),
            ),
            totals=totals,
            positions=positions,
            bars=bar_results,
            notes=notes,
            extras=extras,
            facts=_facts(self.rudiment, notes, totals, positions, bar_results, force_measured),
        )


def _strong_threshold(
    expected: list[ExpectedNote],
    matches: list[Match],
    hits: list[Hit],
    force: ForceMeasurement,
) -> float | None:
    """A partir de que força uma nota conta como forte nesta tentativa; `None` = não dá para julgar.

    Com a força medida, a referência é a mediana das notas que o rudimento não acentua: o acento é o
    que se destaca delas, e não quem bate com uma força absoluta (#359). A mediana aguenta algumas
    dessas notas saírem fortes. Num rudimento sem acento, a referência são todas as notas.
    """
    main = [
        (e, hits[c.main].force)
        for e, c in zip(expected, matches, strict=True)
        if c.main is not None
    ]
    if all(f is None for _, f in main):
        return None
    if force == "estimated":
        return STRONG_FIXED
    plain = [f for e, f in main if not e.accent and f is not None]
    if len(plain) < MIN_PLAIN_HITS:
        return None
    return round(STRONG_RATIO * statistics.median(plain), 3)


def _absorb_buzz(
    expected: list[ExpectedNote],
    matches: list[Match],
    hits: list[Hit],
    half_slot: float,
    used: set[int],
) -> None:
    """No rufo fechado conta a continuidade, não o número de batidas: os rebotes dentro da janela
    da nota não são batidas a mais."""
    ts = [b.t for b in hits]
    for e, c in zip(expected, matches, strict=True):
        if not e.buzz or c.main is None:
            continue
        i = bisect.bisect_left(ts, e.t - half_slot)
        while i < len(ts) and ts[i] <= e.t + half_slot:
            used.add(i)
            i += 1


def _note_result(e: ExpectedNote, c: Match, hits: list[Hit], threshold: float | None) -> NoteResult:
    grace = None
    if e.grace:
        if c.main is not None and c.graces:
            dist = hits[c.main].t - hits[c.graces[0]].t
            grace = GraceResult(
                expected=e.grace,
                found=len(c.graces),
                distance_ms=round(dist, 1),
                flat=dist < GRACE_FLAT_MS,
            )
        else:
            grace = GraceResult(expected=e.grace, found=0, distance_ms=None, flat=False)
    b = hits[c.main] if c.main is not None else None
    deviation = None if b is None else b.t - e.t
    force = b.force if b is not None else None
    strong: bool | None
    if threshold is None:
        strong = None
    elif b is None:
        strong = False
    else:
        strong = force is not None and force >= threshold
    return NoteResult(
        k=e.k,
        bar=e.bar,
        beat=e.beat,
        index=e.index,
        pos=e.pos,
        hand=e.hand,
        accent=e.accent,
        deviation_ms=None if deviation is None else round(deviation, 1),
        in_time=deviation is not None and abs(deviation) <= ON_TIME_MS,
        force=force,
        strong=strong,
        piece=b.piece if b is not None else None,
        zone=b.zone if b is not None else None,
        grace=grace,
    )


def _r(x: float | None, nd: int = 1) -> float | None:
    return None if x is None else round(x, nd)


def _mean(xs: list[float]) -> float | None:
    return statistics.fmean(xs) if xs else None


def _sd(xs: list[float]) -> float | None:
    return statistics.pstdev(xs) if xs else None


def _pct(n: int, total: int) -> float:
    return round(n / total * 100, 1) if total else 0.0


def _hand(notes: list[NoteResult], hand: Hand) -> HandResult:
    own = [n for n in notes if n.hand == hand]
    d = [n.deviation_ms for n in own if n.deviation_ms is not None]
    return HandResult(
        notes=len(own),
        hits=len(d),
        mean_ms=_r(_mean(d)),
        firmness_ms=_r(_sd(d)),
        pct_in_time=_pct(sum(n.in_time for n in own), len(own)),
    )


def _quarters(notes: list[NoteResult]) -> list[float | None]:
    groups: list[list[float]] = [[], [], [], []]
    total = len(notes)
    for i, n in enumerate(notes):
        if n.deviation_ms is not None:
            groups[min(3, i * 4 // total)].append(n.deviation_ms)
    return [_r(_mean(g)) for g in groups]


def round_pct(pct: float) -> int:
    """Como no protótipo (`Math.round`): meio para cima."""
    return math.floor(pct + 0.5)


def accents_ok(strong: int, accents: int) -> bool:
    """Saíram fortes acentos bastantes para a limpa: 90%, ou 15 de 16."""
    return strong * 100 >= accents * CLEAN_PCT


def stray_ok(misplaced: int, plain: int) -> bool:
    """As fortes fora do lugar cabem na folga da limpa: 10% das notas sem acento, ou 4 de 48."""
    return misplaced * 100 <= plain * STRAY_STRONG_PCT


def _totals(notes: list[NoteResult], extras: int, threshold: float | None) -> AttemptTotals:
    d = [n.deviation_ms for n in notes if n.deviation_ms is not None]
    in_time = sum(n.in_time for n in notes)
    pct = _pct(in_time, len(notes))
    quarters = _quarters(notes)
    q0, q3 = quarters[0], quarters[3]
    right, left = _hand(notes, "R"), _hand(notes, "L")
    accents = [n for n in notes if n.accent]
    others = [n for n in notes if not n.accent]
    strong: int | None = None
    misplaced: int | None = None
    contrast: float | None = None
    force_ok: bool | None = None
    if threshold is not None:
        strong = sum(bool(n.strong) for n in accents)
        misplaced = sum(bool(n.strong) for n in others)
        force_ok = accents_ok(strong, len(accents)) and stray_ok(misplaced, len(others))
        accent_force = _mean([n.force for n in accents if n.force is not None])
        other_force = _mean([n.force for n in others if n.force is not None])
        contrast = (
            _r(accent_force / other_force, 2) if accent_force is not None and other_force else None
        )
    graces = [n.grace for n in notes if n.grace is not None]
    found = [en for en in graces if en.distance_ms is not None]
    time_ok = round_pct(pct) >= CLEAN_PCT
    return AttemptTotals(
        notes=len(notes),
        hits=len(d),
        missed=len(notes) - len(d),
        extras=extras,
        in_time=in_time,
        pct_in_time=pct,
        mean_ms=_r(_mean(d)),
        median_ms=_r(statistics.median(d) if d else None),
        firmness_ms=_r(_sd(d)),
        quarters_ms=quarters,
        drift_ms=_r(q3 - q0) if q0 is not None and q3 is not None else None,
        right=right,
        left=left,
        left_minus_right_ms=(
            _r(left.mean_ms - right.mean_ms)
            if left.mean_ms is not None and right.mean_ms is not None
            else None
        ),
        accents=len(accents),
        accents_strong=strong,
        strong_misplaced=misplaced,
        contrast=contrast,
        graces_expected=sum(en.expected for en in graces),
        graces_found=sum(en.found for en in graces),
        graces_flat=sum(en.flat for en in graces),
        mean_grace_ms=_r(_mean([en.distance_ms for en in found if en.distance_ms is not None])),
        clean=time_ok and force_ok is not False,
        strong_threshold=threshold,
        force_ok=force_ok,
    )


def _positions(rudiment: Rudiment, notes: list[NoteResult]) -> list[PositionResult]:
    out: list[PositionResult] = []
    for index, note in enumerate(rudiment.notes):
        own = [n for n in notes if n.index == index]
        d = [n.deviation_ms for n in own if n.deviation_ms is not None]
        f = [n.force for n in own if n.force is not None]
        strong = [n.strong for n in own if n.deviation_ms is not None and n.strong is not None]
        out.append(
            PositionResult(
                index=index,
                pos=note.pos,
                hand=note.hand,
                accent=note.accent,
                notes=len(own),
                hits=len(d),
                missed=len(own) - len(d),
                mean_deviation_ms=_r(_mean(d)),
                escaped=sum(abs(x) > ON_TIME_MS for x in d),
                mean_force=_r(_mean(f), 3),
                force_sd=_r(_sd(f), 3),
                strong=sum(strong) if strong else None,
            )
        )
    return out


def _bar_results(notes: list[NoteResult], force_measured: bool) -> list[BarResult]:
    out: list[BarResult] = []
    if not notes:
        return out
    for c in range(1, notes[-1].bar + 1):
        own = [n for n in notes if n.bar == c]
        in_time = sum(n.in_time for n in own)
        force_ok = None if not force_measured else all(bool(n.strong) == n.accent for n in own)
        out.append(
            BarResult(
                bar=c,
                notes=len(own),
                in_time=in_time,
                pct_in_time=_pct(in_time, len(own)),
                time_ok=in_time == len(own),
                force_ok=force_ok,
            )
        )
    return out


def _facts(
    rudiment: Rudiment,
    notes: list[NoteResult],
    t: AttemptTotals,
    positions: list[PositionResult],
    bars: list[BarResult],
    force_measured: bool,
) -> Facts:
    escaping = _escaping_note(positions)
    escaping_fact = (
        escaping if escaping and abs(escaping.mean_deviation_ms) > WORST_NOTE_MS else None
    )
    weak = t.accents - (t.accents_strong or 0)
    return Facts(
        timing=TimingFact(
            code=_timing_code(t),
            mean_ms=t.mean_ms,
            firmness_ms=t.firmness_ms,
            drift_ms=t.drift_ms,
            side=_side(t.mean_ms),
            firmness=_firmness(t.firmness_ms),
            ending=_ending(t.drift_ms),
        ),
        hands=HandsFact(
            escaping=escaping_fact,
            left_minus_right_ms=t.left_minus_right_ms,
            sides=_hands_side(t.left_minus_right_ms),
            levels=[note_level(p.mean_deviation_ms) for p in positions],
        ),
        dynamics=DynamicsFact(
            code=_dynamics_code(rudiment, t, force_measured),
            accents=t.accents,
            weak=weak if force_measured else 0,
            strong_misplaced=t.strong_misplaced or 0,
            soft=_soft_notes(notes) if force_measured else None,
        ),
        notes=NotesFact(
            bars_with_errors=[c.bar for c in bars if not c.time_ok or c.force_ok is False]
        ),
        reason=[] if t.clean else _reasons(t, escaping, force_measured),
    )


def _escaping_note(positions: list[PositionResult]) -> EscapingNote | None:
    """A nota da sequência com o maior desvio médio, entre as que bateram pelo menos 2 vezes."""
    candidates = [p for p in positions if p.hits >= 2 and p.mean_deviation_ms is not None]
    if not candidates:
        return None
    p = max(candidates, key=lambda x: abs(x.mean_deviation_ms or 0.0))
    assert p.mean_deviation_ms is not None
    return EscapingNote(index=p.index, hand=p.hand, mean_deviation_ms=p.mean_deviation_ms)


def _timing_code(t: AttemptTotals) -> TimingCode:
    """O selo da aba Tempo, na ordem do protótipo: o fim mudou, a média saiu do clique, solto."""
    if t.drift_ms is not None and abs(t.drift_ms) >= DRIFT_MS:
        return "rushed_end" if t.drift_ms < 0 else "dragged_end"
    if t.mean_ms is not None and abs(t.mean_ms) > CENTER_MS:
        return "ahead" if t.mean_ms < 0 else "behind"
    if t.firmness_ms is None or t.firmness_ms > FIRM_SD_MS:
        return "loose"
    return "on_click"


def _side(mean: float | None) -> SideCode:
    if mean is None or abs(mean) <= CENTER_MS:
        return "on_click"
    return "ahead" if mean < 0 else "behind"


def _firmness(sd: float | None) -> FirmnessCode:
    if sd is not None and sd <= FIRM_SD_MS:
        return "firm"
    if sd is not None and sd <= LOOSE_SD_MS:
        return "loose"
    return "spread"


def _ending(drift: float | None) -> EndingCode:
    if drift is None or abs(drift) < DRIFT_MS:
        return "same"
    return "rushed" if drift < 0 else "dragged"


def _hands_side(left_minus_right: float | None) -> HandsSideCode | None:
    if left_minus_right is None:
        return None
    if abs(left_minus_right) < HANDS_SAME_MS:
        return "same"
    return "left_late" if left_minus_right > 0 else "left_early"


def note_level(deviation: float | None) -> NoteLevel:
    """Mãos: a nota está ok, solta (mais de 8 ms de média) ou escapa (mais de 15 ms)."""
    a = abs(deviation) if deviation is not None else 0.0
    if a > ESCAPES_MS:
        return "escapes"
    if a > WORST_NOTE_MS:
        return "loose"
    return "ok"


def _soft_notes(notes: list[NoteResult]) -> SoftNotesCode | None:
    f = [n.force for n in notes if not n.accent and n.force is not None]
    if not f:
        return None
    sd = statistics.pstdev(f)
    if sd <= SOFT_EVEN:
        return "even"
    return "some" if sd <= SOFT_SOME else "uneven"


def _dynamics_code(rudiment: Rudiment, t: AttemptTotals, force_measured: bool) -> DynamicsCode:
    if not force_measured:
        return "not_measured"
    if not any(n.accent for n in rudiment.notes):
        return "no_accents" if not t.strong_misplaced else "extra_strong"
    if t.accents_strong is not None and t.accents_strong < t.accents:
        return "weak"
    if t.strong_misplaced:
        return "extra_strong"
    return "all"


def _reasons(t: AttemptTotals, escaping: EscapingNote | None, force_measured: bool) -> list[Reason]:
    """Os fatos que derrubaram o critério, na ordem do protótipo."""
    out: list[Reason] = []
    pct = round_pct(t.pct_in_time)
    if pct < CLEAN_PCT:
        off_time = t.notes - t.in_time
        out.append(_time_reason(t, escaping, off_time, CLEAN_PCT - pct))
    if force_measured:
        strong, misplaced = t.accents_strong or 0, t.strong_misplaced or 0
        if not accents_ok(strong, t.accents):
            out.append(Reason(code="weak_accents", count=t.accents - strong, total=t.accents))
        elif not stray_ok(misplaced, t.notes - t.accents):
            out.append(Reason(code="strong_misplaced", count=misplaced))
    return out


def _time_reason(
    t: AttemptTotals, escaping: EscapingNote | None, off_time: int, missing: int
) -> Reason:
    def m(cause: ReasonCause, **kw: object) -> Reason:
        return Reason(code="time", missing_pct=missing, cause=cause, **kw)  # type: ignore[arg-type]

    # Faltas que pesam mais que as batidas fora do tempo são o motivo (o protótipo não tem faltas).
    if t.missed and t.missed * 2 >= off_time:
        return m("missed", count=t.missed)
    if t.drift_ms is not None and abs(t.drift_ms) >= DRIFT_MS:
        return m("rushed" if t.drift_ms < 0 else "dragged", ms=abs(t.drift_ms))
    if t.mean_ms is not None and abs(t.mean_ms) >= REASON_TENDENCY_MS:
        return m("ahead" if t.mean_ms < 0 else "behind", ms=abs(t.mean_ms))
    if escaping and abs(escaping.mean_deviation_ms) >= REASON_NOTE_MS:
        return m("note", index=escaping.index, hand=escaping.hand, ms=escaping.mean_deviation_ms)
    return m("spread", ms=t.firmness_ms)
