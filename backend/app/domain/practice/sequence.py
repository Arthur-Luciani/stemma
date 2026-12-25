"""O SequenceBuilder (ADR 0040, issue #327): monta o que a tentativa toca e o que se espera ouvir,
e a rodada da calibração (#330).

Tudo em ms desde o primeiro tempo depois da contagem. Não toca, não mede e não avalia.
"""

from dataclasses import dataclass

from app.domain.practice.constants import (
    BEATS_PER_BAR,
    CALIB_CLICK_BPM,
    CALIB_GAP_BEATS,
    CALIB_GAP_BPM,
    CALIB_LISTEN_CLICKS,
    CALIB_TAPS,
    COUNT_IN_BEATS,
    GRACE_LEAD_MS,
    GRACE_LEAD_SLOT,
    CalibrationTapOn,
)
from app.domain.practice.drums.profile import DrumProfile, SoundKind
from app.domain.practice.grid import ExpectedNote, expected_notes, grid_notes, slot_ms
from app.domain.rudiments import Rudiment


@dataclass(frozen=True, slots=True)
class PlannedSound:
    # ms desde o primeiro tempo; negativo na contagem e no enfeite da primeira nota.
    t_ms: float
    kind: SoundKind
    # O tempo 1 no clique, o acento no rudimento. O enfeite não tem acento.
    strong: bool
    # Do compasso da contagem (o clique e o rudimento de preparo); na calibração, os cliques que são
    # só para ouvir.
    count_in: bool
    # Os bytes do perfil; `None` no alto-falante, em que o celular toca os sons dele.
    midi: bytes | None


@dataclass(frozen=True, slots=True)
class AttemptSequence:
    slot_ms: float
    # Em ordem de tempo; no mesmo instante, o clique vem antes do rudimento.
    sounds: list[PlannedSound]
    notes: list[ExpectedNote]


@dataclass(frozen=True, slots=True)
class CalibrationRound:
    """A rodada da calibração, em ms desde o primeiro clique."""

    sounds: list[PlannedSound]
    tap_on: CalibrationTapOn
    # Quando a pessoa bate: junto com cada clique depois dos de ouvir, ou no meio de cada dois.
    taps: list[float]


def grace_lead_ms(slot: float) -> float:
    """Quanto antes da principal sai cada enfeite, dada a casa da grade (ms)."""
    return min(GRACE_LEAD_MS, GRACE_LEAD_SLOT * slot)


class SequenceBuilder:
    """Com o perfil de uma bateria, cada som já sai com os bytes dela; sem perfil, sem bytes."""

    def __init__(self, profile: DrumProfile | None = None) -> None:
        self._profile = profile

    def build(self, rudiment: Rudiment, bpm: float, bars: int) -> AttemptSequence:
        beat_ms = 60000.0 / bpm
        slot = slot_ms(rudiment, bpm)
        lead = grace_lead_ms(slot)
        end_beat = bars * BEATS_PER_BAR

        sounds = [
            self._sound(beat * beat_ms, SoundKind.CLICK, beat % BEATS_PER_BAR == 0, beat < 0)
            for beat in range(-COUNT_IN_BEATS, end_beat)
        ]
        # O rudimento já toca na contagem, para a pessoa entrar no ritmo.
        for g in grid_notes(rudiment, -COUNT_IN_BEATS, end_beat):
            t, count_in = g.beats * beat_ms, g.beats < 0
            graces = g.note.grace.n if g.note.grace else 0
            for before in range(graces, 0, -1):
                sounds.append(self._sound(t - lead * before, SoundKind.GRACE, False, count_in))
            sounds.append(self._sound(t, SoundKind.RUDIMENT, g.note.accent, count_in))
        # A ordenação é estável: no mesmo instante, os cliques continuam na frente.
        sounds.sort(key=lambda s: s.t_ms)
        return AttemptSequence(
            slot_ms=slot, sounds=sounds, notes=expected_notes(rudiment, bpm, bars)
        )

    def calibration(self) -> CalibrationRound:
        """Só a guia, com todos os cliques iguais. Na bateria a pessoa bate junto com eles: o clique
        vai por MIDI e não volta como batida. No microfone ele seria ouvido junto com a batida, e
        por isso ela bate entre um e outro."""
        if self._profile:
            interval = 60000.0 / CALIB_CLICK_BPM
            return CalibrationRound(
                sounds=[
                    self._sound(i * interval, SoundKind.CLICK, True, i < CALIB_LISTEN_CLICKS)
                    for i in range(CALIB_LISTEN_CLICKS + CALIB_TAPS)
                ],
                tap_on="click",
                taps=[(CALIB_LISTEN_CLICKS + i) * interval for i in range(CALIB_TAPS)],
            )
        interval = CALIB_GAP_BEATS * 60000.0 / CALIB_GAP_BPM
        return CalibrationRound(
            sounds=[
                self._sound(i * interval, SoundKind.CLICK, strong=True, count_in=False)
                for i in range(CALIB_TAPS + 1)
            ],
            tap_on="gap",
            taps=[(i + 0.5) * interval for i in range(CALIB_TAPS)],
        )

    def _sound(self, t_ms: float, kind: SoundKind, strong: bool, count_in: bool) -> PlannedSound:
        midi = self._profile.sound(kind, strong) if self._profile else None
        return PlannedSound(t_ms=t_ms, kind=kind, strong=strong, count_in=count_in, midi=midi)
