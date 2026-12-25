"""O SequenceBuilder (issue #327, ADR 0040): a sequência que a tentativa toca, em ms."""

import pytest

from app.domain.practice.drums.profile import SoundKind
from app.domain.practice.drums.registry import PROFILES
from app.domain.practice.grid import expected_notes
from app.domain.practice.sequence import PlannedSound, SequenceBuilder
from app.domain.rudiments import RUDIMENTS, Rudiment

PARADIDDLE = RUDIMENTS[15]
FLAM = RUDIMENTS[19]
DRAG = RUDIMENTS[30]
SEVENTEEN = RUDIMENTS[14]

CLICK, RUDIMENT, GRACE = SoundKind.CLICK, SoundKind.RUDIMENT, SoundKind.GRACE


def of(sounds: list[PlannedSound], *kinds: SoundKind, count_in: bool = False) -> list[PlannedSound]:
    return [s for s in sounds if s.kind in kinds and s.count_in is count_in]


def test_contagem_e_cliques_com_o_tempo_1_forte() -> None:
    sounds = SequenceBuilder().build(PARADIDDLE, 60, 2).sounds

    count = of(sounds, CLICK, count_in=True)
    assert [(s.t_ms, s.strong) for s in count] == [
        (-4000, True),
        (-3000, False),
        (-2000, False),
        (-1000, False),
    ]
    clicks = of(sounds, CLICK)
    assert [s.t_ms for s in clicks] == [i * 1000 for i in range(8)]
    assert [i for i, s in enumerate(clicks) if s.strong] == [0, 4]


def test_o_preparo_toca_o_rudimento_e_emenda_no_primeiro_compasso() -> None:
    sounds = SequenceBuilder().build(PARADIDDLE, 60, 1).sounds

    count = of(sounds, RUDIMENT, count_in=True)
    played = of(sounds, RUDIMENT)
    assert [s.t_ms for s in count] == [-4000 + i * 250 for i in range(16)]
    assert [s.strong for s in count] == [s.strong for s in played]


def test_ciclo_maior_que_o_compasso_entra_no_preparo_pelo_fim() -> None:
    # O Seventeen Stroke Roll não cabe num compasso: o preparo toca os 4 últimos tempos do ciclo.
    assert SEVENTEEN.beats > 4
    sequence = SequenceBuilder().build(SEVENTEEN, 60, 1)

    first = (SEVENTEEN.beats - 4) * SEVENTEEN.grid
    assert [s.t_ms for s in of(sequence.sounds, RUDIMENT, count_in=True)] == pytest.approx(
        [
            (n.pos / SEVENTEEN.grid - SEVENTEEN.beats) * 1000
            for n in SEVENTEEN.notes
            if n.pos >= first
        ]
    )
    # A tentativa para no fim do compasso, com o ciclo pela metade.
    assert [n.t for n in sequence.notes] == pytest.approx(
        [n.pos / SEVENTEEN.grid * 1000 for n in SEVENTEEN.notes if n.pos < 4 * SEVENTEEN.grid]
    )


def test_enfeite_sai_antes_da_principal() -> None:
    flam = SequenceBuilder().build(FLAM, 60, 1).sounds
    drag = SequenceBuilder().build(DRAG, 60, 1).sounds

    # A 60 BPM, 30 ms antes; no drag, um colado no outro.
    assert [(s.t_ms, s.kind) for s in of(flam, RUDIMENT, GRACE)[:2]] == [
        (-30, GRACE),
        (0, RUDIMENT),
    ]
    assert [(s.t_ms, s.kind) for s in of(drag, RUDIMENT, GRACE)[:3]] == [
        (-60, GRACE),
        (-30, GRACE),
        (0, RUDIMENT),
    ]
    # O da primeira nota sai antes do primeiro tempo, mas é da tentativa, não da contagem.
    assert of(flam, GRACE)[0].count_in is False
    # O do preparo sai antes até do primeiro clique.
    assert flam[0].kind is GRACE and flam[0].t_ms == -4030


def test_num_andamento_alto_o_enfeite_encolhe() -> None:
    sequence = SequenceBuilder().build(RUDIMENTS[23], 160, 1)  # Flam Paradiddle, semicolcheias
    grace, main = of(sequence.sounds, RUDIMENT, GRACE)[:2]

    assert (grace.kind, main.kind) == (GRACE, RUDIMENT)
    assert main.t_ms - grace.t_ms == pytest.approx(0.22 * 93.75)


@pytest.mark.parametrize("rudiment", RUDIMENTS, ids=lambda r: r.name)
def test_os_sons_do_rudimento_sao_as_notas_esperadas(rudiment: Rudiment) -> None:
    sequence = SequenceBuilder().build(rudiment, 97, 3)
    main = of(sequence.sounds, RUDIMENT)

    assert sequence.notes == expected_notes(rudiment, 97, 3, 1e9)
    assert [(s.t_ms, s.strong) for s in main] == [(n.t, n.accent) for n in sequence.notes]
    assert len(of(sequence.sounds, GRACE)) == sum(n.grace for n in sequence.notes)
    assert [s.t_ms for s in sequence.sounds] == sorted(s.t_ms for s in sequence.sounds)


def test_na_bateria_o_tempo_1_do_clique_tem_nota_propria() -> None:
    sounds = SequenceBuilder(PROFILES[0]).build(PARADIDDLE, 60, 2).sounds
    # O compasso da contagem e os dois tocados.
    notes = [s.midi[1] for s in sounds if s.kind is CLICK and s.midi]
    assert notes == [53, 57, 57, 57] * 3


def test_com_perfil_cada_som_leva_os_bytes_dele() -> None:
    profile = PROFILES[0]
    with_drum = SequenceBuilder(profile).build(FLAM, 80, 1).sounds
    without = SequenceBuilder().build(FLAM, 80, 1).sounds

    assert [s.midi for s in with_drum] == [profile.sound(s.kind, s.strong) for s in without]
    assert {s.midi for s in without} == {None}
    assert [(s.t_ms, s.kind) for s in with_drum] == [(s.t_ms, s.kind) for s in without]
